use crate::xinput::{decode_button_mask, XInputSnapshot};
use std::sync::Mutex;
use windows::Gaming::Input::{Gamepad, GamepadVibration, RawGameController};

#[derive(serde::Serialize)]
pub struct Device {
    id: String,
    name: String,
    vid: u16,
    pid: u16,
    player: Option<u8>,
}

struct Binding {
    id: String,
    pad: Gamepad,
}
static PADS: Mutex<[Option<Binding>; 4]> = Mutex::new([None, None, None, None]);

fn devices() -> Result<Vec<(Device, Gamepad)>, String> {
    let list = Gamepad::Gamepads().map_err(|e| e.to_string())?;
    let mut found = vec![];
    for i in 0..list.Size().map_err(|e| e.to_string())? {
        let Ok(pad) = list.GetAt(i) else { continue };
        let Ok(raw) = RawGameController::FromGameController(&pad) else {
            continue;
        };
        let Ok(uid) = raw.NonRoamableId() else {
            continue;
        };
        let id = uid.to_string();
        let name = raw.DisplayName().map(|s| s.to_string()).unwrap_or_default();
        let upper = format!("{id} {name}").to_ascii_uppercase();
        if id.is_empty()
            || ["VIGEM", "VJOY", "NEFARIUS", "VIRTUAL"]
                .iter()
                .any(|s| upper.contains(s))
        {
            continue;
        }
        let player = PADS
            .lock()
            .map_err(|_| "Input busy")?
            .iter()
            .position(|b| b.as_ref().is_some_and(|b| b.id == id))
            .map(|i| i as u8 + 1);
        found.push((
            Device {
                id,
                name,
                vid: raw.HardwareVendorId().unwrap_or(0),
                pid: raw.HardwareProductId().unwrap_or(0),
                player,
            },
            pad,
        ));
    }
    Ok(found)
}

pub fn list() -> Result<Vec<Device>, String> {
    Ok(devices()?.into_iter().map(|(d, _)| d).collect())
}
pub fn bind(slot: u8, id: Option<String>) -> Result<(), String> {
    if !(1..=4).contains(&slot) {
        return Err("Invalid player".into());
    }
    let index = slot as usize - 1;
    let next = if let Some(id) = id {
        let (_, pad) = devices()?
            .into_iter()
            .find(|(d, _)| d.id == id)
            .ok_or("Refresh the controller list")?;
        pad.GetCurrentReading().map_err(|e| e.to_string())?;
        Some(Binding { id, pad })
    } else {
        None
    };
    let mut pads = PADS.lock().map_err(|_| "Input busy")?;
    if next.as_ref().is_some_and(|n| {
        pads.iter()
            .enumerate()
            .any(|(i, p)| i != index && p.as_ref().is_some_and(|p| p.id == n.id))
    }) {
        return Err("Already assigned to another player".into());
    }
    if let Some(old) = pads[index].take() {
        let _ = old.pad.SetVibration(GamepadVibration::default());
    }
    pads[index] = next;
    Ok(())
}
fn source(slot: u8) -> Option<Gamepad> {
    let pads = PADS.lock().ok()?;
    Some(
        pads.get(slot.checked_sub(1)? as usize)?
            .as_ref()?
            .pad
            .clone(),
    )
}
pub fn bound(slot: u8) -> bool {
    source(slot).is_some()
}
fn buttons(bits: u32) -> u16 {
    [
        16, 32, 4096, 8192, 16384, 32768, 1, 2, 4, 8, 256, 512, 64, 128,
    ]
    .iter()
    .enumerate()
    .fold(0, |m, (i, &v)| if bits & (1 << i) != 0 { m | v } else { m })
}
pub fn mask(slot: u8) -> Option<Option<u16>> {
    Some(
        source(slot)?
            .GetCurrentReading()
            .ok()
            .map(|r| buttons(r.Buttons.0)),
    )
}
pub fn sample(slot: u8) -> Option<XInputSnapshot> {
    let pad = source(slot)?;
    let mut s = XInputSnapshot::disconnected(slot);
    let Ok(r) = pad.GetCurrentReading() else {
        return Some(s);
    };
    s.connected = true;
    s.packet_number = r.Timestamp as u32;
    s.pressed_buttons = decode_button_mask(buttons(r.Buttons.0));
    for i in 0..4 {
        if r.Buttons.0 & (1 << (14 + i)) != 0 {
            s.pressed_buttons.push(format!("P{}", i + 1));
        }
    }
    s.left_trigger = r.LeftTrigger as f32;
    s.right_trigger = r.RightTrigger as f32;
    s.left_stick_x = r.LeftThumbstickX as f32;
    s.left_stick_y = r.LeftThumbstickY as f32;
    s.right_stick_x = r.RightThumbstickX as f32;
    s.right_stick_y = r.RightThumbstickY as f32;
    s.battery_kind = "Windows Gaming Input".into();
    Some(s)
}
pub fn motors(slot: u8, l: u8, r: u8, ms: Option<u16>) -> Option<Result<u8, String>> {
    let pad = source(slot)?;
    let result = pad.SetVibration(GamepadVibration {
        LeftMotor: l.min(100) as f64 / 100.,
        RightMotor: r.min(100) as f64 / 100.,
        ..Default::default()
    });
    if let Err(e) = result {
        return Some(Err(e.to_string()));
    }
    if let Some(ms) = ms {
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(ms.clamp(50, 1200) as u64));
            let _ = pad.SetVibration(GamepadVibration::default());
        });
    }
    Some(Ok(slot))
}
#[test]
fn windows_controls_are_distinct() {
    let expected = [
        "Menu",
        "View",
        "A",
        "B",
        "X",
        "Y",
        "D-pad Up",
        "D-pad Down",
        "D-pad Left",
        "D-pad Right",
        "LB",
        "RB",
        "L3",
        "R3",
    ];
    for (i, label) in expected.iter().enumerate() {
        assert_eq!(decode_button_mask(buttons(1 << i)), [*label]);
    }
    assert_eq!(buttons(0xf000), 192);
    assert_eq!(buttons(0x3c000), 0);
}
