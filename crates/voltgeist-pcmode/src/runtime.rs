use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use voltgeist_transport::{poll_xinput_slot, XInputSnapshot};

use crate::pipeline::{
    compute_mouse_pointer_velocity, PcModeConfig, PcModeEngine, VirtualControllerFrame,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PcModeRuntimeStatus {
    pub running: bool,
    pub slot_index: u8,
    pub poll_hz: u32,
    pub frames_processed: u64,
    pub mouse_events_injected: u64,
    pub vigembus_detected: bool,
    pub last_frame: Option<VirtualControllerFrame>,
    pub message: String,
}

#[cfg(target_os = "windows")]
mod win_input {
    pub const INPUT_MOUSE: u32 = 0;
    pub const INPUT_KEYBOARD: u32 = 1;
    pub const MOUSEEVENTF_MOVE: u32 = 0x0001;
    pub const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
    pub const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
    pub const MOUSEEVENTF_RIGHTDOWN: u32 = 0x0008;
    pub const MOUSEEVENTF_RIGHTUP: u32 = 0x0010;
    pub const MOUSEEVENTF_MIDDLEDOWN: u32 = 0x0020;
    pub const MOUSEEVENTF_MIDDLEUP: u32 = 0x0040;
    pub const MOUSEEVENTF_XDOWN: u32 = 0x0080;
    pub const MOUSEEVENTF_XUP: u32 = 0x0100;
    pub const MOUSEEVENTF_WHEEL: u32 = 0x0800;
    pub const MOUSEEVENTF_HWHEEL: u32 = 0x1000;
    pub const KEYEVENTF_EXTENDEDKEY: u32 = 0x0001;
    pub const KEYEVENTF_KEYUP: u32 = 0x0002;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct MouseInput {
        pub dx: i32,
        pub dy: i32,
        pub mouse_data: u32,
        pub dw_flags: u32,
        pub time: u32,
        pub dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct KeybdInput {
        pub w_vk: u16,
        pub w_scan: u16,
        pub dw_flags: u32,
        pub time: u32,
        pub dw_extra_info: usize,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub union InputUnion {
        pub mi: MouseInput,
        pub ki: KeybdInput,
        pub _pad: [u64; 4],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct Input {
        pub kind: u32,
        pub _pad: u32,
        pub u: InputUnion,
    }

    #[link(name = "user32")]
    extern "system" {
        fn SendInput(c_inputs: u32, p_inputs: *const Input, cb_size: i32) -> u32;
        fn MapVirtualKeyW(u_code: u32, u_map_type: u32) -> u32;
    }

    #[link(name = "winmm")]
    extern "system" {
        pub fn timeBeginPeriod(u_period: u32) -> u32;
        pub fn timeEndPeriod(u_period: u32) -> u32;
    }

    fn send_inputs(inputs: &[Input]) -> u32 {
        if inputs.is_empty() {
            return 0;
        }
        unsafe {
            SendInput(
                inputs.len() as u32,
                inputs.as_ptr(),
                core::mem::size_of::<Input>() as i32,
            )
        }
    }

    fn mk_mouse(flags: u32, dx: i32, dy: i32, mouse_data: u32) -> Input {
        Input {
            kind: INPUT_MOUSE,
            _pad: 0,
            u: InputUnion {
                mi: MouseInput {
                    dx,
                    dy,
                    mouse_data,
                    dw_flags: flags,
                    time: 0,
                    dw_extra_info: 0,
                },
            },
        }
    }

    fn is_extended_vk(vk: u16) -> bool {
        matches!(
            vk,
            0x21..=0x28 | 0x2D | 0x2E | 0x5B | 0x5C | 0xA3 | 0xA5 | 0xAD..=0xB3
        )
    }

    fn mk_key(vk: u16, down: bool) -> Input {
        let scan = unsafe { MapVirtualKeyW(u32::from(vk), 0) as u16 };
        let mut flags = if down { 0 } else { KEYEVENTF_KEYUP };
        if is_extended_vk(vk) {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        Input {
            kind: INPUT_KEYBOARD,
            _pad: 0,
            u: InputUnion {
                ki: KeybdInput {
                    w_vk: vk,
                    w_scan: scan,
                    dw_flags: flags,
                    time: 0,
                    dw_extra_info: 0,
                },
            },
        }
    }

    pub fn inject_mouse_motion(dx: i32, dy: i32, wheel_delta: i32) -> u32 {
        let mut batch = Vec::with_capacity(2);
        if dx != 0 || dy != 0 {
            batch.push(mk_mouse(MOUSEEVENTF_MOVE, dx, dy, 0));
        }
        if wheel_delta != 0 {
            batch.push(mk_mouse(MOUSEEVENTF_WHEEL, 0, 0, wheel_delta as u32));
        }
        send_inputs(&batch)
    }

    pub fn inject_mouse_hwheel(hwheel_delta: i32) -> u32 {
        if hwheel_delta == 0 {
            return 0;
        }
        send_inputs(&[mk_mouse(MOUSEEVENTF_HWHEEL, 0, 0, hwheel_delta as u32)])
    }

    pub fn inject_mouse_button(right: bool, down: bool) -> u32 {
        let flag = match (right, down) {
            (false, true) => MOUSEEVENTF_LEFTDOWN,
            (false, false) => MOUSEEVENTF_LEFTUP,
            (true, true) => MOUSEEVENTF_RIGHTDOWN,
            (true, false) => MOUSEEVENTF_RIGHTUP,
        };
        send_inputs(&[mk_mouse(flag, 0, 0, 0)])
    }

    pub fn inject_middle_button(down: bool) -> u32 {
        let flag = if down {
            MOUSEEVENTF_MIDDLEDOWN
        } else {
            MOUSEEVENTF_MIDDLEUP
        };
        send_inputs(&[mk_mouse(flag, 0, 0, 0)])
    }

    pub fn inject_xbutton(button_num: u32, down: bool) -> u32 {
        let flag = if down { MOUSEEVENTF_XDOWN } else { MOUSEEVENTF_XUP };
        send_inputs(&[mk_mouse(flag, 0, 0, button_num)])
    }

    pub fn inject_double_click() -> u32 {
        send_inputs(&[
            mk_mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0),
            mk_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0),
            mk_mouse(MOUSEEVENTF_LEFTDOWN, 0, 0, 0),
            mk_mouse(MOUSEEVENTF_LEFTUP, 0, 0, 0),
        ])
    }

    pub fn inject_vk_combo(vks: &[u16], down: bool) -> u32 {
        if vks.is_empty() {
            return 0;
        }
        let mut batch = Vec::with_capacity(vks.len());
        if down {
            for &vk in vks {
                batch.push(mk_key(vk, true));
            }
        } else {
            for &vk in vks.iter().rev() {
                batch.push(mk_key(vk, false));
            }
        }
        send_inputs(&batch)
    }

    pub fn inject_vk_tap(vks: &[u16]) -> u32 {
        if vks.is_empty() {
            return 0;
        }
        let mut batch = Vec::with_capacity(vks.len() * 2);
        for &vk in vks {
            batch.push(mk_key(vk, true));
        }
        for &vk in vks.iter().rev() {
            batch.push(mk_key(vk, false));
        }
        send_inputs(&batch)
    }
}

#[cfg(target_os = "linux")]
mod win_input {
    use super::x11_input as x;
    use voltgeist_transport::linux_pad::desktop::Desktop;
    use std::cell::RefCell;
    thread_local! { static NATIVE: RefCell<Option<Option<Desktop>>> = const { RefCell::new(None) }; }
    pub fn prepare(active:bool){
        NATIVE.with(|state|{
            let mut state=state.borrow_mut();
            if active {state.get_or_insert_with(||Desktop::open().ok());}
            else {*state=None;}
        });
    }
    fn send(native:impl FnOnce(&mut Desktop)->u32,fallback:impl FnOnce()->u32)->u32{
        NATIVE.with(|state|{
            let mut state=state.borrow_mut();
            if let Some(d)=state.get_or_insert_with(||Desktop::open().ok()){native(d)}
            else if std::env::var_os("WAYLAND_DISPLAY").is_none() && std::env::var_os("DISPLAY").is_some(){fallback()}
            else{0}
        })
    }
    pub fn inject_mouse_motion(dx:i32,dy:i32,v:i32)->u32{send(|d|d.motion(dx,dy,v,0),||x::inject_mouse_motion(dx,dy,v))}
    pub fn inject_mouse_hwheel(h:i32)->u32{send(|d|d.motion(0,0,0,h),||x::inject_mouse_hwheel(h))}
    pub fn inject_mouse_button(right:bool,down:bool)->u32{send(|d|d.button(u16::from(right),down),||x::inject_mouse_button(right,down))}
    pub fn inject_middle_button(down:bool)->u32{send(|d|d.button(2,down),||x::inject_middle_button(down))}
    pub fn inject_xbutton(n:u32,down:bool)->u32{send(|d|d.button(if n==1{3}else{4},down),||x::inject_xbutton(n,down))}
    pub fn inject_double_click()->u32{send(|d|[true,false,true,false].into_iter().map(|b|d.button(0,b)).sum(),x::inject_double_click)}
    pub fn inject_vk_combo(keys:&[u16],down:bool)->u32{send(|d|d.combo(keys,down),||x::inject_vk_combo(keys,down))}
    pub fn inject_vk_tap(keys:&[u16])->u32{send(|d|d.combo(keys,true)+d.combo(keys,false),||x::inject_vk_tap(keys))}
}
#[cfg(target_os="linux")]
mod x11_input {
    use std::process::Command;

    fn run_xdotool(args: &[String]) -> u32 {
        match Command::new("xdotool").args(args).status() {
            Ok(s) if s.success() => 1,
            _ => 0,
        }
    }

    fn vk_to_x11_keysym(vk: u16) -> Option<String> {
        match vk {
            0x08 => Some("BackSpace".into()),
            0x09 => Some("Tab".into()),
            0x0D => Some("Return".into()),
            0x10 | 0xA0 => Some("Shift_L".into()),
            0xA1 => Some("Shift_R".into()),
            0x11 | 0xA2 => Some("Control_L".into()),
            0xA3 => Some("Control_R".into()),
            0x12 | 0xA4 => Some("Alt_L".into()),
            0xA5 => Some("Alt_R".into()),
            0x1B => Some("Escape".into()),
            0x20 => Some("space".into()),
            0x21 => Some("Page_Up".into()),
            0x22 => Some("Page_Down".into()),
            0x23 => Some("End".into()),
            0x24 => Some("Home".into()),
            0x25 => Some("Left".into()),
            0x26 => Some("Up".into()),
            0x27 => Some("Right".into()),
            0x28 => Some("Down".into()),
            0x2D => Some("Insert".into()),
            0x2E => Some("Delete".into()),
            0x30..=0x39 => Some((vk as u8 as char).to_string()),
            0x41..=0x5A => Some((vk as u8 as char).to_ascii_lowercase().to_string()),
            0x5B => Some("Super_L".into()),
            0x5C => Some("Super_R".into()),
            0x70..=0x7B => Some(format!("F{}", vk - 0x6F)),
            0xAD => Some("XF86AudioMute".into()),
            0xAE => Some("XF86AudioLowerVolume".into()),
            0xAF => Some("XF86AudioRaiseVolume".into()),
            0xB0 => Some("XF86AudioNext".into()),
            0xB1 => Some("XF86AudioPrev".into()),
            0xB3 => Some("XF86AudioPlay".into()),
            _ => None,
        }
    }

    pub fn inject_mouse_motion(dx: i32, dy: i32, wheel_delta: i32) -> u32 {
        let mut count = 0;
        if dx != 0 || dy != 0 {
            count += run_xdotool(&[
                "mousemove_relative".into(),
                "--".into(),
                dx.to_string(),
                dy.to_string(),
            ]);
        }
        if wheel_delta != 0 {
            let btn = if wheel_delta > 0 { "4" } else { "5" };
            count += run_xdotool(&["click".into(), btn.into()]);
        }
        count
    }

    pub fn inject_mouse_hwheel(hwheel_delta: i32) -> u32 {
        if hwheel_delta == 0 {
            return 0;
        }
        let btn = if hwheel_delta > 0 { "7" } else { "6" };
        run_xdotool(&["click".into(), btn.into()])
    }

    pub fn inject_mouse_button(right: bool, down: bool) -> u32 {
        let cmd = if down { "mousedown" } else { "mouseup" };
        let btn = if right { "3" } else { "1" };
        run_xdotool(&[cmd.into(), btn.into()])
    }

    pub fn inject_middle_button(down: bool) -> u32 {
        let cmd = if down { "mousedown" } else { "mouseup" };
        run_xdotool(&[cmd.into(), "2".into()])
    }

    pub fn inject_xbutton(button_num: u32, down: bool) -> u32 {
        let cmd = if down { "mousedown" } else { "mouseup" };
        let btn = if button_num == 1 { "8" } else { "9" };
        run_xdotool(&[cmd.into(), btn.into()])
    }

    pub fn inject_double_click() -> u32 {
        run_xdotool(&["click".into(), "--repeat".into(), "2".into(), "1".into()])
    }

    pub fn inject_vk_combo(vks: &[u16], down: bool) -> u32 {
        let syms: Vec<String> = vks.iter().filter_map(|&vk| vk_to_x11_keysym(vk)).collect();
        if syms.is_empty() {
            return 0;
        }
        let cmd = if down { "keydown" } else { "keyup" };
        run_xdotool(&[cmd.into(), syms.join("+")])
    }

    pub fn inject_vk_tap(vks: &[u16]) -> u32 {
        let syms: Vec<String> = vks.iter().filter_map(|&vk| vk_to_x11_keysym(vk)).collect();
        if syms.is_empty() {
            return 0;
        }
        run_xdotool(&["key".into(), syms.join("+")])
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
mod win_input {
    pub fn inject_mouse_motion(_dx: i32, _dy: i32, _wheel_delta: i32) -> u32 {
        0
    }
    pub fn inject_mouse_hwheel(_hwheel_delta: i32) -> u32 {
        0
    }
    pub fn inject_mouse_button(_right: bool, _down: bool) -> u32 {
        0
    }
    pub fn inject_middle_button(_down: bool) -> u32 {
        0
    }
    pub fn inject_xbutton(_button_num: u32, _down: bool) -> u32 {
        0
    }
    pub fn inject_double_click() -> u32 {
        0
    }
    pub fn inject_vk_combo(_vks: &[u16], _down: bool) -> u32 {
        0
    }
    pub fn inject_vk_tap(_vks: &[u16]) -> u32 {
        0
    }
}

pub fn inject_mouse_motion(dx: i32, dy: i32, wheel_delta: i32) -> u32 {
    win_input::inject_mouse_motion(dx, dy, wheel_delta)
}

pub fn inject_mouse_button(right: bool, down: bool) -> u32 {
    win_input::inject_mouse_button(right, down)
}

/// Resolves a human-readable key or chord label (e.g. "Space", "Left Shift", "Alt + Tab", "F5", "Ctrl+Shift+M")
/// into Win32 Virtual Key codes.
pub fn parse_key_binding_vks(label: &str) -> Vec<u16> {
    let trimmed = label.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("native")
        || trimmed.eq_ignore_ascii_case("none")
        || trimmed.eq_ignore_ascii_case("disabled")
    {
        return Vec::new();
    }
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "screenshot" | "snip" => return vec![0x5B, 0xA0, 0x53], // Win + Shift + S
        "instant replay" | "save clip" => return vec![0xA4, 0x79], // Alt + F10
        "mic mute" | "mute" => return vec![0xAD],              // VK_VOLUME_MUTE
        "play / pause" | "play/pause" | "media play/pause" => return vec![0xB3],
        "volume up" => return vec![0xAF],
        "volume down" => return vec![0xAE],
        "next track" => return vec![0xB0],
        "previous track" | "prev track" => return vec![0xB1],
        "task view" => return vec![0x5B, 0x09], // Win + Tab
        _ => {}
    }

    let mut out = Vec::new();
    for raw_part in trimmed.split('+') {
        let tok = raw_part.trim().to_ascii_lowercase();
        let vk = match tok.as_str() {
            "space" | "spacebar" => Some(0x20),
            "enter" | "return" => Some(0x0D),
            "esc" | "escape" => Some(0x1B),
            "tab" => Some(0x09),
            "backspace" | "bksp" => Some(0x08),
            "delete" | "del" => Some(0x2E),
            "insert" | "ins" => Some(0x2D),
            "home" => Some(0x24),
            "end" => Some(0x23),
            "page up" | "pageup" | "pgup" => Some(0x21),
            "page down" | "pagedown" | "pgdn" => Some(0x22),
            "left shift" | "lshift" | "shift" => Some(0xA0),
            "right shift" | "rshift" => Some(0xA1),
            "left ctrl" | "lctrl" | "ctrl" | "control" => Some(0xA2),
            "right ctrl" | "rctrl" => Some(0xA3),
            "left alt" | "lalt" | "alt" => Some(0xA4),
            "right alt" | "ralt" => Some(0xA5),
            "win" | "lwin" | "super" | "windows" => Some(0x5B),
            "up" | "arrow up" | "arrowup" => Some(0x26),
            "down" | "arrow down" | "arrowdown" => Some(0x28),
            "left" | "arrow left" | "arrowleft" => Some(0x25),
            "right" | "arrow right" | "arrowright" => Some(0x27),
            "caps lock" | "capslock" => Some(0x14),
            "printscreen" | "prtsc" => Some(0x2C),
            "f1" => Some(0x70),
            "f2" => Some(0x71),
            "f3" => Some(0x72),
            "f4" => Some(0x73),
            "f5" => Some(0x74),
            "f6" => Some(0x75),
            "f7" => Some(0x76),
            "f8" => Some(0x77),
            "f9" => Some(0x78),
            "f10" => Some(0x79),
            "f11" => Some(0x7A),
            "f12" => Some(0x7B),
            "-" | "minus" => Some(0xBD),
            "=" | "equal" => Some(0xBB),
            "[" => Some(0xDB),
            "]" => Some(0xDD),
            ";" => Some(0xBA),
            "'" => Some(0xDE),
            "," => Some(0xBC),
            "." => Some(0xBE),
            "/" => Some(0xBF),
            "`" => Some(0xC0),
            s if s.len() == 1 => {
                let b = s.as_bytes()[0].to_ascii_uppercase();
                if b.is_ascii_alphanumeric() {
                    Some(u16::from(b))
                } else {
                    None
                }
            }
            _ => None,
        };
        if let Some(code) = vk {
            out.push(code);
        }
    }
    out
}

fn dispatch_mouse_action(action: &str, down: bool) -> u32 {
    let lower = action.trim().to_ascii_lowercase();
    match lower.as_str() {
        "" | "none" | "disabled" | "precision slow" | "precision hold" => 0,
        "left click" | "left click (hold)" => win_input::inject_mouse_button(false, down),
        "right click" => win_input::inject_mouse_button(true, down),
        "middle click" => win_input::inject_middle_button(down),
        "double click" => {
            if down {
                win_input::inject_double_click()
            } else {
                0
            }
        }
        "browser back" | "back" => win_input::inject_xbutton(1, down),
        "browser forward" | "forward" => win_input::inject_xbutton(2, down),
        _ => {
            let vks = parse_key_binding_vks(action);
            if vks.is_empty() {
                0
            } else {
                win_input::inject_vk_combo(&vks, down)
            }
        }
    }
}

fn collect_active_buttons(snap: &XInputSnapshot) -> HashSet<String> {
    let mut set: HashSet<String> = snap.pressed_buttons.iter().cloned().collect();
    if snap.left_trigger >= 0.35 {
        set.insert("LT".into());
    }
    if snap.right_trigger >= 0.35 {
        set.insert("RT".into());
    }
    set
}

// Quantize after curves and smoothing. Signed endpoints keep neutral exactly zero.
fn output_axis(value:f32, bits: Option<u8>) -> i16 {
    let v = value.clamp(-1.0, 1.0);
    let Some(bits @ 8..=12) = bits else { return (v * 32767.0) as i16 };
    let half = (1u32 << (bits - 1)) as f32;
    let (steps, extent) = if v < 0.0 { (half,32768.0) } else { (half-1.0,32767.0) };
    ((v * steps).round() * extent / steps).round() as i16
}

#[test]
fn exact_output_codebook_is_monotone_and_centered() {
    for bits in 8..=12 {
        let mut values: Vec<_> = (-32768..=32767).map(|n| output_axis(n as f32/32767.0,Some(bits))).collect();
        assert!(values.windows(2).all(|w| w[0]<=w[1]));
        values.dedup();
        assert_eq!(values.len(),1usize<<bits);
        assert_eq!(values[0],i16::MIN);
        assert_eq!(*values.last().unwrap(),i16::MAX);
        assert_eq!(values[1usize<<(bits-1)],0);
    }
    assert_eq!(output_axis(0.5,None),16383);
    assert_eq!(output_axis(0.5,Some(13)),16383);
}

fn button_mask_for(name: &str) -> u16 {
    match name {
        "D-pad Up" | "D-Up" => 0x0001,
        "D-pad Down" | "D-Down" => 0x0002,
        "D-pad Left" | "D-Left" => 0x0004,
        "D-pad Right" | "D-Right" => 0x0008,
        "Menu" | "Start" => 0x0010,
        "View" | "Back" => 0x0020,
        "L3" => 0x0040,
        "R3" => 0x0080,
        "LB" => 0x0100,
        "RB" => 0x0200,
        "Home" | "Guide" => 0x0400,
        "A" => 0x1000,
        "B" => 0x2000,
        "X" => 0x4000,
        "Y" => 0x8000,
        _ => 0,
    }
}

#[derive(Default)]
struct PadFrame {
    buttons: u16,
    triggers: [u8; 2],
    sticks: [i16; 4],
}

fn pad_frame(snap: &XInputSnapshot, frame: &VirtualControllerFrame, cfg: &PcModeConfig,
    elapsed_ms: u64, smooth: &mut crate::pipeline::AnalogSmoothState) -> PadFrame {
    let mut out_mask: u16 = 0;
    let mut virtual_lt_override = false;
    let mut virtual_rt_override = false;
    let raw_btns = collect_active_buttons(snap);
    for src in &raw_btns {
        if src == "D-pad Left" && !frame.dpad_left_out {
            continue;
        }
        if src == "D-pad Right" && !frame.dpad_right_out {
            continue;
        }
        // Check turbo pulse for this button
        if let Some(&hz) = cfg.turbo_hz.get(src) {
            if hz > 0 {
                let period_ms = (1000u64 / u64::from(hz)).max(20);
                if (elapsed_ms % period_ms) >= (period_ms / 2) {
                    continue;
                }
            }
        }
        // If mapped to a keyboard key in PC mode, skip sending raw gamepad press for it
        if let Some(kb) = cfg.keyboard_bindings.get(src) {
            if !kb.trim().is_empty() && !kb.eq_ignore_ascii_case("native") {
                continue;
            }
        }
        let target_btn = cfg.remaps.get(src).map(String::as_str).unwrap_or(src.as_str());
        if target_btn.eq_ignore_ascii_case("disabled") {
            continue;
        }
        if target_btn == "LT" {
            if src != "LT" {
                virtual_lt_override = true;
            }
            continue;
        }
        if target_btn == "RT" {
            if src != "RT" {
                virtual_rt_override = true;
            }
            continue;
        }
        out_mask |= button_mask_for(target_btn);
    }

    // Evaluate full Analog Studio DSP pipeline (10-pt spline, Radial/Axial/Hybrid DZ,
    // Anti-DZ, Gate Morph, Rotation, Angle Snap, Smoothing, Sniper Scale, Auto-Sprint)
    let axes = crate::pipeline::evaluate_analog_studio_frame(
        snap,
        cfg,
        smooth,
    );
    if axes.auto_sprint_l3 {
        out_mask |= button_mask_for("L3");
    }

    let lt_remapped_away = cfg
        .remaps
        .get("LT")
        .map(|t| t != "LT")
        .unwrap_or(false);
    let rt_remapped_away = cfg
        .remaps
        .get("RT")
        .map(|t| t != "RT")
        .unwrap_or(false);

    let lt_val = if virtual_lt_override {
        255
    } else if lt_remapped_away {
        0
    } else if cfg.rapid_trigger {
        if frame.lt_digital_active { 255 } else { 0 }
    } else {
        let effective_lt = if cfg.analog_lt.is_some() && !cfg.raw_bypass {
            axes.lt * 255.0
        } else {
            (frame.lt_effective_pct / 100.0) * 255.0
        };
        effective_lt.clamp(0.0, 255.0) as u8
    };
    let rt_val = if virtual_rt_override {
        255
    } else if rt_remapped_away {
        0
    } else if cfg.rapid_trigger {
        if frame.rt_digital_active { 255 } else { 0 }
    } else {
        let effective_rt = if cfg.analog_rt.is_some() && !cfg.raw_bypass {
            axes.rt * 255.0
        } else {
            (frame.rt_effective_pct / 100.0) * 255.0
        };
        effective_rt.clamp(0.0, 255.0) as u8
    };

    let thumb_lx = output_axis(axes.lx, cfg.g7_output_bits);
    let thumb_ly = output_axis(axes.ly, cfg.g7_output_bits);
    let thumb_rx = output_axis(axes.rx, cfg.g7_output_bits);
    let thumb_ry = output_axis(axes.ry, cfg.g7_output_bits);

    PadFrame { buttons: out_mask, triggers: [lt_val, rt_val], sticks: [thumb_lx,thumb_ly,thumb_rx,thumb_ry] }
}

#[cfg(target_os = "linux")]
mod pad_bridge {
    use super::*;
    use voltgeist_transport::linux_pad::{Report, GameRoute};

    pub struct Output {
        pub target: GameRoute,
        smooth: crate::pipeline::AnalogSmoothState,
    }

    impl Output {
        pub fn connect(slot:u8,cfg:&PcModeConfig) -> Result<Self, String> {
            let target = GameRoute::open(slot,cfg.hide_physical_pad,cfg.linux_rumble).map_err(|e| format!("Cannot create Linux virtual gamepad via /dev/uinput ({e})"))?;
            Ok(Self { target, smooth: Default::default() })
        }

        pub fn submit(&mut self, snap: &XInputSnapshot, frame: &VirtualControllerFrame,
            cfg: &PcModeConfig, muted: bool, elapsed_ms: u64) -> Result<(), String> {
            let report = if muted {
                self.smooth = Default::default();
                Report::default()
            } else {
                let f = pad_frame(snap, frame, cfg, elapsed_ms, &mut self.smooth);
                Report { buttons:f.buttons, sticks:f.sticks, triggers:f.triggers }
            };
            self.target.send(report).map_err(|e| format!("Linux gamepad output stopped ({e})"))
        }
    }
}

#[cfg(target_os = "windows")]
mod pad_bridge {
    use super::*;
    use vigem_client::{Client, TargetId, XButtons, XGamepad, Xbox360Wired};

    pub struct Output {
        target: Xbox360Wired<Client>,
        pub virtual_slot_1based: Option<u8>,
        smooth_state: crate::pipeline::AnalogSmoothState,
    }

    impl Output {
        pub fn connect() -> Result<Self, String> {
            let client = Client::connect().map_err(|e| format!("ViGEmBus connect failed: {e:?}"))?;
            let mut target = Xbox360Wired::new(client, TargetId::XBOX360_WIRED);
            target
                .plugin()
                .map_err(|e| format!("ViGEmBus plugin failed: {e:?}"))?;
            target
                .wait_ready()
                .map_err(|e| format!("ViGEmBus wait_ready failed: {e:?}"))?;
            let virtual_slot_1based = target
                .get_user_index()
                .ok()
                .map(|idx| (idx as u8).saturating_add(1));
            if !matches!(virtual_slot_1based, Some(1..=4)) {
                let _ = target.unplug();
                return Err("Virtual player index unavailable".into());
            }
            voltgeist_transport::xinput::set_virtual_slot(virtual_slot_1based);
            Ok(Self {
                target,
                virtual_slot_1based,
                smooth_state: crate::pipeline::AnalogSmoothState::default(),
            })
        }

        pub fn submit(
            &mut self,
            snap: &XInputSnapshot,
            frame: &VirtualControllerFrame,
            cfg: &PcModeConfig,
            muted: bool,
            elapsed_ms: u64,
        ) -> Result<(), String> {
            if muted {
                self.smooth_state = Default::default();
                return self.target.update(&XGamepad::default()).map_err(|e| format!("ViGEmBus reset failed ({e:?})"));
            }

            let PadFrame { buttons: out_mask, triggers:[lt_val,rt_val],
                sticks:[thumb_lx,thumb_ly,thumb_rx,thumb_ry] } =
                pad_frame(snap, frame, cfg, elapsed_ms, &mut self.smooth_state);
            let report = XGamepad {
                buttons: XButtons { raw: out_mask },
                left_trigger: lt_val,
                right_trigger: rt_val,
                thumb_lx,
                thumb_ly,
                thumb_rx,
                thumb_ry,
            };
            self.target.update(&report).map_err(|e| format!("ViGEmBus output stopped ({e:?})"))
        }
    }

    impl Drop for Output {
        fn drop(&mut self) {
            let _ = self.target.update(&XGamepad::default());
            let _ = self.target.unplug();
            voltgeist_transport::xinput::set_virtual_slot(None);
        }
    }
}

pub struct PcModeRuntime {
    stop_flag: Arc<AtomicBool>,
    running: Arc<AtomicBool>,
    frames_processed: Arc<AtomicU64>,
    mouse_events_injected: Arc<AtomicU64>,
    vigem_connected: Arc<AtomicBool>,
    shared_config: Arc<Mutex<PcModeConfig>>,
    last_frame: Arc<Mutex<Option<VirtualControllerFrame>>>,
    status_note: Arc<Mutex<String>>,
    active_slot: u8,
    handle: Option<JoinHandle<()>>,
}

impl Default for PcModeRuntime {
    fn default() -> Self {
        Self::new()
    }
}

impl PcModeRuntime {
    pub fn new() -> Self {
        Self {
            stop_flag: Arc::new(AtomicBool::new(false)),
            running: Arc::new(AtomicBool::new(false)),
            frames_processed: Arc::new(AtomicU64::new(0)),
            mouse_events_injected: Arc::new(AtomicU64::new(0)),
            vigem_connected: Arc::new(AtomicBool::new(false)),
            shared_config: Arc::new(Mutex::new(PcModeConfig::default())),
            last_frame: Arc::new(Mutex::new(None)),
            status_note: Arc::new(Mutex::new("PC Mode background runtime stopped".into())),
            active_slot: 1,
            handle: None,
        }
    }

    pub fn update_config(&self, cfg: PcModeConfig) {
        if let Ok(mut guard) = self.shared_config.lock() {
            *guard = cfg;
        }
    }

    pub fn running_for(&self, slot: u8) -> bool {
        self.is_running() && self.active_slot == slot
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    pub fn start(&mut self, slot_index: u8, cfg: PcModeConfig) -> PcModeRuntimeStatus {
        self.stop();
        self.active_slot = slot_index.clamp(1, 4);
        self.update_config(cfg);
        if let Ok(mut n) = self.status_note.lock() { n.clear(); }
        self.stop_flag.store(false, Ordering::SeqCst);
        self.running.store(true, Ordering::SeqCst);

        let stop_flag = Arc::clone(&self.stop_flag);
        let running = Arc::clone(&self.running);
        let frames_processed = Arc::clone(&self.frames_processed);
        let mouse_events_injected = Arc::clone(&self.mouse_events_injected);
        let vigem_connected = Arc::clone(&self.vigem_connected);
        let shared_config = Arc::clone(&self.shared_config);
        let last_frame = Arc::clone(&self.last_frame);
        let status_note = Arc::clone(&self.status_note);
        let preferred_slot = self.active_slot;

        let handle = thread::spawn(move || {
            #[cfg(target_os = "windows")]
            unsafe {
                win_input::timeBeginPeriod(1);
            }

            let mut engine = PcModeEngine::new();
            let start_instant = Instant::now();
            let mut last_tick = Instant::now();
            let mut frac_dx = 0.0f32;
            let mut frac_dy = 0.0f32;
            let mut frac_wheel = 0.0f32;
            let mut frac_hwheel = 0.0f32;

            let mut held_mouse_actions: BTreeMap<String, String> = BTreeMap::new();
            let mut held_kb_bindings: BTreeMap<String, Vec<u16>> = BTreeMap::new();
            let mut toggled_kb_buttons: HashSet<String> = HashSet::new();
            let mut prev_kb_buttons: HashSet<String> = HashSet::new();
            let mut kb_turbo_next: BTreeMap<String, Instant> = BTreeMap::new();
            let mut mouse_turbo_next: BTreeMap<String, Instant> = BTreeMap::new();

            let mut mouse_chord_start: Option<Instant> = None;
            let mut mouse_chord_fired = false;
            let mut mouse_chord_override: Option<bool> = None;

            let mut pc_pause_start: Option<Instant> = None;
            let mut pc_pause_fired = false;
            let mut pc_suspended = false;

            #[cfg(any(windows, target_os = "linux"))]
            let mut virtual_pad: Option<pad_bridge::Output> = None;
            #[cfg(any(windows, target_os = "linux"))]
            let mut next_attempt = Instant::now();

            let release_all_mouse = |held: &mut BTreeMap<String, String>| {
                for (_, act) in held.iter() {
                    let _ = dispatch_mouse_action(act, false);
                }
                held.clear();
            };

            let release_all_kb = |held: &mut BTreeMap<String, Vec<u16>>| {
                for (_, vks) in held.iter() {
                    let _ = win_input::inject_vk_combo(vks, false);
                }
                held.clear();
            };

            while !stop_flag.load(Ordering::Relaxed) {
                let now = Instant::now();
                let dt = (now - last_tick).as_secs_f32().clamp(0.001, 0.05);
                last_tick = now;
                let elapsed_ms = start_instant.elapsed().as_millis() as u64;

                let cfg = shared_config
                    .lock()
                    .map(|g| g.clone())
                    .unwrap_or_default();
                // Do not open a driver probe on every polling tick.
                engine.config = cfg.clone();

                // Windows targets reserve a slot before polling. Linux needs a live source first.
                #[cfg(windows)]
                {
                    if cfg.enabled && virtual_pad.is_none() && now >= next_attempt {
                        next_attempt = now + Duration::from_secs(3);
                        match pad_bridge::Output::connect() {
                            Ok(pad) => {
                                vigem_connected.store(true, Ordering::SeqCst);
                                if let Ok(mut n) = status_note.lock() {
                                    *n = format!(
                                        "{} active ({} Hz requested)",
                                        if cfg!(target_os="linux") {"Linux uinput gamepad"} else {"ViGEmBus Xbox 360"},
                                        cfg.polling_hz
                                    );
                                }
                                virtual_pad = Some(pad);
                            }
                            Err(err) => {
                                vigem_connected.store(false, Ordering::SeqCst);
                                if let Ok(mut n) = status_note.lock() {
                                    *n = err;
                                }
                            }
                        }
                    } else if !cfg.enabled && virtual_pad.is_some() {
                        virtual_pad = None;
                        if let Ok(mut n) = status_note.lock() { n.clear(); }
                        vigem_connected.store(false, Ordering::SeqCst);
                    }
                }

                #[cfg(target_os = "windows")]
                let virtual_slot_exclude = virtual_pad.as_ref().and_then(|vp| vp.virtual_slot_1based);
                #[cfg(not(target_os = "windows"))]
                let virtual_slot_exclude: Option<u8> = None;

                // Resolve physical XInput controller slot (only use an explicit override or the selected player)
                let wanted_slot = match cfg.mouse_source_slot.as_str() {
                    "XInput 1" => Some(1u8),
                    "XInput 2" => Some(2u8),
                    "XInput 3" => Some(3u8),
                    "XInput 4" => Some(4u8),
                    _ => None,
                };
                let snap = if let Some(slot) = cfg.x01_slot {
                    voltgeist_transport::x01::snapshot(slot).unwrap_or_else(|| XInputSnapshot::disconnected(slot))
                } else {
                    let slot = wanted_slot.unwrap_or(preferred_slot);
                    if virtual_slot_exclude == Some(slot) {
                        XInputSnapshot::disconnected(slot)
                    } else {
                        poll_xinput_slot(slot)
                    }
                };

                #[cfg(target_os="linux")]
                {
                    let active=cfg.enabled && snap.connected && !pc_suspended;
                    if virtual_pad.as_ref().is_some_and(|p| !active || !p.target.current(snap.slot_index,cfg.hide_physical_pad,cfg.linux_rumble)){
                        virtual_pad=None;
                        next_attempt=now;
                        vigem_connected.store(false,Ordering::SeqCst);
                        if let Ok(mut n)=status_note.lock(){
                            *n=if pc_suspended{"Paused · physical input restored".into()}else{"Waiting for a controller".into()};
                        }
                    }
                    if active && virtual_pad.is_none() && now>=next_attempt {
                        next_attempt=now+Duration::from_secs(3);
                        let note=match pad_bridge::Output::connect(snap.slot_index,&cfg){
                            Ok(pad)=>{
                                let note=pad.target.description();
                                virtual_pad=Some(pad);
                                vigem_connected.store(true,Ordering::SeqCst);
                                note
                            }
                            Err(e)=>e,
                        };
                        if let Ok(mut n)=status_note.lock(){*n=note;}
                    }
                }
                let frame = engine.process_snapshot(&snap, (0.0, 0.0));
                frames_processed.fetch_add(1, Ordering::Relaxed);

                if !snap.connected {
                    #[cfg(any(windows, target_os = "linux"))]
                    if let Some(ref mut pad) = virtual_pad {
                        if let Err(reason) = pad.submit(&snap, &frame, &cfg, true, elapsed_ms) {
                            virtual_pad = None;
                            vigem_connected.store(false, Ordering::SeqCst);
                            if let Ok(mut n) = status_note.lock() { *n = reason; }
                        }
                    }
                    release_all_mouse(&mut held_mouse_actions);
                    release_all_kb(&mut held_kb_bindings);
                    #[cfg(target_os="linux")]
                    win_input::prepare(false);
                    if let Ok(mut lf) = last_frame.lock() {
                        *lf = Some(frame);
                    }
                    thread::sleep(Duration::from_millis(25));
                    continue;
                }

                let active_btns = collect_active_buttons(&snap);

                // Controller shortcut: hold chord1 + chord2 (default View + Y) 650ms to toggle Mouse Mode
                if cfg.mouse_chord_enabled
                    && active_btns.contains(&cfg.mouse_chord_1)
                    && active_btns.contains(&cfg.mouse_chord_2)
                {
                    let started = *mouse_chord_start.get_or_insert(now);
                    if !mouse_chord_fired && now.duration_since(started) >= Duration::from_millis(650) {
                        mouse_chord_fired = true;
                        let cur = mouse_chord_override.unwrap_or(cfg.mouse_enabled);
                        mouse_chord_override = Some(!cur);
                    }
                } else {
                    mouse_chord_start = None;
                    mouse_chord_fired = false;
                }

                // Controller shortcut: hold View + Menu 850ms to pause/resume PC Mode
                if cfg.enabled && active_btns.contains("View") && active_btns.contains("Menu") {
                    let started = *pc_pause_start.get_or_insert(now);
                    if !pc_pause_fired && now.duration_since(started) >= Duration::from_millis(850) {
                        pc_pause_fired = true;
                        pc_suspended = !pc_suspended;
                    }
                } else {
                    pc_pause_start = None;
                    pc_pause_fired = false;
                }

                let effective_mouse_on = mouse_chord_override.unwrap_or(cfg.mouse_enabled) && !(cfg!(target_os="linux") && pc_suspended);
                #[cfg(target_os="linux")]
                if effective_mouse_on || (cfg.enabled && !pc_suspended && !cfg.keyboard_bindings.is_empty()){win_input::prepare(true);}

                // 1. LIVE MOUSE MODE (Pointer + Scroll + Buttons + Media + Precision Hold)
                if effective_mouse_on {
                    let precision_held = active_btns.iter().any(|b| {
                        cfg.mouse_mappings
                            .get(b)
                            .map(|a| {
                                let l = a.to_ascii_lowercase();
                                l.contains("precision")
                            })
                            .unwrap_or(false)
                    });

                    let (vx, vy, hsx, vsy) =
                        compute_mouse_pointer_velocity(&snap, &cfg, precision_held);
                    frac_dx += vx * dt;
                    frac_dy += vy * dt;
                    let dx = frac_dx.trunc() as i32;
                    let dy = frac_dy.trunc() as i32;
                    frac_dx -= dx as f32;
                    frac_dy -= dy as f32;

                    frac_wheel += vsy * dt * 120.0;
                    let wheel = if frac_wheel.abs() >= 24.0 {
                        let w = frac_wheel.trunc() as i32;
                        frac_wheel -= w as f32;
                        w
                    } else {
                        0
                    };
                    if dx != 0 || dy != 0 || wheel != 0 {
                        let sent = win_input::inject_mouse_motion(dx, dy, wheel);
                        if sent > 0 {
                            mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                        }
                    }

                    frac_hwheel += hsx * dt * 120.0;
                    if frac_hwheel.abs() >= 24.0 {
                        let hw = frac_hwheel.trunc() as i32;
                        frac_hwheel -= hw as f32;
                        let sent = win_input::inject_mouse_hwheel(hw);
                        if sent > 0 {
                            mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                        }
                    }

                    // Release mouse actions for buttons no longer held
                    let released: Vec<String> = held_mouse_actions
                        .keys()
                        .filter(|b| !active_btns.contains(*b)
                            || cfg.mouse_turbo_rates.get(*b).copied().unwrap_or(0)>0
                            || cfg.mouse_mappings.get(*b)!=held_mouse_actions.get(*b))
                        .cloned()
                        .collect();
                    mouse_turbo_next.retain(|btn,_|active_btns.contains(btn));
                    for btn in released {
                        if let Some(act) = held_mouse_actions.remove(&btn) {
                            let sent = dispatch_mouse_action(&act, false);
                            mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                        }
                        mouse_turbo_next.remove(&btn);
                    }

                    // Press / turbo mouse actions for active buttons
                    for btn in &active_btns {
                        let Some(action) = cfg.mouse_mappings.get(btn) else {
                            continue;
                        };
                        let turbo_hz = cfg.mouse_turbo_rates.get(btn).copied().unwrap_or(0);
                        if turbo_hz > 0 {
                            let interval = Duration::from_millis((1000u64 / u64::from(turbo_hz)).max(25));
                            let due = mouse_turbo_next
                                .get(btn)
                                .map(|&t| now >= t)
                                .unwrap_or(true);
                            if due {
                                let s1 = dispatch_mouse_action(action, true);
                                let s2 = dispatch_mouse_action(action, false);
                                mouse_events_injected.fetch_add(u64::from(s1 + s2), Ordering::Relaxed);
                                mouse_turbo_next.insert(btn.clone(), now + interval);
                            }
                        } else if !held_mouse_actions.contains_key(btn) {
                            let sent = dispatch_mouse_action(action, true);
                            mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                            held_mouse_actions.insert(btn.clone(), action.clone());
                        }
                    }
                } else if !held_mouse_actions.is_empty() {
                    release_all_mouse(&mut held_mouse_actions);
                }

                // 2. LIVE PC MODE KEYBOARD BINDINGS (Hold / Tap / Toggle / Turbo via SendInput)
                if cfg.enabled && !pc_suspended && !effective_mouse_on {
                    for (btn, binding) in &cfg.keyboard_bindings {
                        let vks = parse_key_binding_vks(binding);
                        if vks.is_empty() {
                            continue;
                        }
                        let is_down = active_btns.contains(btn);
                        let was_down = prev_kb_buttons.contains(btn);
                        let mode = cfg
                            .keyboard_modes
                            .get(btn)
                            .map(String::as_str)
                            .unwrap_or("Hold");
                        let turbo_hz = cfg.keyboard_turbo_hz.get(btn).copied().unwrap_or(0);

                        if mode.eq_ignore_ascii_case("Turbo") || turbo_hz > 0 {
                            if is_down {
                                let hz = turbo_hz.max(8);
                                let interval =
                                    Duration::from_millis((1000u64 / u64::from(hz)).max(25));
                                let due = kb_turbo_next
                                    .get(btn)
                                    .map(|&t| now >= t)
                                    .unwrap_or(true);
                                if due {
                                    let sent = win_input::inject_vk_tap(&vks);
                                    mouse_events_injected
                                        .fetch_add(u64::from(sent), Ordering::Relaxed);
                                    kb_turbo_next.insert(btn.clone(), now + interval);
                                }
                            } else {
                                kb_turbo_next.remove(btn);
                            }
                        } else if mode.eq_ignore_ascii_case("Tap") {
                            if is_down && !was_down {
                                let sent = win_input::inject_vk_tap(&vks);
                                mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                            }
                        } else if mode.eq_ignore_ascii_case("Toggle") {
                            if is_down && !was_down {
                                if toggled_kb_buttons.remove(btn) {
                                    let sent = win_input::inject_vk_combo(&vks, false);
                                    held_kb_bindings.remove(btn);
                                    mouse_events_injected
                                        .fetch_add(u64::from(sent), Ordering::Relaxed);
                                } else {
                                    let sent = win_input::inject_vk_combo(&vks, true);
                                    toggled_kb_buttons.insert(btn.clone());
                                    held_kb_bindings.insert(btn.clone(), vks);
                                    mouse_events_injected
                                        .fetch_add(u64::from(sent), Ordering::Relaxed);
                                }
                            }
                        } else {
                            // Default: Hold mode
                            if is_down && !held_kb_bindings.contains_key(btn) {
                                let sent = win_input::inject_vk_combo(&vks, true);
                                held_kb_bindings.insert(btn.clone(), vks);
                                mouse_events_injected.fetch_add(u64::from(sent), Ordering::Relaxed);
                            } else if !is_down && held_kb_bindings.contains_key(btn) {
                                if let Some(prev_vks) = held_kb_bindings.remove(btn) {
                                    let sent = win_input::inject_vk_combo(&prev_vks, false);
                                    mouse_events_injected
                                        .fetch_add(u64::from(sent), Ordering::Relaxed);
                                }
                            }
                        }
                    }

                    // Release any keyboard keys removed from config while held
                    let stale_kb: Vec<String> = held_kb_bindings
                        .keys()
                        .filter(|b| !cfg.keyboard_bindings.contains_key(*b))
                        .cloned()
                        .collect();
                    for btn in stale_kb {
                        if let Some(prev_vks) = held_kb_bindings.remove(&btn) {
                            let _ = win_input::inject_vk_combo(&prev_vks, false);
                        }
                        toggled_kb_buttons.remove(&btn);
                    }
                    prev_kb_buttons = active_btns.clone();
                } else if !held_kb_bindings.is_empty() {
                    release_all_kb(&mut held_kb_bindings);
                    toggled_kb_buttons.clear();
                    prev_kb_buttons.clear();
                }

                #[cfg(target_os="linux")]
                if !effective_mouse_on && (!cfg.enabled || pc_suspended || cfg.keyboard_bindings.is_empty()){win_input::prepare(false);}
                #[cfg(any(windows,target_os="linux"))]
                if let Some(ref mut vpad) = virtual_pad {
                    let passthrough = pc_suspended.then(PcModeConfig::default);
                    let effective = passthrough.as_ref().unwrap_or(&cfg);
                    if let Err(reason) = vpad.submit(&snap, &frame, effective, effective_mouse_on, elapsed_ms) {
                        virtual_pad = None;
                        next_attempt = now + Duration::from_secs(3);
                        vigem_connected.store(false, Ordering::SeqCst);
                        if let Ok(mut n) = status_note.lock() { *n = reason; }
                    }
                }

                if let Ok(mut lf) = last_frame.lock() {
                    *lf = Some(frame);
                }

                let sleep_ms = match cfg.polling_hz {
                    1000 => 1,
                    750 | 500 => 2,
                    _ => 4,
                };
                thread::sleep(Duration::from_millis(sleep_ms));
            }

            release_all_mouse(&mut held_mouse_actions);
            release_all_kb(&mut held_kb_bindings);
            #[cfg(any(windows, target_os = "linux"))]
            drop(virtual_pad);
            vigem_connected.store(false, Ordering::SeqCst);
            #[cfg(target_os = "windows")]
            {
                unsafe {
                    win_input::timeEndPeriod(1);
                }
            }
            running.store(false, Ordering::SeqCst);
        });

        self.handle = Some(handle);
        self.status()
    }

    pub fn stop(&mut self) -> PcModeRuntimeStatus {
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
        self.running.store(false, Ordering::SeqCst);
        self.vigem_connected.store(false, Ordering::SeqCst);
        self.status()
    }

    pub fn status(&self) -> PcModeRuntimeStatus {
        let is_running = self.running.load(Ordering::SeqCst);
        let probe = crate::pipeline::probe_driver_environment();
        let cfg = self
            .shared_config
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let last = self.last_frame.lock().ok().and_then(|g| g.clone());
        let note = self
            .status_note
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        PcModeRuntimeStatus {
            running: is_running,
            slot_index: self.active_slot,
            poll_hz: u32::from(cfg.polling_hz.max(250)),
            frames_processed: self.frames_processed.load(Ordering::Relaxed),
            mouse_events_injected: self.mouse_events_injected.load(Ordering::Relaxed),
            vigembus_detected: probe.vigembus_installed || self.vigem_connected.load(Ordering::SeqCst),
            last_frame: last,
            message: if is_running {
                if !note.is_empty() {
                    note
                } else {
                    format!(
                        "Live runtime active on P{} ({} Hz requested)",
                        self.active_slot, cfg.polling_hz
                    )
                }
            } else {
                "PC Mode / Mouse runtime stopped".into()
            },
        }
    }
}

impl Drop for PcModeRuntime {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_output_applies_remaps_turbo_trigger_and_axis_depth() {
        let mut cfg=PcModeConfig::default();
        cfg.raw_bypass=true;
        cfg.g7_output_bits=Some(12);
        cfg.remaps.insert("A".into(),"Y".into());
        cfg.remaps.insert("B".into(),"RT".into());
        cfg.turbo_hz.insert("A".into(),10);
        let mut snap=XInputSnapshot::disconnected(1);
        snap.connected=true;
        snap.left_stick_x=0.333;
        snap.pressed_buttons=vec!["A".into(),"B".into()];
        let frame=PcModeEngine::new().process_snapshot(&snap,(0.,0.));
        let sample=|t|pad_frame(&snap,&frame,&cfg,t,&mut Default::default());
        assert_eq!(sample(0).buttons,0x8000);
        assert_eq!(sample(75).buttons,0);
        assert_eq!(sample(0).triggers,[0,255]);
        assert_eq!(sample(0).sticks[0],output_axis(0.333,Some(12)));
    }

    #[test]
    fn parses_keyboard_and_combo_bindings_to_virtual_keys() {
        assert_eq!(parse_key_binding_vks("Space"), vec![0x20]);
        assert_eq!(parse_key_binding_vks("Alt + Tab"), vec![0xA4, 0x09]);
        assert_eq!(parse_key_binding_vks("Ctrl+Shift+M"), vec![0xA2, 0xA0, 0x4D]);
        assert_eq!(parse_key_binding_vks("Screenshot"), vec![0x5B, 0xA0, 0x53]);
        assert_eq!(parse_key_binding_vks("Native"), Vec::<u16>::new());
    }

    #[test]
    fn runtime_starts_processes_frames_and_stops_cleanly() {
        assert_eq!(inject_mouse_motion(0, 0, 0), 0);
        let mut rt = PcModeRuntime::new();
        let started = rt.start(1, PcModeConfig::default());
        assert!(started.running);
        thread::sleep(Duration::from_millis(20));
        let stopped = rt.stop();
        assert!(!stopped.running);
        assert!(stopped.frames_processed >= 1);
    }
}
