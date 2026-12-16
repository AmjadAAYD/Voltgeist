//! Native Windows (`hid.dll`) and Linux (`/dev/hidraw*`) HID transport for 8BitDo (`VID 0x2DC8`).
//!
//! Uses verified configuration report channel (`Output 0x81`, `Input 0x02`) for:
//! - Live firmware version & 2.4G dongle battery telemetry
//! - Full CRC-checked onboard profile readback (V1 Bluetooth / V1 Radio / V2 Ultimate 2)
//! - Minimal dirty-chunk writes + per-format flash commit (`0x0123` V2 / `0x0015` V1)
//!   with mandatory full readback byte comparison
//! - Ultimate 2 LED theme switching (`cmd 0x40`)
//!
//! Strictly validates every outbound 64-byte report through `validate_safe_eightbitdo_packet`
//! so firmware-flash, bootloader, and unverified commands can never reach hardware.

use crate::usb_pnp::extract_vid_pid;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use voltgeist_protocol::eightbitdo::{
    eightbitdo_device_from_vid_pid,
    eightbitdo_native_format_for_pid, eightbitdo_pid_uses_gamepad_config_collection,
    validate_safe_eightbitdo_packet, EightBitDoDongleBattery, EightBitDoProfilePatch,
    EightBitDoProfileSummary, EightBitDoVersionInfo, Format, Profile, CMD_COMMIT_PROFILE,
    CMD_READ_PROFILE, CMD_REPORT_TOGGLE, CMD_SET_LED_THEME, CMD_WRITE_PROFILE, EIGHTBITDO_VID,
    ULTIMATE2_WIRELESS_INTERNAL_PID,
};
use voltgeist_protocol::ControllerModelId;

pub fn identity(path: &str) -> Option<(ControllerModelId, u16)> {
    let path = path.to_ascii_uppercase();
    if !["USB\\", "HID\\", "BTHENUM\\"]
        .iter()
        .any(|p| path.starts_with(p))
        || ["VIGEM", "NEFARIUS", "VJOY", "HIDHIDE"]
            .iter()
            .any(|p| path.contains(p))
    {
        return None;
    }
    let (vid, pid) = extract_vid_pid(&path)?;
    let pid = u16::from_str_radix(&pid, 16).ok()?;
    let model = eightbitdo_device_from_vid_pid(u16::from_str_radix(&vid, 16).ok()?, pid)?;
    Some((model, pid))
}

