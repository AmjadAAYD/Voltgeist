use serde::{Deserialize, Serialize};

pub const XINPUT_BTN_START: u16 = 0x0010;
pub const XINPUT_BTN_RB: u16 = 0x0200;
pub const XINPUT_BTN_GUIDE: u16 = 0x0400;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct XInputSnapshot {
    pub slot_index: u8,
    pub connected: bool,
    pub packet_number: u32,
    pub left_stick_x: f32,
    pub left_stick_y: f32,
    pub right_stick_x: f32,
    pub right_stick_y: f32,
    pub left_trigger: f32,
    pub right_trigger: f32,
    pub pressed_buttons: Vec<String>,
    pub battery_pct: Option<u8>,
    pub battery_kind: String,
    pub guide_supported: bool,
}

impl XInputSnapshot {
    pub fn disconnected(slot_index: u8) -> Self {
        Self {
            slot_index,
            connected: false,
            packet_number: 0,
            left_stick_x: 0.0,
            left_stick_y: 0.0,
            right_stick_x: 0.0,
            right_stick_y: 0.0,
            left_trigger: 0.0,
            right_trigger: 0.0,
            pressed_buttons: Vec::new(),
            battery_pct: None,
            battery_kind: "Disconnected".into(),
            guide_supported: false,
        }
    }
}

pub fn decode_button_mask(mask: u16) -> Vec<String> {
    const TABLE: &[(u16, &str)] = &[
        (0x1000, "A"),
        (0x2000, "B"),
        (0x4000, "X"),
        (0x8000, "Y"),
        (0x0100, "LB"),
        (0x0200, "RB"),
        (0x0040, "L3"),
        (0x0080, "R3"),
        (0x0001, "D-pad Up"),
        (0x0002, "D-pad Down"),
        (0x0004, "D-pad Left"),
        (0x0008, "D-pad Right"),
        (0x0020, "View"),
        (0x0010, "Menu"),
        (0x0400, "Home"),
    ];
    TABLE
        .iter()
        .filter_map(|&(bit, label)| ((mask & bit) != 0).then(|| label.to_string()))
        .collect()
}

pub fn normalize_axis(raw: i16) -> f32 {
    if raw >= 0 {
        (f32::from(raw) / 32767.0).clamp(-1.0, 1.0)
    } else {
        (f32::from(raw) / 32768.0).clamp(-1.0, 1.0)
    }
}

