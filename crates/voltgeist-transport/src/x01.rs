//! EasySMX X01, wired XUSB only. See THIRD_PARTY.md for the PadLab research.
//! An ordinary Xbox 360 ID is not a model match. Only the owner can bind a device.
use crate::xinput::{decode_button_mask, normalize_axis, XInputSnapshot};
use std::sync::Mutex;

pub fn physical_candidate(instance: &str) -> bool {
    let upper = instance.to_ascii_uppercase();
    upper
        .strip_prefix("USB\\VID_045E&PID_028E\\")
        .is_some_and(|tail| {
            !tail.is_empty()
                && !tail.contains('\\')
                && !["VIGEM", "NEFARIUS", "VJOY", "HIDHIDE"]
                    .iter()
                    .any(|s| tail.contains(s))
        })
}

pub fn decode(slot: u8, bytes: &[u8]) -> Option<XInputSnapshot> {
    let report: &[u8; 29] = bytes.try_into().ok()?;
    if report[2] != 1 {
        return None;
    }
    let mut snap = XInputSnapshot::disconnected(slot);
    snap.connected = true;
    snap.packet_number = u32::from_le_bytes(report[5..9].try_into().ok()?);
    snap.pressed_buttons = decode_button_mask(u16::from_le_bytes([report[11], report[12]]));
    let axis = |i: usize| normalize_axis(i16::from_le_bytes([report[i], report[i + 1]]));
    snap.left_stick_x = axis(15);
    snap.left_stick_y = axis(17);
    snap.right_stick_x = axis(19);
    snap.right_stick_y = axis(21);
    snap.left_trigger = f32::from(report[13]) / 255.0;
    snap.right_trigger = f32::from(report[14]) / 255.0;
    snap.battery_kind = "Wired".into();
    snap.guide_supported = true;
    for (bit, name) in [(64, "M"), (1, "M1"), (2, "M2"), (4, "M3"), (8, "M4")] {
        if report[23] & bit != 0 {
            snap.pressed_buttons.push(name.into());
        }
    }
    Some(snap)
}

struct Binding {
    slot: u8,
    instance: String,
    file: std::fs::File,
}
static SOURCE: Mutex<Option<Binding>> = Mutex::new(None);