pub fn single_xinput_candidate<'a>(
    mut links: impl Iterator<Item = &'a str>,
    connected: usize,
) -> Option<ControllerModelId> {
    if connected != 1 {
        return None;
    }
    let (model, pid) = identity(links.next()?)?;
    if links.next().is_some() || !matches!(pid, 0x310a | 0x310b | 0x200f) {
        return None;
    }
    Some(model)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Interface {
    pub model: ControllerModelId,
    pub pid: String,
    pub native_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EightBitDoHidProbeReport {
    pub connected: bool,
    pub model_id: Option<ControllerModelId>,
    pub pid: Option<u16>,
    pub format: Option<Format>,
    pub interface_count: usize,
    pub native_supported: bool,
    pub firmware: Option<String>,
    pub battery_pct: Option<u8>,
    pub led_theme: Option<u8>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EightBitDoHidProfileReadout {
    pub model_id: Option<ControllerModelId>,
    pub pid: u16,
    pub format: Format,
    pub firmware: Option<String>,
    pub battery_pct: Option<u8>,
    pub led_theme: Option<u8>,
    pub profile: EightBitDoProfileSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EightBitDoHidApplyReport {
    pub hardware_written: bool,
    pub readback_verified: bool,
    pub chunks_written: usize,
    pub bytes_changed: usize,
    pub format: Format,
    pub profile: EightBitDoProfileSummary,
    pub summary: String,
}

#[derive(Debug, Clone)]
struct CachedEightBitDoTelemetry {
    captured_at: Instant,
    _pid: Option<u16>,
    battery_pct: Option<u8>,
    firmware: Option<String>,
}

const TELEMETRY_TTL: Duration = Duration::from_secs(90);
static LAST_TELEMETRY: OnceLock<Mutex<Option<CachedEightBitDoTelemetry>>> = OnceLock::new();

fn telemetry_cache() -> &'static Mutex<Option<CachedEightBitDoTelemetry>> {
    LAST_TELEMETRY.get_or_init(|| Mutex::new(None))
}

fn store_telemetry(pid: Option<u16>, battery_pct: Option<u8>, firmware: Option<String>) {
    if battery_pct.is_none() && firmware.is_none() {
        return;
    }
    if let Ok(mut guard) = telemetry_cache().lock() {
        let prev_bat = guard.as_ref().filter(|g|g._pid==pid).and_then(|g| g.battery_pct);
        let prev_fw = guard.as_ref().filter(|g|g._pid==pid).and_then(|g| g.firmware.clone());
        *guard = Some(CachedEightBitDoTelemetry {
            captured_at: Instant::now(),
            _pid: pid,
            battery_pct: battery_pct.or(prev_bat),
            firmware: firmware.or(prev_fw),
        });
    }
}

pub fn cached_eightbitdo_telemetry() -> Option<(Option<u8>, Option<String>)> {
    let guard = telemetry_cache().lock().ok()?;
    let entry = guard.as_ref()?;
    if entry.captured_at.elapsed() <= TELEMETRY_TTL {
        Some((entry.battery_pct, entry.firmware.clone()))
    } else {
        None
    }
}

pub fn probe() -> Vec<Interface> {
    let mut seen: Vec<(ControllerModelId, u16)> = Vec::new();
    for p in crate::usb_pnp::enumerate_pnp_instance_ids() {
        if let Some((model, pid)) = identity(&p) {
            if !seen.iter().any(|&(m, existing)| m == model && existing == pid) {
                seen.push((model, pid));
            }
        }
    }
    seen.into_iter()
        .map(|(model, pid)| Interface {
            model,
            pid: format!("{pid:04X}"),
            native_supported: eightbitdo_native_format_for_pid(pid).is_some(),
        })
        .collect()
}

fn format_display_label(fmt: Format) -> &'static str {
    match fmt {
        Format::Ultimate2 => "V2 (Ultimate 2)",
        Format::Bluetooth => "V1 (Bluetooth)",
        Format::Radio => "V1 (2.4 GHz Radio)",
    }
}

#[cfg(target_os = "windows")]
#[allow(clashing_extern_declarations)]
mod platform_hid {
    use super::*;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::ptr::{null, null_mut};

    type Handle = *mut c_void;
    type Hdevinfo = *mut c_void;

    const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;
    const DIGCF_PRESENT: u32 = 0x0000_0002;
    const DIGCF_DEVICEINTERFACE: u32 = 0x0000_0010;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const OPEN_EXISTING: u32 = 3;
    const FILE_FLAG_OVERLAPPED: u32 = 0x4000_0000;
    const ERROR_IO_PENDING: u32 = 997;
    const WAIT_OBJECT_0: u32 = 0;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    struct SpDeviceInterfaceData {
        cb_size: u32,
        interface_class_guid: Guid,
        flags: u32,
        reserved: usize,
    }

    #[repr(C)]
    struct HiddAttributes {
        size: u32,
        vendor_id: u16,
        product_id: u16,
        version_number: u16,
    }

    #[repr(C)]
    #[derive(Default)]
    struct HidpCaps {
        usage: u16,
        usage_page: u16,
        input_report_byte_length: u16,
        output_report_byte_length: u16,
        feature_report_byte_length: u16,
        reserved: [u16; 17],
        number_link_collection_nodes: u16,
        number_input_button_caps: u16,
        number_input_value_caps: u16,
        number_input_data_indices: u16,
        number_output_button_caps: u16,
        number_output_value_caps: u16,
        number_output_data_indices: u16,
        number_feature_button_caps: u16,
        number_feature_value_caps: u16,
        number_feature_data_indices: u16,
    }

    #[repr(C)]
    struct Overlapped {
        internal: usize,
        internal_high: usize,
        offset: u32,
        offset_high: u32,
        h_event: Handle,
    }

    #[link(name = "hid")]
    extern "system" {
        fn HidD_GetHidGuid(hid_guid: *mut Guid);
        fn HidD_GetAttributes(hid_device_object: Handle, attributes: *mut HiddAttributes) -> u8;
        fn HidD_GetPreparsedData(
            hid_device_object: Handle,
            preparsed_data: *mut *mut c_void,
        ) -> u8;
        fn HidD_FreePreparsedData(preparsed_data: *mut c_void) -> u8;
        fn HidP_GetCaps(preparsed_data: *mut c_void, capabilities: *mut HidpCaps) -> i32;
    }

    #[link(name = "setupapi")]
    extern "system" {
        fn SetupDiGetClassDevsW(
            class_guid: *const Guid,
            enumerator: *const u16,
            hwnd_parent: Handle,
            flags: u32,
        ) -> Hdevinfo;
        fn SetupDiEnumDeviceInterfaces(
            device_info_set: Hdevinfo,
            device_info_data: *mut c_void,
            interface_class_guid: *const Guid,
            member_index: u32,
            device_interface_data: *mut SpDeviceInterfaceData,
        ) -> i32;
        fn SetupDiGetDeviceInterfaceDetailW(
            device_info_set: Hdevinfo,
            device_interface_data: *const SpDeviceInterfaceData,
            device_interface_detail_data: *mut u8,
            device_interface_detail_data_size: u32,
            required_size: *mut u32,
            device_info_data: *mut c_void,
        ) -> i32;
        fn SetupDiDestroyDeviceInfoList(device_info_set: Hdevinfo) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            file_name: *const u16,
            desired_access: u32,
            share_mode: u32,
            security_attributes: *mut c_void,
            creation_disposition: u32,
            flags_and_attributes: u32,
            template_file: Handle,
        ) -> Handle;
        fn CloseHandle(handle: Handle) -> i32;
        fn CreateEventW(
            security_attributes: *mut c_void,
            manual_reset: i32,
            initial_state: i32,
            name: *const u16,
        ) -> Handle;
        fn WriteFile(
            handle: Handle,
            buffer: *const u8,
            bytes_to_write: u32,
            bytes_written: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn ReadFile(
            handle: Handle,
            buffer: *mut u8,
            bytes_to_read: u32,
            bytes_read: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn WaitForSingleObject(handle: Handle, milliseconds: u32) -> u32;
        fn GetOverlappedResult(
            handle: Handle,
            overlapped: *const Overlapped,
            bytes_transferred: *mut u32,
            wait: i32,
        ) -> i32;
        fn CancelIo(handle: Handle) -> i32;
        fn GetLastError() -> u32;
    }

    pub struct HidConfigInterface {
        pub path_utf16: Vec<u16>,
        pub pid: u16,
        pub model_id: Option<ControllerModelId>,
        pub usage_page: u16,
        pub input_len: usize,
        pub output_len: usize,
    }

    fn usage_page_rank(usage_page: u16) -> u8 {
        match usage_page {
            0xFF7A | 0xFFA0 => 0,
            0xFF00..=0xFFFF => 1,
            _ => 2,
        }
    }

    pub fn enumerate_interfaces() -> Vec<HidConfigInterface> {
        let mut ranked: Vec<(u8, HidConfigInterface)> = Vec::new();
        unsafe {
            let mut hid_guid: Guid = zeroed();
            HidD_GetHidGuid(&mut hid_guid);
            let dev_info = SetupDiGetClassDevsW(
                &hid_guid,
                null(),
                null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if dev_info == INVALID_HANDLE_VALUE || dev_info.is_null() {
                return Vec::new();
            }

            let mut idx: u32 = 0;
            loop {
                let mut if_data = SpDeviceInterfaceData {
                    cb_size: size_of::<SpDeviceInterfaceData>() as u32,
                    interface_class_guid: zeroed(),
                    flags: 0,
                    reserved: 0,
                };
                if SetupDiEnumDeviceInterfaces(
                    dev_info,
                    null_mut(),
                    &hid_guid,
                    idx,
                    &mut if_data,
                ) == 0
                {
                    break;
                }
                idx += 1;

                let mut req_size: u32 = 0;
                SetupDiGetDeviceInterfaceDetailW(
                    dev_info,
                    &if_data,
                    null_mut(),
                    0,
                    &mut req_size,
                    null_mut(),
                );
                if req_size < 8 || req_size > 4096 {
                    continue;
                }
                let mut buf = vec![0u8; req_size as usize];
                let cb_detail: u32 = if size_of::<usize>() == 8 { 8 } else { 6 };
                buf[0..4].copy_from_slice(&cb_detail.to_le_bytes());

                if SetupDiGetDeviceInterfaceDetailW(
                    dev_info,
                    &if_data,
                    buf.as_mut_ptr(),
                    req_size,
                    null_mut(),
                    null_mut(),
                ) == 0
                {
                    continue;
                }

                let utf16_slice = std::slice::from_raw_parts(
                    buf.as_ptr().add(4) as *const u16,
                    (buf.len() - 4) / 2,
                );
                let end = utf16_slice
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(utf16_slice.len());
                let mut path_utf16 = utf16_slice[..end].to_vec();
                path_utf16.push(0);

                let handle = CreateFileW(
                    path_utf16.as_ptr(),
                    0,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    null_mut(),
                    OPEN_EXISTING,
                    0,
                    null_mut(),
                );
                if handle == INVALID_HANDLE_VALUE || handle.is_null() {
                    continue;
                }
                let mut attrs = HiddAttributes {
                    size: size_of::<HiddAttributes>() as u32,
                    vendor_id: 0,
                    product_id: 0,
                    version_number: 0,
                };
                let mut caps = HidpCaps::default();
                let got_attrs = HidD_GetAttributes(handle, &mut attrs) != 0;
                let mut ppd: *mut c_void = null_mut();
                if HidD_GetPreparsedData(handle, &mut ppd) != 0 && !ppd.is_null() {
                    let _ = HidP_GetCaps(ppd, &mut caps);
                    HidD_FreePreparsedData(ppd);
                }
                CloseHandle(handle);

                if got_attrs
                    && attrs.vendor_id == EIGHTBITDO_VID
                    && ((attrs.product_id==0x6012 && caps.usage_page==1 && caps.input_report_byte_length==34)
                    || (attrs.product_id!=0x6012 && (caps.usage_page>=0xff00 || eightbitdo_pid_uses_gamepad_config_collection(attrs.product_id))
                    && caps.output_report_byte_length>=64))
                {
                    let model_id =
                        eightbitdo_device_from_vid_pid(attrs.vendor_id, attrs.product_id);
                    ranked.push((
                        usage_page_rank(caps.usage_page),
                        HidConfigInterface {
                            path_utf16,
                            pid: attrs.product_id,
                            model_id,
                            usage_page: caps.usage_page,
                            input_len: usize::from(caps.input_report_byte_length).max(64),
                            output_len: usize::from(caps.output_report_byte_length).max(64),
                        },
                    ));
                }
            }
            SetupDiDestroyDeviceInfoList(dev_info);
        }
        ranked.sort_by_key(|(r, _)| *r);
        ranked.into_iter().map(|(_, i)| i).collect()
    }

    pub struct OpenSession {
        pub iface: HidConfigInterface,
        handle: Handle,
    }

    unsafe impl Send for OpenSession {}

    impl Drop for OpenSession {
        fn drop(&mut self) {
            unsafe {
                if !self.handle.is_null() && self.handle != INVALID_HANDLE_VALUE {
                    CloseHandle(self.handle);
                }
            }
        }
    }

    impl OpenSession {
        pub fn open_all() -> Vec<Self> {
            let mut out = Vec::new();
            for iface in enumerate_interfaces() {
                let handle = unsafe {
                    CreateFileW(
                        iface.path_utf16.as_ptr(),
                        if iface.pid==0x6012 {GENERIC_READ} else {GENERIC_READ | GENERIC_WRITE},
                        FILE_SHARE_READ | FILE_SHARE_WRITE,
                        null_mut(),
                        OPEN_EXISTING,
                        FILE_FLAG_OVERLAPPED,
                        null_mut(),
                    )
                };
                if handle != INVALID_HANDLE_VALUE && !handle.is_null() {
                    out.push(Self { iface, handle });
                }
            }
            out
        }

        pub fn write_report(&self, packet: &[u8; 64]) -> Result<(), String> {
            if self.iface.pid==0x6012 {return Err("Read-only DInput interface".into());}
            validate_safe_eightbitdo_packet(packet).map_err(str::to_string)?;
            let mut padded = vec![0u8; self.iface.output_len.max(64)];
            padded[..64].copy_from_slice(packet);
            let ev = unsafe { CreateEventW(null_mut(), 1, 0, null()) };
            if ev.is_null() {
                return Err("CreateEventW failed".into());
            }
            let mut ov = Overlapped {
                internal: 0,
                internal_high: 0,
                offset: 0,
                offset_high: 0,
                h_event: ev,
            };
            let mut written = 0u32;
            let ok = unsafe {
                WriteFile(
                    self.handle,
                    padded.as_ptr(),
                    padded.len() as u32,
                    &mut written,
                    (&mut ov as *mut Overlapped).cast::<c_void>(),
                )
            };
            let res = if ok != 0 {
                Ok(())
            } else if unsafe { GetLastError() } == ERROR_IO_PENDING {
                if unsafe { WaitForSingleObject(ev, 500) } == WAIT_OBJECT_0 {
                    let mut xfer = 0u32;
                    if unsafe { GetOverlappedResult(self.handle, &ov, &mut xfer, 0) } != 0 {
                        Ok(())
                    } else {
                        Err("8BitDo HID write GetOverlappedResult failed".into())
                    }
                } else {
                    unsafe { CancelIo(self.handle) };
                    Err("8BitDo HID write timed out".into())
                }
            } else {
                Err(format!("8BitDo HID WriteFile error {}", unsafe {
                    GetLastError()
                }))
            };
            unsafe { CloseHandle(ev) };
            res
        }

        pub fn read_report_timeout(&self, timeout_ms: u32) -> Option<Vec<u8>> {
            let mut buf = vec![0u8; self.iface.input_len.max(64)];
            let ev = unsafe { CreateEventW(null_mut(), 1, 0, null()) };
            if ev.is_null() {
                return None;
            }
            let mut ov = Overlapped {
                internal: 0,
                internal_high: 0,
                offset: 0,
                offset_high: 0,
                h_event: ev,
            };
            let mut read_len = 0u32;
            let ok = unsafe {
                ReadFile(
                    self.handle,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    &mut read_len,
                    (&mut ov as *mut Overlapped).cast::<c_void>(),
                )
            };
            let res = if ok != 0 {
                buf.truncate((read_len as usize).min(buf.len()));
                Some(buf)
            } else if unsafe { GetLastError() } == ERROR_IO_PENDING {
                if unsafe { WaitForSingleObject(ev, timeout_ms) } == WAIT_OBJECT_0 {
                    let mut xfer = 0u32;
                    if unsafe { GetOverlappedResult(self.handle, &ov, &mut xfer, 0) } != 0
                        && xfer > 0
                    {
                        buf.truncate((xfer as usize).min(buf.len()));
                        Some(buf)
                    } else {
                        None
                    }
                } else {
                    unsafe { CancelIo(self.handle) };
                    None
                }
            } else {
                None
            };
            unsafe { CloseHandle(ev) };
            res
        }
    }
}

#[cfg(target_os = "linux")]
mod platform_hid {
    use super::*;
    use std::fs::{File, OpenOptions};
    use std::io::{Read, Write};
    use std::os::unix::fs::OpenOptionsExt;

    pub struct HidConfigInterface {
        pub path: String,
        pub pid: u16,
        pub model_id: Option<ControllerModelId>,
        pub usage_page: u16,
        pub input_len: usize,
        pub output_len: usize,
    }

    fn report_descriptor_vendor_page(desc: &[u8]) -> Option<u16> {
        for w in desc.windows(3) {
            if w[0] == 0x06 && w[2] == 0xFF {
                let page = u16::from_le_bytes([w[1], w[2]]);
                if page == 0xFF7A || page == 0xFFA0 {
                    return Some(page);
                }
            }
        }
        for w in desc.windows(3) {
            if w[0] == 0x06 && w[2] == 0xFF {
                return Some(u16::from_le_bytes([w[1], w[2]]));
            }
        }
        None
    }

    /// On Linux, `xpad` only keeps XInput endpoints polled while an open handle holds
    /// the sibling `/dev/input/eventN` node. Keeping it open non-blocking prevents `ETIMEDOUT`
    /// when sending 0x81 configuration reports to 8BitDo controllers on USB/dongle.
    fn open_sibling_evdev_guard(pid: u16) -> Option<File> {
        let entries = std::fs::read_dir("/sys/class/input").ok()?;
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("event") {
                continue;
            }
            let dev_dir = entry.path().join("device");
            let vid_hex = std::fs::read_to_string(dev_dir.join("id/vendor")).unwrap_or_default();
            let pid_hex = std::fs::read_to_string(dev_dir.join("id/product")).unwrap_or_default();
            let vid = u16::from_str_radix(vid_hex.trim(), 16).unwrap_or(0);
            let ev_pid = u16::from_str_radix(pid_hex.trim(), 16).unwrap_or(0);
            if vid == EIGHTBITDO_VID && (ev_pid == pid || pid == 0) {
                if let Ok(f) = OpenOptions::new()
                    .read(true)
                    .custom_flags(0o4000)
                    .open(format!("/dev/input/{name}"))
                {
                    return Some(f);
                }
            }
        }
        None
    }

    pub fn enumerate_interfaces() -> Vec<HidConfigInterface> {
        let mut ranked: Vec<(u8, HidConfigInterface)> = Vec::new();
        let Ok(entries) = std::fs::read_dir("/sys/class/hidraw") else {
            return Vec::new();
        };
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            let dev_dir = entry.path().join("device");
            let Ok(uevent) = std::fs::read_to_string(dev_dir.join("uevent")) else {
                continue;
            };
            let mut vid: u16 = 0;
            let mut pid: u16 = 0;
            for line in uevent.lines() {
                if let Some(rest) = line.strip_prefix("HID_ID=") {
                    let parts: Vec<&str> = rest.split(':').collect();
                    if parts.len() == 3 {
                        vid = u16::from_str_radix(parts[1].trim_start_matches('0'), 16)
                            .or_else(|_| u16::from_str_radix(parts[1], 16))
                            .unwrap_or(0);
                        pid = u16::from_str_radix(parts[2].trim_start_matches('0'), 16)
                            .or_else(|_| u16::from_str_radix(parts[2], 16))
                            .unwrap_or(0);
                    }
                }
            }
            if vid != EIGHTBITDO_VID {
                continue;
            }
            let desc = std::fs::read(dev_dir.join("report_descriptor")).unwrap_or_default();
            let has_report_81 = desc.windows(2).any(|w| w == [0x85, 0x81]);
            let usage_page = if pid==0x6012 {0x0001} else if desc.is_empty() {
                0xFF00
            } else if let Some(page) = report_descriptor_vendor_page(&desc) {
                page
            } else if eightbitdo_pid_uses_gamepad_config_collection(pid) && has_report_81 {
                0x0001
            } else {
                continue;
            };
            let rank = if usage_page == 0xFF7A || usage_page == 0xFFA0 {
                0
            } else if usage_page >= 0xFF00 {
                1
            } else {
                2
            };
            ranked.push((
                rank,
                HidConfigInterface {
                    path: format!("/dev/{fname}"),
                    pid,
                    model_id: eightbitdo_device_from_vid_pid(vid, pid),
                    usage_page,
                    input_len: 64,
                    output_len: 64,
                },
            ));
        }
        ranked.sort_by_key(|(r, _)| *r);
        ranked.into_iter().map(|(_, i)| i).collect()
    }

    pub struct OpenSession {
        pub iface: HidConfigInterface,
        file: Mutex<File>,
        _evdev_guard: Option<File>,
    }

    impl OpenSession {
        pub fn open_all() -> Vec<Self> {
            let mut out = Vec::new();
            for iface in enumerate_interfaces() {
                let Ok(file) = OpenOptions::new()
                    .read(true)
                    .write(iface.pid!=0x6012)
                    .custom_flags(0o4000)
                    .open(&iface.path)
                else {
                    continue;
                };
                let _evdev_guard = open_sibling_evdev_guard(iface.pid);
                out.push(Self {
                    iface,
                    file: Mutex::new(file),
                    _evdev_guard,
                });
            }
            out
        }

        pub fn write_report(&self, packet: &[u8; 64]) -> Result<(), String> {
            if self.iface.pid==0x6012 {return Err("Read-only DInput interface".into());}
            validate_safe_eightbitdo_packet(packet).map_err(str::to_string)?;
            let mut f = self
                .file
                .lock()
                .map_err(|_| "8BitDo hidraw lock poisoned".to_string())?;
            f.write_all(packet)
                .map_err(|e| format!("8BitDo Linux hidraw write error: {e}"))?;
            Ok(())
        }

        pub fn read_report_timeout(&self, timeout_ms: u32) -> Option<Vec<u8>> {
            let deadline = Instant::now() + Duration::from_millis(u64::from(timeout_ms));
            let mut buf = vec![0u8; self.iface.input_len.max(64)];
            while Instant::now() < deadline {
                if let Ok(mut f) = self.file.lock() {
                    match f.read(&mut buf) {
                        Ok(n) if n > 0 => {
                            buf.truncate(n);
                            return Some(buf);
                        }
                        Ok(_) => {}
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                        Err(_) => return None,
                    }
                }
                std::thread::sleep(Duration::from_millis(4));
            }
            None
        }
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
mod session_ops {
    use super::*;
    use platform_hid::OpenSession;

    fn drain_stale(sess: &OpenSession) {
        for _ in 0..8 {
            if sess.read_report_timeout(12).is_none() {
                break;
            }
        }
    }

    pub fn query_version(sess: &OpenSession) -> Option<EightBitDoVersionInfo> {
        drain_stale(sess);
        let req = Format::version_query_request();
        sess.write_report(&req).ok()?;
        let deadline = Instant::now() + Duration::from_millis(320);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(55) else {
                continue;
            };
            if let Some(v) = Format::parse_version_reply(&raw) {
                return Some(v);
            }
        }
        None
    }

    pub fn query_dongle_battery(sess: &OpenSession) -> Option<EightBitDoDongleBattery> {
        let req = Format::dongle_battery_request();
        sess.write_report(&req).ok()?;
        let deadline = Instant::now() + Duration::from_millis(280);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(50) else {
                continue;
            };
            if let Some(b) = Format::parse_dongle_battery_reply(&raw) {
                return Some(b);
            }
        }
        None
    }

    pub fn query_device_info(sess: &OpenSession) -> Option<EightBitDoVersionInfo> {
        drain_stale(sess);
        let req = Format::device_info_request();
        sess.write_report(&req).ok()?;
        let deadline = Instant::now() + Duration::from_millis(320);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(55) else {
                continue;
            };
            if let Some(v) = Format::parse_version_reply(&raw) {
                if v.pid.is_some() {
                    return Some(v);
                }
            }
        }
        None
    }

    pub fn query_led_theme(sess: &OpenSession) -> Option<u8> {
        let req = Format::get_led_theme_request();
        sess.write_report(&req).ok()?;
        let deadline = Instant::now() + Duration::from_millis(280);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(50) else {
                continue;
            };
            if let Some(theme) = Format::parse_led_theme_reply(&raw) {
                return Some(theme);
            }
        }
        None
    }

    fn request_offset(req: &[u8; 64], format: Format) -> u32 {
        let i = if format == Format::Ultimate2 { 1 } else { 2 };
        u32::from_le_bytes([req[i + 13], req[i + 14], req[i + 15], req[i + 16]])
    }

    pub fn wait_cmd_ack(sess: &OpenSession, expected_cmd: u16, timeout_ms: u64) -> bool {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(55) else {
                continue;
            };
            if raw.len() >= 6
                && raw[0] == 0x02
                && raw[1] == 0x04
                && u16::from_le_bytes([raw[4], raw[5]]) == expected_cmd
            {
                return true;
            }
        }
        false
    }

    fn wait_write_ack(sess: &OpenSession, expected_offset: u32, check_offset: bool, timeout_ms: u64) -> bool {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(55) else {
                continue;
            };
            if raw.len() >= 18
                && raw[0] == 0x02
                && raw[1] == 0x04
                && u16::from_le_bytes([raw[4], raw[5]]) == CMD_WRITE_PROFILE
            {
                if !check_offset || u32::from_le_bytes([raw[14], raw[15], raw[16], raw[17]]) == expected_offset {
                    return true;
                }
            }
        }
        false
    }

    pub fn query_current_slot(sess: &OpenSession, format: Format) -> Option<u16> {
        let req = format.header_read_request(sess.iface.pid);
        sess.write_report(&req).ok()?;
        let deadline = Instant::now() + Duration::from_millis(350);
        while Instant::now() < deadline {
            let Some(raw) = sess.read_report_timeout(55) else {
                continue;
            };
            if raw.len() >= 38
                && raw[..6] == [2, 4, 4, 0, CMD_READ_PROFILE as u8, 0]
                && u16::from_le_bytes([raw[6], raw[7]]) >= 20
                && u32::from_le_bytes([raw[14], raw[15], raw[16], raw[17]]) == 0
            {
                return Some(u16::from_le_bytes([raw[36], raw[37]]));
            }
        }
        None
    }

    pub fn read_profile_raw_inner(
        sess: &OpenSession,
        format: Format,
        open_bt_session: bool,
    ) -> Result<Profile, String> {
        drain_stale(sess);
        // Ultimate Bluetooth requires CMD_REPORT 0 before answering profile reads.
        if open_bt_session && format == Format::Bluetooth {
            let pause = format.report_toggle_request(false);
            let _ = sess.write_report(&pause);
            let _ = wait_cmd_ack(sess, CMD_REPORT_TOGGLE, 250);
        }
        let mut replies = Vec::new();
        for req in format.read_requests_for_pid(sess.iface.pid) {
            let want_offset = request_offset(&req, format);
            let mut got: Option<Vec<u8>> = None;
            for _attempt in 0..5 {
                sess.write_report(&req)?;
                let deadline = Instant::now() + Duration::from_millis(450);
                while Instant::now() < deadline {
                    let Some(mut raw) = sess.read_report_timeout(60) else {
                        continue;
                    };
                    if raw.len() >= 18
                        && raw[..6] == [2, 4, 4, 0, CMD_READ_PROFILE as u8, 0]
                        && u32::from_le_bytes([raw[14], raw[15], raw[16], raw[17]]) == want_offset
                    {
                        raw.resize(64, 0);
                        got = Some(raw);
                        break;
                    }
                }
                if got.is_some() {
                    break;
                }
            }
            let chunk_reply = got.ok_or_else(|| {
                "8BitDo controller did not answer profile read chunk. Ensure the pad is awake and in USB or 2.4G config mode."
                    .to_string()
            })?;
            replies.push(chunk_reply);
        }
        format
            .decode_replies(&replies)
            .map_err(|e| format!("8BitDo profile decode failed: {e}"))
    }

    pub fn read_profile_raw(sess: &OpenSession, format: Format) -> Result<Profile, String> {
        read_profile_raw_inner(sess, format, true)
    }

    pub fn open_matching_session(
        model_hint: Option<ControllerModelId>,
    ) -> Result<(OpenSession, Format), String> {
        let mut candidates = OpenSession::open_all();
        if candidates.is_empty() {
            return Err(
                "No 8BitDo vendor HID configuration interface found (VID 0x2DC8). Connect over USB or 2.4G receiver and check udev permissions on Linux."
                    .into(),
            );
        }
        candidates.retain(|s| model_hint.map_or(true,|m|s.iface.model_id==Some(m))
            && eightbitdo_native_format_for_pid(s.iface.pid).is_some());
        if candidates.len()!=1 { return Err("Connect exactly one matching 8BitDo configuration interface.".into()); }
        let session=candidates.remove(0);
        if session.iface.pid==0x310b && query_device_info(&session).and_then(|info|info.pid)!=Some(ULTIMATE2_WIRELESS_INTERNAL_PID){
            return Err("Shared USB interface could not be confirmed as Ultimate 2 Wireless.".into());
        }
        let format=eightbitdo_native_format_for_pid(session.iface.pid).ok_or("Unsupported interface")?;
        Ok((session,format))
    }

    pub fn write_and_verify_profile(
        sess: &OpenSession,
        format: Format,
        patch: &EightBitDoProfilePatch,
    ) -> Result<EightBitDoHidApplyReport, String> {
        let baseline = read_profile_raw(sess, format)?;
        let mut edited = baseline.clone();
        edited
            .apply_patch(patch)
            .map_err(|e| format!("Invalid 8BitDo profile patch: {e}"))?;

        let diff = baseline
            .changes(&edited)
            .map_err(|e| format!("Profile diff failed: {e}"))?;
        if diff.is_empty() {
            return Ok(EightBitDoHidApplyReport {
                hardware_written: false,
                readback_verified: true,
                chunks_written: 0,
                bytes_changed: 0,
                format,
                profile: edited.summary(),
                summary: format!(
                    "Onboard {} profile already matches requested settings (0 bytes written).",
                    format_display_label(format)
                ),
            });
        }

        // Ultimate 2.4G firmware keeps its own cur_slot; refresh it right before writing like the official app.
        if format == Format::Radio {
            if let Some(live_slot) = query_current_slot(sess, format) {
                edited.set_active_raw(live_slot);
                edited.recompute_record_crc();
            }
        }

        let bytes_changed: usize = diff.iter().map(|(_, b)| b.len()).sum();
        let chunks_to_write = if format.prefers_whole_write() {
            edited.full_chunks()
        } else {
            diff
        };
        let write_packets = format
            .write_requests_for_pid(sess.iface.pid, &chunks_to_write)
            .map_err(|e| format!("Failed encoding 8BitDo write packets: {e}"))?;
        let commit_pkt = format.commit_request();
        validate_safe_eightbitdo_packet(&commit_pkt).map_err(str::to_string)?;

        if format.needs_report_pause() {
            let pause = format.report_toggle_request(false);
            let _ = sess.write_report(&pause);
            let _ = wait_cmd_ack(sess, CMD_REPORT_TOGGLE, 250);
            std::thread::sleep(Duration::from_millis(20));
        }

        let check_echo_offset = format == Format::Radio;
        let mut write_err: Option<String> = None;
        for pkt in &write_packets {
            let want_offset = request_offset(pkt, format);
            let mut chunk_ok = false;
            for _attempt in 0..5 {
                if let Err(e) = sess.write_report(pkt) {
                    write_err = Some(e);
                    break;
                }
                if wait_write_ack(sess, want_offset, check_echo_offset, 450) {
                    chunk_ok = true;
                    break;
                }
                std::thread::sleep(Duration::from_millis(12));
            }
            if write_err.is_some() {
                break;
            }
            if !chunk_ok {
                write_err = Some(format!(
                    "write chunk at offset {want_offset} was not acknowledged by controller"
                ));
                break;
            }
        }

        if write_err.is_none() {
            // Official app waits 100 ms after last write chunk before CMD_COMMIT, and flash commit takes up to ~3-5 s.
            std::thread::sleep(Duration::from_millis(100));
            if let Err(e) = sess.write_report(&commit_pkt) {
                write_err = Some(e);
            } else if !wait_cmd_ack(sess, CMD_COMMIT_PROFILE, 5000) {
                write_err = Some("controller did not acknowledge flash commit within 5 s".into());
            } else {
                std::thread::sleep(Duration::from_millis(60));
            }
        }

        if let Some(err) = write_err {
            if format.needs_report_pause() {
                let resume = format.report_toggle_request(true);
                let _ = sess.write_report(&resume);
                let _ = wait_cmd_ack(sess, CMD_REPORT_TOGGLE, 200);
            }
            return Err(format!("8BitDo write sequence aborted: {err}"));
        }

        // Mandatory full readback verification BEFORE resuming input reports on Bluetooth
        // (Ultimate BT stops answering config commands once CMD_REPORT 1 is sent).
        let readback_res = read_profile_raw_inner(sess, format, false);

        if format.needs_report_pause() {
            let resume = format.report_toggle_request(true);
            let _ = sess.write_report(&resume);
            let _ = wait_cmd_ack(sess, CMD_REPORT_TOGGLE, 250);
            std::thread::sleep(Duration::from_millis(20));
        }

        let readback = readback_res?;
        let mismatch = edited.matches_readback(&readback);

        let readback_verified = mismatch.is_none();
        let summary = if readback_verified {
            format!(
                "Committed {} chunk(s) ({} byte(s) changed) to {} and passed full {} byte readback verification.",
                write_packets.len(),
                bytes_changed,
                format_display_label(format),
                readback.encode().len()
            )
        } else {
            format!(
                "Wrote {} chunk(s) to {} but readback differed at byte offset {} (hardware may require Config Mode or power cycle).",
                write_packets.len(),
                format_display_label(format),
                mismatch.unwrap_or(0)
            )
        };

        Ok(EightBitDoHidApplyReport {
            hardware_written: true,
            readback_verified,
            chunks_written: write_packets.len(),
            bytes_changed,
            format,
            profile: readback.summary(),
            summary,
        })
    }
}