#[cfg(target_os = "windows")]
mod win_ffi {
    use super::*;
    use core::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct XInputGamepad {
        w_buttons: u16,
        b_left_trigger: u8,
        b_right_trigger: u8,
        s_thumb_lx: i16,
        s_thumb_ly: i16,
        s_thumb_rx: i16,
        s_thumb_ry: i16,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct XInputStateEx {
        dw_packet_number: u32,
        gamepad: XInputGamepad,
        reserved: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct XInputVibration {
        w_left_motor_speed: u16,
        w_right_motor_speed: u16,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct XInputBatteryInfo {
        battery_type: u8,
        battery_level: u8,
    }

    type FnGetStateEx = unsafe extern "system" fn(u32, *mut XInputStateEx) -> u32;
    type FnSetState = unsafe extern "system" fn(u32, *const XInputVibration) -> u32;
    type FnGetBattery = unsafe extern "system" fn(u32, u8, *mut XInputBatteryInfo) -> u32;

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryA(lp_lib_file_name: *const u8) -> *mut c_void;
        fn GetProcAddress(h_module: *mut c_void, lp_proc_name: *const u8) -> *mut c_void;
    }

    use std::sync::OnceLock;

    #[derive(Clone, Copy)]
    struct XInputApi {
        get_state: FnGetStateEx,
        guide_supported: bool,
        set_state: Option<FnSetState>,
        get_battery: Option<FnGetBattery>,
    }

    unsafe impl Send for XInputApi {}
    unsafe impl Sync for XInputApi {}

    static CACHED_XINPUT: OnceLock<Option<XInputApi>> = OnceLock::new();

    fn load_xinput() -> Option<XInputApi> {
        *CACHED_XINPUT.get_or_init(|| {
            const DLLS: [&[u8]; 3] = [
                b"XInput1_4.dll\0",
                b"xinput1_3.dll\0",
                b"XInput9_1_0.dll\0",
            ];
            unsafe {
                for dll in DLLS {
                    let hmod = LoadLibraryA(dll.as_ptr());
                    if hmod.is_null() {
                        continue;
                    }
                    let ordinal_100 = 100usize as *const u8;
                    let ex_ptr = GetProcAddress(hmod, ordinal_100);
                    let std_ptr = GetProcAddress(hmod, b"XInputGetState\0".as_ptr());
                    let (get_state, guide_supported) = if !ex_ptr.is_null() {
                        (core::mem::transmute::<*mut c_void, FnGetStateEx>(ex_ptr), true)
                    } else if !std_ptr.is_null() {
                        (core::mem::transmute::<*mut c_void, FnGetStateEx>(std_ptr), false)
                    } else {
                        continue;
                    };

                    let set_ptr = GetProcAddress(hmod, b"XInputSetState\0".as_ptr());
                    let bat_ptr = GetProcAddress(hmod, b"XInputGetBatteryInformation\0".as_ptr());

                    return Some(XInputApi {
                        get_state,
                        guide_supported,
                        set_state: (!set_ptr.is_null())
                            .then(|| core::mem::transmute::<*mut c_void, FnSetState>(set_ptr)),
                        get_battery: (!bat_ptr.is_null())
                            .then(|| core::mem::transmute::<*mut c_void, FnGetBattery>(bat_ptr)),
                    });
                }
            }
            None
        })
    }

    pub fn poll_buttons_fast(slot_index: u8) -> Option<u16> {
        if !(1..=4).contains(&slot_index) {
            return None;
        }
        let api = load_xinput()?;
        let mut state = XInputStateEx::default();
        let rc = unsafe { (api.get_state)(u32::from(slot_index - 1), &mut state) };
        if rc == 0 {
            Some(state.gamepad.w_buttons)
        } else {
            None
        }
    }

    pub fn poll_slot(slot_index: u8) -> XInputSnapshot {
        read_slot(slot_index, true)
    }

    pub fn read_slot(slot_index:u8, battery:bool) -> XInputSnapshot {
        if !(1..=4).contains(&slot_index) {
            return XInputSnapshot::disconnected(slot_index);
        }
        let Some(api) = load_xinput() else {
            return XInputSnapshot::disconnected(slot_index);
        };
        let user_idx = u32::from(slot_index - 1);
        let mut state = XInputStateEx::default();
        let rc = unsafe { (api.get_state)(user_idx, &mut state) };
        if rc != 0 {
            return XInputSnapshot::disconnected(slot_index);
        }

        let mut battery_pct = None;
        let mut battery_kind = "Unknown".to_string();
        if let Some(get_bat) = api.get_battery.filter(|_| battery) {
            let mut bat = XInputBatteryInfo::default();
            let brc = unsafe { get_bat(user_idx, 0, &mut bat) };
            if brc == 0 {
                match bat.battery_type {
                    0 => {
                        battery_kind = "Disconnected".into();
                        battery_pct = None;
                    }
                    1 => {
                        battery_kind = "Wired".into();
                        battery_pct = None;
                    }
                    2 => {
                        battery_kind = "Alkaline".into();
                        battery_pct = Some(match bat.battery_level {
                            0 => 15,
                            1 => 40,
                            2 => 72,
                            _ => 98,
                        });
                    }
                    3 => {
                        battery_kind = "NiMH".into();
                        battery_pct = Some(match bat.battery_level {
                            0 => 15,
                            1 => 40,
                            2 => 72,
                            _ => 98,
                        });
                    }
                    _ => {
                        // BATTERY_TYPE_UNKNOWN (0xFF): XInput cannot read battery over this bridge/dongle.
                        // Never fabricate a fake percentage here; HID / BLE / PnP telemetry fills the real value.
                        battery_kind = "Not reported".into();
                        battery_pct = None;
                    }
                }
            }
        }

        XInputSnapshot {
            slot_index,
            connected: true,
            packet_number: state.dw_packet_number,
            left_stick_x: normalize_axis(state.gamepad.s_thumb_lx),
            left_stick_y: normalize_axis(state.gamepad.s_thumb_ly),
            right_stick_x: normalize_axis(state.gamepad.s_thumb_rx),
            right_stick_y: normalize_axis(state.gamepad.s_thumb_ry),
            left_trigger: f32::from(state.gamepad.b_left_trigger) / 255.0,
            right_trigger: f32::from(state.gamepad.b_right_trigger) / 255.0,
            pressed_buttons: decode_button_mask(state.gamepad.w_buttons),
            battery_pct,
            battery_kind,
            guide_supported: api.guide_supported,
        }
    }

    pub fn config_sequence(slot:u8, repeats:usize)->Result<(),String>{
        if !super::physical_slot(slot){return Err("No physical player".into());}
        let set=load_xinput().and_then(|api|api.set_state).ok_or("XInput unavailable")?;
        for _ in 0..repeats {
            for (left,right) in [(1u16,0u16),(0,1),(1,1),(5,1),(0,0)] {
                let motors=XInputVibration{w_left_motor_speed:left<<8,w_right_motor_speed:right<<8};
                if unsafe{set(u32::from(slot-1),&motors)}!=0 {return Ok(());}
                std::thread::sleep(std::time::Duration::from_millis(16));
            }
            std::thread::sleep(std::time::Duration::from_millis(340));
        }
        Ok(())
    }

    pub fn set_rumble_continuous(slot_index: u8, left_pct: u8, right_pct: u8) -> Result<u8, String> {
        let Some(api) = load_xinput() else {
            return Err("XInput runtime DLL unavailable on this host".into());
        };
        let Some(set_state) = api.set_state else {
            return Err("XInputSetState export unavailable".into());
        };
        let to_u16 = |pct: u8| -> u16 { ((u32::from(pct.min(100)) * 65_535) / 100) as u16 };
        let vib = XInputVibration {
            w_left_motor_speed: to_u16(left_pct),
            w_right_motor_speed: to_u16(right_pct),
        };
        if !super::physical_slot(slot_index) {
            return Err("Select a physical player slot".into());
        }
        let rc = unsafe { set_state(u32::from(slot_index - 1), &vib) };
        if rc == 0 {
            Ok(slot_index)
        } else {
            Err(format!("XInput P{slot_index} unavailable ({rc})"))
        }
    }

    pub fn pulse_rumble(
        slot_index: u8,
        left_pct: u8,
        right_pct: u8,
        duration_ms: u16,
    ) -> Result<String, String> {
        let resolved_slot = set_rumble_continuous(slot_index, left_pct, right_pct)?;
        let user_idx = u32::from(resolved_slot - 1);
        let clamped_ms = duration_ms.clamp(50, 1200);
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(u64::from(clamped_ms)));
            if let Some(stop_api) = load_xinput() {
                if let Some(stop_fn) = stop_api.set_state {
                    let zero = XInputVibration {
                        w_left_motor_speed: 0,
                        w_right_motor_speed: 0,
                    };
                    unsafe {
                        let _ = stop_fn(user_idx, &zero);
                    }
                }
            }
        });