#[cfg(windows)]
fn read(binding: &Binding) -> Option<XInputSnapshot> {
    use std::{ffi::c_void, os::windows::io::AsRawHandle};
    #[link(name = "kernel32")]
    extern "system" {
        fn DeviceIoControl(
            file: *mut c_void,
            code: u32,
            input: *const u8,
            input_size: u32,
            output: *mut u8,
            output_size: u32,
            returned: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
    }
    let request = [1u8, 1, 0];
    let mut data = [0u8; 29];
    let mut count = 0;
    // Synchronous XUSB_GET_STATE. Both buffers and the OS handle live through the call.
    let ok = unsafe {
        DeviceIoControl(
            binding.file.as_raw_handle(),
            0x8000E00C,
            request.as_ptr(),
            3,
            data.as_mut_ptr(),
            29,
            &mut count,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 || count != 29 {
        return None;
    }
    decode(binding.slot, &data)
}
#[cfg(not(windows))]
fn read(_: &Binding) -> Option<XInputSnapshot> {
    None
}

pub fn candidates() -> Vec<String> {
    #[cfg(windows)]
    return crate::d10_winusb::xusb_paths()
        .into_iter()
        .map(|(_, id)| id)
        .collect();
    #[cfg(not(windows))]
    Vec::new()
}

pub fn selected(slot: u8) -> Option<String> {
    SOURCE
        .lock()
        .ok()?
        .as_ref()
        .filter(|s| s.slot == slot)
        .map(|s| s.instance.clone())
}

pub fn bind(slot: u8, instance: Option<String>) -> Result<(), String> {
    let mut guard = SOURCE.lock().map_err(|_| "Input reader busy")?;
    if guard.as_ref().is_some_and(|b| b.slot != slot) {
        return Err("Another player is using the X01 reader.".into());
    }
    let Some(id) = instance else {
        *guard = None;
        return Ok(());
    };
    if !physical_candidate(&id) {
        return Err("Choose a physical USB controller.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let mut matches = crate::d10_winusb::xusb_paths()
            .into_iter()
            .filter(|(_, key)| key.eq_ignore_ascii_case(&id));
        let (path, instance) = matches
            .next()
            .ok_or("Controller disconnected. Scan again.")?;
        if matches.next().is_some() {
            return Err("Ambiguous XUSB interface.".into());
        }
        // XUSB_GET_STATE requires read and write access. No output IOCTLs are issued.
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(3)
            .open(path)
            .map_err(|e| e.to_string())?;
        let candidate = Binding {
            slot,
            instance,
            file,
        };
        read(&candidate).ok_or("No valid XUSB report. Check wired XInput mode.")?;
        *guard = Some(candidate);
        Ok(())
    }
    #[cfg(not(windows))]
    Err("The XUSB reader requires Windows.".into())
}

pub fn snapshot(slot: u8) -> Option<XInputSnapshot> {
    #[cfg(windows)]
    if let Some(s)=crate::windows_gamepad::sample(slot){return s.connected.then_some(s)}
    #[cfg(target_os="linux")]
    {
        let snap = crate::xinput::poll_xinput_slot(slot);
        return snap.connected.then_some(snap);
    }
    #[cfg(not(target_os="linux"))]
    {
        let mut source = SOURCE.lock().ok()?;
        let snap = read(source.as_ref().filter(|b| b.slot == slot)?);
        // Release the stale XUSB handle under the same lock. Do not silently
        // bind another Xbox device with this shared USB ID.
        if snap.is_none() { *source = None; }
        snap
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn failed_xusb_read_drops_only_the_bound_handle() {
        *SOURCE.lock().unwrap()=Some(Binding{slot:2,instance:"fixture".into(),file:std::fs::File::open("NUL").unwrap()});
        assert!(snapshot(1).is_none());
        assert_eq!(selected(2).as_deref(),Some("fixture"));
        assert!(snapshot(2).is_none());
        assert!(selected(2).is_none());
    }
    #[test]
    fn only_top_level_physical_instances_are_candidates() {
        assert!(physical_candidate("USB\\VID_045E&PID_028E\\ABC"));
        for id in [
            "USB\\VID_045E&PID_028E\\VIGEM",
            "USB\\VID_045E&PID_028E\\A\\B",
            "HID\\VID_045E&PID_028E\\ABC",
            "USB\\VID_045E&PID_028E&IG_00\\ABC",
            "USB\\VID_045E&PID_028E\\",
        ] {
            assert!(!physical_candidate(id));
        }
    }
    #[test]
    fn all_five_buttons_are_independent_of_guide_and_ordinary_input() {
        let mut r = [0u8; 29];
        r[2] = 1;
        r[5] = 23;
        r[12] = 0x14;
        r[13] = 255;
        r[16] = 128;
        r[21] = 255;
        r[22] = 127;
        for mask in 0..32u8 {
            r[23] = (mask & 15) | ((mask & 16) << 2) | 0xb0;
            let s = decode(1, &r).unwrap();
            assert_eq!(s.packet_number, 23);
            assert_eq!(
                (s.left_trigger, s.left_stick_x, s.right_stick_y),
                (1.0, -1.0, 1.0)
            );
            assert_eq!(&s.pressed_buttons[..2], ["A", "Home"]);
            for (i, name) in ["M1", "M2", "M3", "M4", "M"].iter().enumerate() {
                assert_eq!(
                    s.pressed_buttons.iter().any(|b| b == name),
                    mask & (1 << i) != 0
                );
            }
        }
        assert!(decode(1, &r[..28]).is_none());
        r[2] = 0;
        assert!(decode(1, &r).is_none());
    }
}