pub fn probe_eightbitdo_hid() -> EightBitDoHidProbeReport {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let sessions = platform_hid::OpenSession::open_all();
        let count = sessions.len();
        if let Some(sess) = sessions.into_iter().next() {
            if sess.iface.pid==0x6012 || sess.iface.pid==0x6007 {
                let pid=sess.iface.pid;
                let sample=if pid==0x6012 {sess.read_report_timeout(45)} else {
                    let mut req=[0u8;64];
                    req[..7].copy_from_slice(&[0x81,17,4,3,0,0x15,0]);
                    sess.write_report(&req).ok().and_then(|_|sess.read_report_timeout(180))
                };
                if let Some((battery,summary))=sample.as_deref().and_then(|raw|decode_live(pid,raw)){
                    store_telemetry(Some(pid),battery,None);
                    return EightBitDoHidProbeReport {connected:true,model_id:sess.iface.model_id,pid:Some(pid),
                        format:eightbitdo_native_format_for_pid(pid),interface_count:count,native_supported:pid==0x6007,
                        firmware:None,battery_pct:battery,led_theme:None,summary};
                }
            }
            let ver = session_ops::query_version(&sess);
            let bat = session_ops::query_dongle_battery(&sess);
            let model_id = sess.iface.model_id;
            let format = eightbitdo_native_format_for_pid(sess.iface.pid);
            let led_theme = if format == Some(Format::Ultimate2) {
                session_ops::query_led_theme(&sess)
            } else {
                None
            };
            let firmware = bat
                .as_ref()
                .and_then(|b| b.controller_firmware.clone())
                .or_else(|| ver.as_ref().map(|v| v.firmware.clone()));
            let battery_pct = bat.as_ref().map(|b| b.battery_pct);
            store_telemetry(Some(sess.iface.pid), battery_pct, firmware.clone());
            let native_supported = format.is_some();
            let summary = format!(
                "8BitDo HID ready (PID 0x{:04X}, usage 0x{:04X}{}{}){}",
                sess.iface.pid,
                sess.iface.usage_page,
                firmware
                    .as_deref()
                    .map(|f| format!(", FW {f}"))
                    .unwrap_or_default(),
                battery_pct
                    .map(|p| format!(", Battery {p}%"))
                    .unwrap_or_default(),
                if let Some(fmt) = format {
                    format!(" · {}", format_display_label(fmt))
                } else {
                    " · PC Mode only".into()
                }
            );
            return EightBitDoHidProbeReport {
                connected: true,
                model_id,
                pid: Some(sess.iface.pid),
                format,
                interface_count: count,
                native_supported,
                firmware,
                battery_pct,
                led_theme,
                summary,
            };
        }
        EightBitDoHidProbeReport {
            connected: false,
            model_id: None,
            pid: None,
            format: None,
            interface_count: 0,
            native_supported: false,
            firmware: None,
            battery_pct: None,
            led_theme: None,
            summary: "No live 8BitDo vendor HID interface detected (connect via USB or 2.4G dongle).".into(),
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        EightBitDoHidProbeReport {
            connected: false,
            model_id: None,
            pid: None,
            format: None,
            interface_count: 0,
            native_supported: false,
            firmware: None,
            battery_pct: None,
            led_theme: None,
            summary: "8BitDo native HID requires Windows or Linux.".into(),
        }
    }
}