        Ok(format!(
            "Dispatched {clamped_ms}ms XInput pulse on P{resolved_slot} (L {left_pct}% / R {right_pct}%)"
        ))
    }
}

#[cfg(target_os = "linux")]
use crate::linux_pad as win_ffi;

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
mod win_ffi {
    use super::*;

    pub fn poll_buttons_fast(_slot_index: u8) -> Option<u16> {
        None
    }

    pub fn poll_slot(slot_index: u8) -> XInputSnapshot {
        XInputSnapshot::disconnected(slot_index)
    }

    pub fn set_rumble_continuous(slot_index: u8, _left_pct: u8, _right_pct: u8) -> Result<u8, String> {
        Err(format!("XInput rumble requires Windows or Linux host (P{slot_index})"))
    }

    pub fn pulse_rumble(
        slot_index: u8,
        left_pct: u8,
        right_pct: u8,
        duration_ms: u16,
    ) -> Result<String, String> {
        Err(format!(
            "XInput rumble requires Windows or Linux host (P{slot_index} L={left_pct}% R={right_pct}% {duration_ms}ms)"
        ))
    }
}

// Discovery, HUD, button shortcuts and the runtime must ignore our own output.
static VIRTUAL_SLOT: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub fn set_virtual_slot(slot: Option<u8>) {
    VIRTUAL_SLOT.store(slot.unwrap_or(0), std::sync::atomic::Ordering::Release);
}