pub fn poll_eightbitdo_battery_fast() -> Option<(u8, Option<String>)> {
    if let Some((Some(pct), fw)) = cached_eightbitdo_telemetry() {
        return Some((pct, fw));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        for sess in platform_hid::OpenSession::open_all() {
            if let Some(bat) = session_ops::query_dongle_battery(&sess) {
                store_telemetry(
                    Some(sess.iface.pid),
                    Some(bat.battery_pct),
                    bat.controller_firmware.clone(),
                );
                return Some((bat.battery_pct, bat.controller_firmware));
            }
        }
    }
    None
}

pub fn read_eightbitdo_profile_hid(
    model_hint: Option<ControllerModelId>,
) -> Result<EightBitDoHidProfileReadout, String> {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let (sess, format) = session_ops::open_matching_session(model_hint)?;
        let ver = session_ops::query_version(&sess);
        let bat = session_ops::query_dongle_battery(&sess);
        let led_theme = if format == Format::Ultimate2 {
            session_ops::query_led_theme(&sess)
        } else {
            None
        };
        let profile = session_ops::read_profile_raw(&sess, format)?;
        let firmware = bat
            .as_ref()
            .and_then(|b| b.controller_firmware.clone())
            .or_else(|| ver.as_ref().map(|v| v.firmware.clone()));
        let battery_pct = bat.as_ref().map(|b| b.battery_pct);
        store_telemetry(Some(sess.iface.pid), battery_pct, firmware.clone());
        Ok(EightBitDoHidProfileReadout {
            model_id: sess.iface.model_id.or(model_hint),
            pid: sess.iface.pid,
            format,
            firmware,
            battery_pct,
            led_theme,
            profile: profile.summary(),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = model_hint;
        Err("8BitDo native HID profile read requires Windows or Linux.".into())
    }
}

pub fn write_eightbitdo_profile_hid(
    model_hint: Option<ControllerModelId>,
    patch: EightBitDoProfilePatch,
) -> Result<EightBitDoHidApplyReport, String> {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let (sess, format) = session_ops::open_matching_session(model_hint)?;
        session_ops::write_and_verify_profile(&sess, format, &patch)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (model_hint, patch);
        Err("8BitDo native HID profile write requires Windows or Linux.".into())
    }
}

pub fn set_eightbitdo_led_theme_hid(theme: u8) -> Result<String, String> {
    let pkt = Format::set_led_theme_request(theme).map_err(str::to_string)?;
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let (sess, format) =
            session_ops::open_matching_session(Some(ControllerModelId::EightbitdoUltimate2Wireless))?;
        if format != Format::Ultimate2 {
            return Err("LED themes are only supported on 8BitDo Ultimate 2 Wireless.".into());
        }
        sess.write_report(&pkt)?;
        if !session_ops::wait_cmd_ack(&sess, CMD_SET_LED_THEME, 500) {
            return Err("Ultimate 2 controller did not confirm the LED theme change.".into());
        }
        let label = match theme {
            2 => "Dynamic Fire Ring",
            3 => "Hotwheel",
            4 => "Custom Fire Ring Palette",
            5 => "Off",
            _ => "Custom",
        };
        Ok(format!(
            "Applied Ultimate 2 LED theme: {label} (mode {theme}, cmd 0x{:02X}).",
            CMD_SET_LED_THEME
        ))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = pkt;
        Err("8BitDo LED theme control requires Windows or Linux.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_identical_receivers_are_not_one_controller() {
        let mut ids = vec![
            r"USB\VID_2DC8&PID_310A\ONE".into(),
            r"USB\VID_2DC8&PID_310A&MI_00\ONE".into(),
            r"HID\VID_2DC8&PID_310A\ONE".into(),
        ];
        let classify = crate::usb_pnp::classify_pnp_instances;
        assert_eq!(classify(&ids).len(), 1);
        ids.push(r"USB\VID_2DC8&PID_310A\TWO".into());
        let links = classify(&ids);
        assert_eq!(links.len(), 2);
        assert_eq!(
            single_xinput_candidate(links.iter().map(|p| p.instance_id.as_str()), 1),
            None
        );
    }

    #[test]
    fn battery_needs_one_matching_reading() {
        use crate::usb_pnp::{match_os_battery_for_model, OsBluetoothBatteryReading};
        let reading = OsBluetoothBatteryReading {
            instance_id: "".into(),
            friendly_name: "8BitDo Pro 2".into(),
            battery_pct: 68,
            charging: true,
        };
        let model = ControllerModelId::EightbitdoPro2;
        assert_eq!(
            match_os_battery_for_model(&[reading.clone()], model),
            Some((68, true))
        );
        assert_eq!(
            match_os_battery_for_model(&[reading.clone()], ControllerModelId::EightbitdoUltimate2c),
            None
        );
        assert_eq!(
            match_os_battery_for_model(&[reading.clone(), reading], model),
            None
        );
    }

    #[test]
    fn require_unambiguous_live_input() {
        for pid in ["3106", "3109", "3013", "6013", "6007", "6006", "3012"] {
            let p = format!("USB\\VID_2DC8&PID_{pid}\\1");
            assert_eq!(single_xinput_candidate([p.as_str()].into_iter(), 1), None);
        }
        let a = "USB\\VID_2DC8&PID_310A\\1";
        assert!(single_xinput_candidate([a].into_iter(), 0).is_none());
        assert!(single_xinput_candidate([a, a].into_iter(), 1).is_none());
        assert!(single_xinput_candidate([a, a].into_iter(), 2).is_none());
        assert_eq!(
            single_xinput_candidate([a].into_iter(), 1),
            Some(ControllerModelId::EightbitdoUltimate2c)
        );
        let p = crate::usb_pnp::classify_pnp_instances(&["USB\\VID_2DC8&PID_3109\\1".into()]);
        assert!(p.is_empty());
    }

    #[test]
    fn format_mapping_and_led_theme_validation_are_strict() {
        assert_eq!(eightbitdo_native_format_for_pid(0x310b), Some(Format::Ultimate2));
        assert_eq!(eightbitdo_native_format_for_pid(0x6013), Some(Format::Ultimate2));
        assert_eq!(eightbitdo_native_format_for_pid(0x6007), Some(Format::Bluetooth));
        assert_eq!(eightbitdo_native_format_for_pid(0x3012), Some(Format::Radio));
        assert_eq!(eightbitdo_native_format_for_pid(0x3013), Some(Format::Radio));
        assert_eq!(eightbitdo_native_format_for_pid(0x6003), Some(Format::Bluetooth));
        assert_eq!(eightbitdo_native_format_for_pid(0x3010), Some(Format::Bluetooth));
        assert_eq!(eightbitdo_native_format_for_pid(0x310a), None);
        assert_eq!(eightbitdo_native_format_for_pid(0x200f), None);
        assert!(set_eightbitdo_led_theme_hid(1).is_err());
        assert!(set_eightbitdo_led_theme_hid(9).is_err());
    }
}