fn physical_slot(slot: u8) -> bool {
    (1..=4).contains(&slot) && VIRTUAL_SLOT.load(std::sync::atomic::Ordering::Acquire) != slot
}

#[test]
fn virtual_player_is_never_a_physical_source() {
    set_virtual_slot(Some(4));
    let slots = (0..=5).filter(|s| physical_slot(*s)).collect::<Vec<_>>();
    set_virtual_slot(None);
    assert_eq!(slots, [1, 2, 3]);
    assert!(physical_slot(4));
}

pub fn poll_xinput_buttons_fast(slot_index: u8) -> Option<u16> {
    if !physical_slot(slot_index) { return None; }
    #[cfg(windows)]
    if let Some(value)=crate::windows_gamepad::mask(slot_index) {return value;}
    win_ffi::poll_buttons_fast(slot_index)
}

pub fn poll_motion_sample(slot_index: u8) -> XInputSnapshot {
    if !physical_slot(slot_index) { return XInputSnapshot::disconnected(slot_index); }
    #[cfg(windows)]
    if let Some(value)=crate::windows_gamepad::sample(slot_index) {return value;}
    #[cfg(target_os="windows")]
    { win_ffi::read_slot(slot_index,false) }
    #[cfg(not(target_os="windows"))]
    { win_ffi::poll_slot(slot_index) }
}

pub fn poll_xinput_slot(slot_index: u8) -> XInputSnapshot {
    if !physical_slot(slot_index) { return XInputSnapshot::disconnected(slot_index); }
    #[cfg(windows)]
    if let Some(value)=crate::windows_gamepad::sample(slot_index) {return value;}
    win_ffi::poll_slot(slot_index)
}

pub fn poll_all_xinput_slots() -> Vec<XInputSnapshot> {
    (1..=4).map(poll_xinput_slot).collect()
}

pub fn find_first_connected_slot(exclude_slot: Option<u8>) -> Option<XInputSnapshot> {
    for idx in 1..=4u8 {
        if exclude_slot == Some(idx) {
            continue;
        }
        let snap = poll_xinput_slot(idx);
        if snap.connected {
            return Some(snap);
        }
    }
    None
}

pub fn set_xinput_rumble_continuous(
    slot_index: u8,
    left_pct: u8,
    right_pct: u8,
) -> Result<u8, String> {
    #[cfg(windows)]
    if let Some(value)=crate::windows_gamepad::motors(slot_index,left_pct,right_pct,None) {return value;}
    win_ffi::set_rumble_continuous(slot_index, left_pct, right_pct)
}

pub fn pulse_xinput_rumble(
    slot_index: u8,
    left_pct: u8,
    right_pct: u8,
    duration_ms: u16,
) -> Result<String, String> {
    #[cfg(windows)]
    if let Some(value)=crate::windows_gamepad::motors(slot_index,left_pct,right_pct,Some(duration_ms)) {return value.map(|p|format!("Windows Gaming Input P{p}"));}
    win_ffi::pulse_rumble(slot_index, left_pct, right_pct, duration_ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_xinput_button_mask_including_guide() {
        let buttons = decode_button_mask(0x1000 | 0x0400 | 0x0010);
        assert_eq!(buttons, vec!["A", "Menu", "Home"]);
    }

    #[test]
    fn normalizes_signed_thumb_axes() {
        assert!((normalize_axis(32767) - 1.0).abs() < 0.001);
        assert!((normalize_axis(-32768) + 1.0).abs() < 0.001);
        assert_eq!(normalize_axis(0), 0.0);
    }
}

#[cfg(windows)]
pub(crate) fn enter_ultimate_config(radio:bool)->Result<(),String>{
    let ids=crate::usb_pnp::enumerate_pnp_instance_ids();
    let connected=poll_all_xinput_slots().into_iter().filter(|s|s.connected).collect::<Vec<_>>();
    if connected.len()!=1 || ids.iter().filter(|id|id.to_ascii_uppercase().starts_with(r"USB\VID_2DC8&PID_3106")&&!id.contains("&MI_")).count()!=1{
        return Err("Connect only the requested Ultimate controller in XInput mode.".into());
    }
    win_ffi::config_sequence(connected[0].slot_index,if radio{3}else{1})
}