fn decode_live(pid:u16,d:&[u8])->Option<(Option<u8>,String)> {
    match pid {
        0x6012 if d.len()==34 && d[0]==1=>{
            let keys=[("P1",d[8]&4),("P2",d[8]&32),("L4",d[10]&1),("R4",d[10]&2)];
            let held=keys.iter().filter_map(|(k,b)|(*b!=0).then_some(*k)).collect::<Vec<_>>().join(" ");
            let pct=d[14]&127;
            Some(((pct<=100).then_some(pct),format!("DInput · LS {},{} · RS {},{} · LT {} RT {} · {}",d[2],d[3],d[4],d[5],d[7],d[6],held)))
        }
        0x6007 if d.len()>=28 && d[..6]==[2,4,4,0,3,0] && (10..=d.len()-18).contains(&(u16::from_le_bytes([d[6],d[7]]) as usize))=>{
            let bits=u32::from_le_bytes(d[18..22].try_into().ok()?);
            Some((None,format!("Ultimate BT · LS {},{} · RS {},{} · LT {} RT {} · Buttons {bits:08X}",d[22],d[23],d[24],d[25],d[27],d[26])))
        }
        _=>None
    }
}

#[cfg(any(windows,target_os="linux"))]
pub fn v1_control(model:ControllerModelId,action:&str,motors:[u8;2])->Result<String,String>{
    use ControllerModelId::*;
    static CONTROL:Mutex<Option<(u16,Instant)>>=Mutex::new(None);
    let mut calibration=CONTROL.try_lock().map_err(|_|"Another device action is in progress")?;
    if !matches!(model,EightbitdoUltimateBt|EightbitdoUltimate24g|EightbitdoPro2){return Err("V1 device required".into());}
    if action=="connect" {
        if model==EightbitdoPro2{return Err("Use DInput mode for Pro 2".into());}
        if session_ops::open_matching_session(Some(model)).is_err(){
            #[cfg(windows)]
            crate::xinput::enter_ultimate_config(model==EightbitdoUltimate24g)?;
            #[cfg(not(windows))]
            return Err("Switch to D mode before connecting.".into());
            #[cfg(windows)]
            for _ in 0..12 {
                std::thread::sleep(Duration::from_millis(200));
                if session_ops::open_matching_session(Some(model)).is_ok(){break;}
            }
        }
        session_ops::open_matching_session(Some(model))?;
        return Ok("Configuration interface ready".into());
    }
    let (sess,_)=session_ops::open_matching_session(Some(model))?;
    let pid=sess.iface.pid;
    let mut packet=[0u8;64];
    match action{
        "rumble"=>{packet[..9].copy_from_slice(&[0x81,17,4,8,0,0xe8,3,motors[0],motors[1]]);
            sess.write_report(&packet)?;return Ok("Sent one-second rumble test".into());}
        "exit" if matches!(pid,0x6007|0x3012|0x3013)=>{
            packet[..5].copy_from_slice(&[0x81,5,0,0x51,2]);sess.write_report(&packet)?;*calibration=None;return Ok("Requested game mode".into());
        }
        "center"=>{*calibration=None;packet[..4].copy_from_slice(&[0x81,2,0,0x36]);}
        "save" if calibration.as_ref().is_some_and(|(id,start)|*id==pid&&start.elapsed()<Duration::from_secs(120))=>{
            packet[..5].copy_from_slice(&[0x81,3,0,0x38,1]);
        }
        _=>return Err("Start calibration with both sticks centred first.".into())
    }
    sess.write_report(&packet)?;
    let start=Instant::now();
    while start.elapsed()<Duration::from_secs(4){
        if let Some(d)=sess.read_report_timeout(100){
            if action=="center" && d.starts_with(&[2,0x37,1]){
                *calibration=Some((pid,Instant::now()));return Ok("Centre accepted. Rotate both sticks fully, then save within two minutes.".into());
            }
            if action=="save" && d.starts_with(&[2,0x39]){*calibration=None;return Ok("Calibration acknowledged".into());}
        }
    }
    Err("No calibration acknowledgement".into())
}
