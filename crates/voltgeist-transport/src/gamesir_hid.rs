//! Real Windows Win32 HID transport for GameSir `VID 0x3537` Usage Page `0xFFF0` (`0x0F` / `0x10` / `0x12`).
//!
//! Opens the vendor `0xFFF0` configuration collection non-exclusively (`FILE_SHARE_READ | FILE_SHARE_WRITE` +
//! `FILE_FLAG_OVERLAPPED`, zero Zadig/WinUSB driver replacement required) and performs verified read-modify-diff-write
//! transactions against Banks `1..=5` (680-byte Game Profiles) and Bank `0x20` (635-byte Lighting & Power Profile).

use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use voltgeist_protocol::{
    compile_gamesir_register_writes, decode_gamesir_home_ring_quad, decode_gamesir_light_profile,
    decode_gamesir_profile_for_model, encode_gamesir_game_profile, encode_gamesir_home_ring_quad,
    encode_gamesir_light_profile, gamesir_bank, gamesir_calibration_packet, gamesir_cmd,
    gamesir_decode_battery_and_charging, gamesir_device_from_vid_pid_and_name, gamesir_diff_range,
    gamesir_heartbeat_packet, gamesir_keycode_from_label, gamesir_light_preset,
    gamesir_light_status_packet, gamesir_model_has_battery, gamesir_model_profile_size,
    gamesir_pid_supports_fff0_config, gamesir_read_current_profile_packet, gamesir_read_fw_packet,
    gamesir_read_profile_packets, gamesir_report_rate_code, gamesir_report_rate_hz,
    gamesir_switch_profile_packet, gamesir_vibrate_packet, gamesir_write_profile_packets,
    parse_gamesir_fw_version, parse_gamesir_g7pro_battery_report, parse_gamesir_state_report,
    ControllerModelId, GameSirFullApplyPayload, GameSirFwVersion, GameSirGameProfile,
    GameSirHomeRingConfig, GameSirLightProfile, GameSirLiveState, GameSirMacroStep,
    GameSirPaddleMacroWrite, StudioApplyPayload, GAMESIR_CONFIG_USAGE_PAGE,
    GAMESIR_GAME_PROFILE_SIZE, GAMESIR_LIGHT_PROFILE_SIZE, GAMESIR_STATE_REPORT_ID, GAMESIR_VID,
};

// A zero byte is a valid 12-bit setting. Never accept an unfilled buffer as a reply.
fn copy_profile_chunk(request: &[u8], response: &[u8], out: &mut [u8]) -> bool {
    if request.len() < 6 || response.len() < 6 || request[2..6] != response[2..6] {
        return false;
    }
    let offset = u16::from_be_bytes([request[3], request[4]]) as usize;
    let len = request[5] as usize;
    if len == 0 || response.len() < 6 + len || offset + len > out.len() {
        return false;
    }
    out[offset..offset + len].copy_from_slice(&response[6..6 + len]);
    true
}

#[test]
fn profile_readback_requires_complete_matching_chunk() {
    let mut out = [0xff; 0x34];
    for req in gamesir_read_profile_packets(2, out.len()) {
        let mut ack = req;
        ack[1] = gamesir_cmd::READ_PROFILE_ACK;
        let end = 6 + req[5] as usize;
        assert!(!copy_profile_chunk(&req, &ack[..end - 1], &mut out));
        for index in 2..=5 {
            let mut stale = ack;
            stale[index] ^= 1;
            assert!(!copy_profile_chunk(&req, &stale, &mut out));
        }
        assert_eq!(out[0x30], 0xff);
        assert!(copy_profile_chunk(&req, &ack, &mut out));
    }
    assert_eq!(out[0x30], 0);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameSirHidProbeReport {
    pub connected: bool,
    pub model_id: Option<ControllerModelId>,
    pub device_name: Option<String>,
    pub pid: Option<u16>,
    pub interface_count: usize,
    pub active_profile: Option<u8>,
    pub firmware: Option<GameSirFwVersion>,
    pub live_state: Option<GameSirLiveState>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameSirHidApplyReport {
    pub hardware_written: bool,
    pub bytes_written: usize,
    pub summary: String,
}

#[derive(Debug, Clone)]
struct CachedGameSirTelemetry {
    captured_at: Instant,
    pid: Option<u16>,
    battery_pct: Option<u8>,
    charging: bool,
    firmware: Option<String>,
}

const GAMESIR_TELEMETRY_TTL: Duration = Duration::from_secs(180);

static LAST_GAMESIR_TELEMETRY: OnceLock<Mutex<Option<CachedGameSirTelemetry>>> = OnceLock::new();

#[derive(Debug, Clone)]
struct CachedOfficialAppCheck {
    checked_at: Instant,
    app: Option<&'static str>,
}

static OFFICIAL_GAMESIR_APP_CACHE: OnceLock<Mutex<Option<CachedOfficialAppCheck>>> = OnceLock::new();

/// Pure process-name classifier for official GameSir desktop tools so Voltgeist
/// immediately yields the shared `0xFFF0` vendor HID endpoint while the official app is open.
pub fn match_official_gamesir_process_name(exe_name: &str) -> Option<&'static str> {
    let lower = exe_name.trim().to_ascii_lowercase();
    let stem = lower.strip_suffix(".exe").unwrap_or(&lower);
    if stem.is_empty() || stem.contains("voltgeist") || stem.contains("x20ctl") {
        return None;
    }
    let compact: String = stem
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    if compact == "gamesirnexus" || (compact.contains("gamesir") && compact.contains("nexus")) {
        return Some("GameSir Nexus");
    }
    if compact == "gamesirconnect" || (compact.contains("gamesir") && compact.contains("connect")) {
        return Some("GameSir Connect");
    }
    if compact == "gamesirt4k" || compact == "gamesirg7" || compact == "gamesirapp" || compact == "gamesir" {
        return Some("GameSir App");
    }
    None
}

#[cfg(target_os = "windows")]
fn scan_official_gamesir_process() -> Option<&'static str> {
    use std::ffi::c_void;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[allow(clashing_extern_declarations)]
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap.is_null() || snap == (-1isize) as *mut c_void {
            return None;
        }
        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0u16; 260],
        };
        let mut found: Option<&'static str> = None;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                let end = entry
                    .sz_exe_file
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.sz_exe_file.len());
                let name = String::from_utf16_lossy(&entry.sz_exe_file[..end]);
                if let Some(app) = match_official_gamesir_process_name(&name) {
                    found = Some(app);
                    break;
                }
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        found
    }
}

#[cfg(target_os = "linux")]
fn scan_official_gamesir_process() -> Option<&'static str> {
    let entries = std::fs::read_dir("/proc").ok()?;
    for entry in entries.flatten() {
        let fname = entry.file_name();
        let pid_str = fname.to_string_lossy();
        if !pid_str.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        if let Ok(comm) = std::fs::read_to_string(entry.path().join("comm")) {
            if let Some(app) = match_official_gamesir_process_name(&comm) {
                return Some(app);
            }
        }
    }
    None
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn scan_official_gamesir_process() -> Option<&'static str> {
    None
}

/// Returns the running official GameSir app name (cached for 3s) if GameSir Nexus / Connect is open.
pub fn detect_official_gamesir_app() -> Option<&'static str> {
    let lock = OFFICIAL_GAMESIR_APP_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = lock.lock() {
        if let Some(ref cached) = *guard {
            if cached.checked_at.elapsed() < Duration::from_secs(3) {
                return cached.app;
            }
        }
    }
    let detected = scan_official_gamesir_process();
    if let Ok(mut guard) = lock.lock() {
        *guard = Some(CachedOfficialAppCheck {
            checked_at: Instant::now(),
            app: detected,
        });
    }
    detected
}

fn coexistence_pause_message(app_name: &str) -> String {
    format!(
        "Paused vendor HID while {app_name} is open so both apps do not collide. Close {app_name} to sync from Voltgeist."
    )
}

/// Passive zero-I/O check for a GameSir `VID 0x3537` vendor HID interface.
/// Never opens read/write handles or sends `0xF2` heartbeats, so it adds zero latency during gameplay.
pub fn enumerate_gamesir_passive() -> Option<(Option<ControllerModelId>, String, u16, usize)> {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let interfaces = win_hid::enumerate_gamesir_fff0_interfaces();
        let first = interfaces.first()?;
        Some((first.model_id, first.name.clone(), first.pid, interfaces.len()))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        None
    }
}

#[test]
fn official_gamesir_process_matcher_detects_nexus_and_connect_without_false_positives() {
    assert_eq!(match_official_gamesir_process_name("GameSirNexus.exe"), Some("GameSir Nexus"));
    assert_eq!(match_official_gamesir_process_name("GameSir.Nexus.exe"), Some("GameSir Nexus"));
    assert_eq!(match_official_gamesir_process_name("GameSir Connect.exe"), Some("GameSir Connect"));
    assert_eq!(match_official_gamesir_process_name("gamesir-connect"), Some("GameSir Connect"));
    assert_eq!(match_official_gamesir_process_name("GameSirT4K.exe"), Some("GameSir App"));
    assert_eq!(match_official_gamesir_process_name("voltgeist.exe"), None);
    assert_eq!(match_official_gamesir_process_name("Valorant-Win64-Shipping.exe"), None);
    assert_eq!(match_official_gamesir_process_name("explorer.exe"), None);
}

fn gamesir_telemetry_cache() -> &'static Mutex<Option<CachedGameSirTelemetry>> {
    LAST_GAMESIR_TELEMETRY.get_or_init(|| Mutex::new(None))
}

fn store_gamesir_telemetry(
    pid: Option<u16>,
    battery_pct: Option<u8>,
    charging: bool,
    firmware: Option<String>,
) {
    if battery_pct.is_none() && !charging && firmware.is_none() {
        return;
    }
    if let Ok(mut guard) = gamesir_telemetry_cache().lock() {
        let same_pad = guard
            .as_ref()
            .map(|g| g.pid.is_none() || pid.is_none() || g.pid == pid)
            .unwrap_or(false);
        let prev_fw = if same_pad {
            guard.as_ref().and_then(|g| g.firmware.clone())
        } else {
            None
        };
        let prev_bat = if same_pad {
            guard.as_ref().and_then(|g| g.battery_pct)
        } else {
            None
        };
        *guard = Some(CachedGameSirTelemetry {
            captured_at: Instant::now(),
            pid: pid.or_else(|| guard.as_ref().and_then(|g| g.pid)),
            battery_pct: battery_pct.or(prev_bat),
            charging,
            firmware: firmware.filter(|f| !f.is_empty()).or(prev_fw),
        });
    }
}

pub fn cached_gamesir_telemetry() -> Option<(Option<u8>, bool, Option<String>)> {
    let guard = gamesir_telemetry_cache().lock().ok()?;
    let entry = guard.as_ref()?;
    if entry.captured_at.elapsed() <= GAMESIR_TELEMETRY_TTL {
        Some((entry.battery_pct, entry.charging, entry.firmware.clone()))
    } else {
        None
    }
}

pub fn clear_cached_gamesir_telemetry() {
    if let Ok(mut guard) = gamesir_telemetry_cache().lock() {
        *guard = None;
    }
}

fn gamesir_live_battery_pct(
    model: Option<ControllerModelId>,
    st: &GameSirLiveState,
) -> (Option<u8>, bool) {
    gamesir_decode_battery_and_charging(model, st.charge_state, st.battery_level)
}

/// Fast non-intrusive GameSir vendor HID battery + firmware reader (~80-360ms).
/// Probes every GameSir `VID 0x3537` vendor HID interface (wired Cyclone 2 / G7 Pro 8K expose two
/// `0xFFF0` collections where one streams empty zeros and the other streams live populated `0x12`
/// battery/charge telemetry after a `0xF2` heartbeat; G7 Pro also reports on `0x10/A2/E0`).
pub fn poll_gamesir_telemetry_fast() -> Option<(Option<u8>, bool, Option<String>)> {
    if detect_official_gamesir_app().is_some() {
        return cached_gamesir_telemetry();
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let sessions = win_hid::OpenGameSirSession::open_all_candidates();
        if sessions.is_empty() {
            return None;
        }
        let existing_fw = cached_gamesir_telemetry().and_then(|(_, _, fw)| fw);
        let mut found_bat: Option<u8> = None;
        let mut found_chg = false;
        let mut found_fw: Option<String> = existing_fw;
        let mut found_pid: Option<u16> = None;

        for sess in &sessions {
            let model = sess.iface.model_id;
            let pid = Some(sess.iface.pid);
            let expects_battery = model.map(gamesir_model_has_battery).unwrap_or(true);

            // Send fresh heartbeat BEFORE reading so the controller begins streaming populated 0x12 frames.
            if expects_battery && found_bat.is_none() {
                if let Some((bat, chg)) = sess.read_battery_telemetry(340) {
                    found_bat = bat;
                    found_chg = chg;
                    found_pid = pid;
                }
            }

            if found_fw.is_none() {
                if let Some(raw) = sess.transact(
                    &gamesir_read_fw_packet(),
                    gamesir_cmd::READ_FW_VERSION_ACK,
                    160,
                ) {
                    let parsed = parse_gamesir_fw_version(&raw).controller;
                    if !parsed.is_empty() {
                        found_fw = Some(parsed);
                        found_pid = found_pid.or(pid);
                    }
                }
            }

            // Re-check cache in case transact() intercepted a live 0x12 / G7 Pro telemetry packet!
            if expects_battery && found_bat.is_none() {
                if let Some((cb, cc, _)) = cached_gamesir_telemetry() {
                    if cb.is_some() || cc {
                        found_bat = cb;
                        found_chg = cc;
                        found_pid = found_pid.or(pid);
                    }
                }
            }

            if (!expects_battery || found_bat.is_some()) && found_fw.is_some() {
                break;
            }
        }

        store_gamesir_telemetry(found_pid, found_bat, found_chg, found_fw);
        cached_gamesir_telemetry()
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        None
    }
}

#[cfg(target_os = "windows")]
mod win_hid {
    use super::*;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::ptr::{null, null_mut};
    use std::time::{Duration, Instant};

    type Handle = *mut c_void;
    const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;
    const DIGCF_PRESENT: u32 = 0x0000_0002;
    const DIGCF_DEVICEINTERFACE: u32 = 0x0000_0010;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const OPEN_EXISTING: u32 = 3;
    const FILE_FLAG_OVERLAPPED: u32 = 0x4000_0000;
    const WAIT_OBJECT_0: u32 = 0;
    const ERROR_IO_PENDING: u32 = 997;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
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
        fn HidD_GetAttributes(hid_device_object: Handle, attributes: *mut HiddAttributes) -> i32;
        fn HidD_GetProductString(
            hid_device_object: Handle,
            buffer: *mut c_void,
            buffer_length: u32,
        ) -> i32;
        fn HidD_GetPreparsedData(hid_device_object: Handle, preparsed_data: *mut *mut c_void) -> i32;
        fn HidD_FreePreparsedData(preparsed_data: *mut c_void) -> i32;
        fn HidP_GetCaps(preparsed_data: *mut c_void, capabilities: *mut HidpCaps) -> i32;
    }

    #[allow(clashing_extern_declarations)]
    #[link(name = "setupapi")]
    extern "system" {
        fn SetupDiGetClassDevsW(
            class_guid: *const Guid,
            enumerator: *const u16,
            hwnd_parent: isize,
            flags: u32,
        ) -> isize;
        fn SetupDiEnumDeviceInterfaces(
            dev_info_set: isize,
            dev_info_data: *const c_void,
            interface_class_guid: *const Guid,
            member_index: u32,
            device_interface_data: *mut SpDeviceInterfaceData,
        ) -> i32;
        fn SetupDiGetDeviceInterfaceDetailW(
            dev_info_set: isize,
            device_interface_data: *const SpDeviceInterfaceData,
            detail_data: *mut u8,
            detail_size: u32,
            required_size: *mut u32,
            dev_info_data: *mut c_void,
        ) -> i32;
        fn SetupDiDestroyDeviceInfoList(dev_info_set: isize) -> i32;
    }

    #[allow(clashing_extern_declarations)]
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            name: *const u16,
            access: u32,
            share: u32,
            security: *mut c_void,
            creation: u32,
            flags: u32,
            template: *mut c_void,
        ) -> *mut c_void;
        fn CloseHandle(h_object: Handle) -> i32;
        fn CreateEventW(
            attrs: *mut c_void,
            manual_reset: i32,
            initial_state: i32,
            name: *const u16,
        ) -> Handle;
        fn ReadFile(
            h_file: Handle,
            buf: *mut u8,
            len: u32,
            read: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn WriteFile(
            h_file: Handle,
            buf: *const u8,
            len: u32,
            written: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn GetOverlappedResult(
            h_file: Handle,
            overlapped: *const Overlapped,
            transferred: *mut u32,
            wait: i32,
        ) -> i32;
        fn CancelIo(h_file: Handle) -> i32;
        fn WaitForSingleObject(handle: Handle, ms: u32) -> u32;
        fn GetLastError() -> u32;
    }

    pub struct HidConfigInterface {
        pub usage:u16,
        pub path_utf16: Vec<u16>,
        pub pid: u16,
        pub model_id: Option<ControllerModelId>,
        pub name: String,
        pub input_len: usize,
        pub output_len: usize,
    }

    pub fn enumerate_gamesir_fff0_interfaces() -> Vec<HidConfigInterface> {
        let mut out = Vec::new();
        let mut guid = Guid::default();
        unsafe {
            HidD_GetHidGuid(&mut guid);
            let dev_info = SetupDiGetClassDevsW(
                &guid,
                null(),
                0,
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if dev_info == 0 || dev_info == -1 {
                return out;
            }
            let mut idx = 0u32;
            loop {
                let mut if_data = SpDeviceInterfaceData {
                    cb_size: size_of::<SpDeviceInterfaceData>() as u32,
                    interface_class_guid: guid,
                    flags: 0,
                    reserved: 0,
                };
                if SetupDiEnumDeviceInterfaces(dev_info, null(), &guid, idx, &mut if_data) == 0 {
                    break;
                }
                idx += 1;

                let mut req_size = 0u32;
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
                let end = utf16_slice.iter().position(|&c| c == 0).unwrap_or(utf16_slice.len());
                let path_str = String::from_utf16_lossy(&utf16_slice[..end]);
                if !path_str.to_ascii_lowercase().contains("vid_3537") {
                    continue;
                }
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
                let mut prod_buf = [0u16; 128];
                let product_str = if HidD_GetProductString(
                    handle,
                    prod_buf.as_mut_ptr().cast::<c_void>(),
                    (prod_buf.len() * 2) as u32,
                ) != 0
                {
                    let end = prod_buf.iter().position(|&c| c == 0).unwrap_or(prod_buf.len());
                    let s = String::from_utf16_lossy(&prod_buf[..end]).trim().to_string();
                    (!s.is_empty()).then_some(s)
                } else {
                    None
                };
                let mut ppd: *mut c_void = null_mut();
                if HidD_GetPreparsedData(handle, &mut ppd) != 0 && !ppd.is_null() {
                    let _ = HidP_GetCaps(ppd, &mut caps);
                    HidD_FreePreparsedData(ppd);
                }
                CloseHandle(handle);

                if got_attrs
                    && attrs.vendor_id == GAMESIR_VID
                    && caps.usage_page >= 0xFF00
                {
                    let desc = gamesir_device_from_vid_pid_and_name(
                        attrs.vendor_id,
                        attrs.product_id,
                        product_str.as_deref(),
                    );
                    let is_primary_fff0 = caps.usage_page == GAMESIR_CONFIG_USAGE_PAGE;
                    let entry = HidConfigInterface {
                        usage:caps.usage_page,
                        path_utf16,
                        pid: attrs.product_id,
                        model_id: desc.as_ref().map(|d| d.model_id),
                        name: desc
                            .map(|d| d.name)
                            .unwrap_or_else(|| format!("GameSir VID 0x3537 (PID 0x{:04X})", attrs.product_id)),
                        input_len: usize::from(caps.input_report_byte_length).max(64),
                        output_len: usize::from(caps.output_report_byte_length).max(64),
                    };
                    if is_primary_fff0 {
                        out.insert(0, entry);
                    } else {
                        out.push(entry);
                    }
                }
            }
            SetupDiDestroyDeviceInfoList(dev_info);
        }
        out
    }

    pub struct OpenGameSirSession {
        pub iface: HidConfigInterface,
        handle: Handle,
    }

    // Win32 file HANDLEs are kernel objects safe to transfer between threads when serialized by a Mutex.
    unsafe impl Send for OpenGameSirSession {}

    impl Drop for OpenGameSirSession {
        fn drop(&mut self) {
            unsafe {
                if !self.handle.is_null() && self.handle != INVALID_HANDLE_VALUE {
                    CloseHandle(self.handle);
                }
            }
        }
    }

    impl OpenGameSirSession {
        pub fn open_all_candidates() -> Vec<Self> {
            Self::open_matching(|iface|iface.usage==GAMESIR_CONFIG_USAGE_PAGE && !matches!(iface.pid,0x1012|0x100f|0x1098|0x103e))
        }
        pub fn open_matching(accept: impl Fn(&HidConfigInterface)->bool) -> Vec<Self> {
            let mut out = Vec::new();
            for iface in enumerate_gamesir_fff0_interfaces().into_iter().filter(accept) {
                let handle = unsafe {
                    CreateFileW(
                        iface.path_utf16.as_ptr(),
                        GENERIC_READ | GENERIC_WRITE,
                        FILE_SHARE_READ | FILE_SHARE_WRITE,
                        null_mut(),
                        OPEN_EXISTING,
                        FILE_FLAG_OVERLAPPED,
                        null_mut(),
                    )
                };
                if handle == INVALID_HANDLE_VALUE || handle.is_null() {
                    continue;
                }
                out.push(Self { iface, handle });
            }
            out
        }

        pub fn open_first_live() -> Option<Self> {
            // Cyclone 2 & G7 Pro 8K expose two vendor 0xFFF0 interfaces when wired: one streams empty
            // 0x12 frames while the live interface responds to commands and streams populated telemetry.
            // Prefer the first interface that answers READ_CURRENT_PROFILE or emits a populated 0x12.
            let mut fallback: Option<Self> = None;
            for sess in Self::open_all_candidates() {
                let _ = sess.write_report(&gamesir_heartbeat_packet(false));
                if sess
                    .transact(&gamesir_read_current_profile_packet(), gamesir_cmd::READ_CURRENT_PROFILE_ACK, 180)
                    .is_some()
                    || sess.read_live_state(120).is_some()
                {
                    return Some(sess);
                }
                if fallback.is_none() {
                    fallback = Some(sess);
                }
            }
            fallback
        }

        pub fn write_report(&self, packet: &[u8]) -> Result<(), String> {
            let mut padded = vec![0u8; self.iface.output_len.max(packet.len())];
            padded[..packet.len()].copy_from_slice(packet);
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
                if unsafe { WaitForSingleObject(ev, 350) } == WAIT_OBJECT_0 {
                    let mut xfer = 0u32;
                    if unsafe { GetOverlappedResult(self.handle, &ov, &mut xfer, 0) } != 0 {
                        Ok(())
                    } else {
                        Err("HID write GetOverlappedResult failed".into())
                    }
                } else {
                    unsafe { CancelIo(self.handle) };
                    Err("HID write timed out".into())
                }
            } else {
                Err(format!("HID WriteFile error {}", unsafe { GetLastError() }))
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
            let mut got = 0u32;
            let ok = unsafe {
                ReadFile(
                    self.handle,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    &mut got,
                    (&mut ov as *mut Overlapped).cast::<c_void>(),
                )
            };
            let out = if ok != 0 {
                buf.truncate(got as usize);
                Some(buf)
            } else if unsafe { GetLastError() } == ERROR_IO_PENDING {
                if unsafe { WaitForSingleObject(ev, timeout_ms) } == WAIT_OBJECT_0 {
                    let mut xfer = 0u32;
                    if unsafe { GetOverlappedResult(self.handle, &ov, &mut xfer, 0) } != 0 {
                        buf.truncate(xfer as usize);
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
            out
        }

        pub fn transact(&self, packet: &[u8], expect_cmd: u8, timeout_ms: u64) -> Option<Vec<u8>> {
            self.write_report(packet).ok()?;
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            while Instant::now() < deadline {
                if let Some(raw) = self.read_report_timeout(45) {
                    // Never discard live battery telemetry that arrives while waiting for a command ACK.
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                        if bat.is_some() || chg {
                            store_gamesir_telemetry(Some(self.iface.pid), bat, chg, None);
                        }
                        continue;
                    }
                    if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                        store_gamesir_telemetry(Some(self.iface.pid), Some(bat), chg, None);
                        continue;
                    }
                    if raw.len() >= 2 && raw[0] != GAMESIR_STATE_REPORT_ID && raw[1] == expect_cmd {
                        return Some(raw);
                    }
                }
            }
            None
        }

        pub fn read_live_state(&self, timeout_ms: u64) -> Option<GameSirLiveState> {
            let _ = self.write_report(&gamesir_heartbeat_packet(false));
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            let retry_at = Instant::now() + Duration::from_millis((timeout_ms / 2).max(60));
            let mut retried = false;
            while Instant::now() < deadline {
                if !retried && Instant::now() >= retry_at {
                    retried = true;
                    let _ = self.write_report(&gamesir_heartbeat_packet(false));
                }
                if let Some(raw) = self.read_report_timeout(35) {
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        return Some(st);
                    }
                }
            }
            None
        }

        pub fn read_battery_telemetry(&self, timeout_ms: u64) -> Option<(Option<u8>, bool)> {
            let _ = self.write_report(&gamesir_heartbeat_packet(false));
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            let retry_at = Instant::now() + Duration::from_millis((timeout_ms / 2).max(90));
            let mut retried = false;
            let mut best_charging = false;
            while Instant::now() < deadline {
                if !retried && Instant::now() >= retry_at {
                    retried = true;
                    let _ = self.write_report(&gamesir_heartbeat_packet(false));
                }
                if let Some(raw) = self.read_report_timeout(40) {
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                        if bat.is_some() {
                            return Some((bat, chg));
                        }
                        if chg {
                            best_charging = true;
                        }
                    } else if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                        return Some((Some(bat), chg));
                    }
                }
            }
            best_charging.then_some((None, true))
        }

        pub fn read_bank_raw(&self, bank: u8, expected_size: usize) -> Result<Vec<u8>, String> {
            let mut out = vec![0u8; expected_size];
            for pkt in gamesir_read_profile_packets(bank, expected_size) {
                let mut got_chunk = false;
                for _attempt in 0..3 {
                    if let Some(resp) = self.transact(&pkt, gamesir_cmd::READ_PROFILE_ACK, 220) {
                        if super::copy_profile_chunk(&pkt, &resp, &mut out) {
                            got_chunk = true;
                            break;
                        }
                    }
                }
                if !got_chunk {
                    return Err(format!("Timed out reading bank 0x{bank:02X} chunk"));
                }
            }
            Ok(out)
        }

        /// Writes one 0x0F 0x03 profile chunk and waits for 0x10 0x06 ACK.
        /// Retries up to 4 times on AckWithBusy (resp[2] == 1) and keeps a 20 ms
        /// spacing floor so the controller never drops back-to-back writes.
        pub fn write_profile_packet_ack(&self, packet: &[u8]) -> Result<(), String> {
            for attempt in 0..4 {
                self.write_report(packet)?;
                let deadline = Instant::now() + Duration::from_millis(120);
                let mut busy = false;
                let mut acked = false;
                while Instant::now() < deadline {
                    if let Some(raw) = self.read_report_timeout(30) {
                        if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                            let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                            if bat.is_some() || chg {
                                store_gamesir_telemetry(Some(self.iface.pid), bat, chg, None);
                            }
                            continue;
                        }
                        if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                            store_gamesir_telemetry(Some(self.iface.pid), Some(bat), chg, None);
                            continue;
                        }
                        if raw.len() >= 3
                            && raw[0] != GAMESIR_STATE_REPORT_ID
                            && raw[1] == gamesir_cmd::ACK
                        {
                            if raw[2] == 1 {
                                busy = true;
                                break;
                            }
                            acked = true;
                            break;
                        }
                    }
                }
                if acked {
                    std::thread::sleep(Duration::from_millis(8));
                    return Ok(());
                }
                if busy && attempt < 3 {
                    std::thread::sleep(Duration::from_millis(20));
                    continue;
                }
                std::thread::sleep(Duration::from_millis(20));
                return Ok(());
            }
            Ok(())
        }

        pub fn write_bank_diff(
            &self,
            bank: u8,
            next_bytes: &[u8],
            previous: Option<&[u8]>,
        ) -> Result<usize, String> {
            if (1..=4).contains(&bank) {
                let _ = self.write_report(&gamesir_switch_profile_packet(bank));
                std::thread::sleep(Duration::from_millis(40));
            }
            let (start, slice) = if let Some(prev) = previous {
                match gamesir_diff_range(prev, next_bytes) {
                    Some((s, e)) => (s, &next_bytes[s..=e]),
                    None => return Ok(0),
                }
            } else {
                (0, next_bytes)
            };
            for pkt in gamesir_write_profile_packets(bank, start, slice) {
                self.write_profile_packet_ack(&pkt)?;
            }
            Ok(slice.len())
        }
    }
}

#[cfg(target_os = "linux")]
mod win_hid {
    use super::*;
    use std::fs::{File, OpenOptions};
    use std::io::{Read, Write};
    use std::os::unix::fs::OpenOptionsExt;

    pub struct HidConfigInterface {
        pub path: String,
        pub pid: u16,
        pub model_id: Option<ControllerModelId>,
        pub name: String,
        pub input_len: usize,
        pub output_len: usize,
    }

    fn report_descriptor_vendor_rank(desc: &[u8]) -> Option<u8> {
        // HID Usage Page (Vendor Defined 0xFFF0): [0x06, 0xF0, 0xFF] -> rank 0 (preferred)
        if desc.windows(3).any(|w| w == [0x06, 0xF0, 0xFF]) {
            return Some(0);
        }
        // Any other Vendor Defined usage page 0xFF00..=0xFFFF: [0x06, lo, 0xFF] -> rank 1
        if desc.windows(3).any(|w| w[0] == 0x06 && w[2] == 0xFF) {
            return Some(1);
        }
        None
    }

    pub fn enumerate_gamesir_fff0_interfaces() -> Vec<HidConfigInterface> {
        let mut out: Vec<(u8, HidConfigInterface)> = Vec::new();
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
            let mut hid_name: Option<String> = None;
            for line in uevent.lines() {
                if let Some(rest) = line.strip_prefix("HID_NAME=") {
                    let s = rest.trim();
                    if !s.is_empty() {
                        hid_name = Some(s.to_string());
                    }
                } else if let Some(rest) = line.strip_prefix("HID_ID=") {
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
            if vid != GAMESIR_VID {
                continue;
            }
            let desc = std::fs::read(dev_dir.join("report_descriptor")).unwrap_or_default();
            let rank = if desc.is_empty() {
                1
            } else if let Some(r) = report_descriptor_vendor_rank(&desc) {
                r
            } else {
                continue;
            };
            let dev_desc = gamesir_device_from_vid_pid_and_name(vid, pid, hid_name.as_deref());
            let name = dev_desc
                .as_ref()
                .map(|d| d.name.clone())
                .unwrap_or_else(|| format!("GameSir HID (PID 0x{pid:04X})"));
            out.push((
                rank,
                HidConfigInterface {
                    path: format!("/dev/{fname}"),
                    pid,
                    model_id: dev_desc.map(|d| d.model_id),
                    name,
                    input_len: 64,
                    output_len: 64,
                },
            ));
        }
        out.sort_by_key(|(r, _)| *r);
        out.into_iter().map(|(_, iface)| iface).collect()
    }

    pub struct OpenGameSirSession {
        pub iface: HidConfigInterface,
        file: Mutex<File>,
    }

    impl OpenGameSirSession {
        pub fn open_all_candidates() -> Vec<Self> {
            let mut out = Vec::new();
            for iface in enumerate_gamesir_fff0_interfaces() {
                // O_NONBLOCK = 0o4000
                let Ok(file) = OpenOptions::new()
                    .read(true)
                    .write(true)
                    .custom_flags(0o4000)
                    .open(&iface.path)
                else {
                    continue;
                };
                out.push(Self {
                    iface,
                    file: Mutex::new(file),
                });
            }
            out
        }

        pub fn open_first_live() -> Option<Self> {
            let mut fallback: Option<Self> = None;
            for sess in Self::open_all_candidates() {
                let _ = sess.write_report(&gamesir_heartbeat_packet(false));
                if sess
                    .transact(
                        &gamesir_read_current_profile_packet(),
                        gamesir_cmd::READ_CURRENT_PROFILE_ACK,
                        180,
                    )
                    .is_some()
                    || sess.read_live_state(120).is_some()
                {
                    return Some(sess);
                }
                if fallback.is_none() {
                    fallback = Some(sess);
                }
            }
            fallback
        }

        pub fn write_report(&self, packet: &[u8]) -> Result<(), String> {
            let mut buf = vec![0u8; self.iface.output_len.max(packet.len()).max(64)];
            let copy_len = packet.len().min(buf.len());
            buf[..copy_len].copy_from_slice(&packet[..copy_len]);
            let mut f = self.file.lock().map_err(|_| "HID file lock poisoned".to_string())?;
            f.write_all(&buf)
                .map_err(|e| format!("Linux hidraw write error: {e}"))?;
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

        pub fn transact(&self, packet: &[u8], expect_cmd: u8, timeout_ms: u64) -> Option<Vec<u8>> {
            self.write_report(packet).ok()?;
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            while Instant::now() < deadline {
                if let Some(raw) = self.read_report_timeout(45) {
                    // Never discard live battery telemetry that arrives while waiting for a command ACK.
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                        if bat.is_some() || chg {
                            store_gamesir_telemetry(Some(self.iface.pid), bat, chg, None);
                        }
                        continue;
                    }
                    if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                        store_gamesir_telemetry(Some(self.iface.pid), Some(bat), chg, None);
                        continue;
                    }
                    if raw.len() >= 2 && raw[0] != GAMESIR_STATE_REPORT_ID && raw[1] == expect_cmd {
                        return Some(raw);
                    }
                }
            }
            None
        }

        pub fn read_live_state(&self, timeout_ms: u64) -> Option<GameSirLiveState> {
            let _ = self.write_report(&gamesir_heartbeat_packet(false));
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            let retry_at = Instant::now() + Duration::from_millis((timeout_ms / 2).max(60));
            let mut retried = false;
            while Instant::now() < deadline {
                if !retried && Instant::now() >= retry_at {
                    retried = true;
                    let _ = self.write_report(&gamesir_heartbeat_packet(false));
                }
                if let Some(raw) = self.read_report_timeout(35) {
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        return Some(st);
                    }
                }
            }
            None
        }

        pub fn read_battery_telemetry(&self, timeout_ms: u64) -> Option<(Option<u8>, bool)> {
            let _ = self.write_report(&gamesir_heartbeat_packet(false));
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            let retry_at = Instant::now() + Duration::from_millis((timeout_ms / 2).max(90));
            let mut retried = false;
            let mut best_charging = false;
            while Instant::now() < deadline {
                if !retried && Instant::now() >= retry_at {
                    retried = true;
                    let _ = self.write_report(&gamesir_heartbeat_packet(false));
                }
                if let Some(raw) = self.read_report_timeout(40) {
                    if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                        let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                        if bat.is_some() {
                            return Some((bat, chg));
                        }
                        if chg {
                            best_charging = true;
                        }
                    } else if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                        return Some((Some(bat), chg));
                    }
                }
            }
            best_charging.then_some((None, true))
        }

        pub fn read_bank_raw(&self, bank: u8, expected_size: usize) -> Result<Vec<u8>, String> {
            let mut out = vec![0u8; expected_size];
            for pkt in gamesir_read_profile_packets(bank, expected_size) {
                let mut got_chunk = false;
                for _attempt in 0..3 {
                    if let Some(resp) = self.transact(&pkt, gamesir_cmd::READ_PROFILE_ACK, 220) {
                        if super::copy_profile_chunk(&pkt, &resp, &mut out) {
                            got_chunk = true;
                            break;
                        }
                    }
                }
                if !got_chunk {
                    return Err(format!("Timed out reading bank 0x{bank:02X} chunk"));
                }
            }
            Ok(out)
        }

        /// Writes one 0x0F 0x03 profile chunk and waits for 0x10 0x06 ACK.
        /// Retries up to 4 times on AckWithBusy (resp[2] == 1) and keeps a 20 ms
        /// spacing floor so the controller never drops back-to-back writes.
        pub fn write_profile_packet_ack(&self, packet: &[u8]) -> Result<(), String> {
            for attempt in 0..4 {
                self.write_report(packet)?;
                let deadline = Instant::now() + Duration::from_millis(120);
                let mut busy = false;
                let mut acked = false;
                while Instant::now() < deadline {
                    if let Some(raw) = self.read_report_timeout(30) {
                        if let Some(st) = super::model_report(&raw,self.iface.model_id) {
                            let (bat, chg) = gamesir_live_battery_pct(self.iface.model_id, &st);
                            if bat.is_some() || chg {
                                store_gamesir_telemetry(Some(self.iface.pid), bat, chg, None);
                            }
                            continue;
                        }
                        if let Some((bat, chg)) = parse_gamesir_g7pro_battery_report(&raw) {
                            store_gamesir_telemetry(Some(self.iface.pid), Some(bat), chg, None);
                            continue;
                        }
                        if raw.len() >= 3
                            && raw[0] != GAMESIR_STATE_REPORT_ID
                            && raw[1] == gamesir_cmd::ACK
                        {
                            if raw[2] == 1 {
                                busy = true;
                                break;
                            }
                            acked = true;
                            break;
                        }
                    }
                }
                if acked {
                    std::thread::sleep(Duration::from_millis(8));
                    return Ok(());
                }
                if busy && attempt < 3 {
                    std::thread::sleep(Duration::from_millis(20));
                    continue;
                }
                std::thread::sleep(Duration::from_millis(20));
                return Ok(());
            }
            Ok(())
        }

        pub fn write_bank_diff(
            &self,
            bank: u8,
            next_bytes: &[u8],
            previous: Option<&[u8]>,
        ) -> Result<usize, String> {
            if (1..=4).contains(&bank) {
                let _ = self.write_report(&gamesir_switch_profile_packet(bank));
                std::thread::sleep(Duration::from_millis(40));
            }
            let (start, slice) = if let Some(prev) = previous {
                match gamesir_diff_range(prev, next_bytes) {
                    Some((s, e)) => (s, &next_bytes[s..=e]),
                    None => return Ok(0),
                }
            } else {
                (0, next_bytes)
            };
            for pkt in gamesir_write_profile_packets(bank, start, slice) {
                self.write_profile_packet_ack(&pkt)?;
            }
            Ok(slice.len())
        }
    }
}

pub fn probe_gamesir_hid() -> GameSirHidProbeReport {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let interfaces = win_hid::enumerate_gamesir_fff0_interfaces();
        if interfaces.is_empty() {
            return GameSirHidProbeReport {
                connected: false,
                model_id: None,
                device_name: None,
                pid: None,
                interface_count: 0,
                active_profile: None,
                firmware: None,
                live_state: None,
                summary: "No GameSir VID 0x3537 (Usage Page 0xFFF0) HID device detected".into(),
            };
        }
        if let Some(app_name) = detect_official_gamesir_app() {
            let first = &interfaces[0];
            return GameSirHidProbeReport {
                connected: true,
                model_id: first.model_id,
                device_name: Some(first.name.clone()),
                pid: Some(first.pid),
                interface_count: interfaces.len(),
                active_profile: None,
                firmware: None,
                live_state: None,
                summary: format!(
                    "{} detected ({app_name} is open; Voltgeist paused vendor HID to avoid conflicts)",
                    first.name
                ),
            };
        }
        if let Some(sess) = win_hid::OpenGameSirSession::open_first_live() {
            let fw = sess
                .transact(&gamesir_read_fw_packet(), gamesir_cmd::READ_FW_VERSION_ACK, 180)
                .map(|raw| parse_gamesir_fw_version(&raw));
            let active_profile = sess
                .transact(
                    &gamesir_read_current_profile_packet(),
                    gamesir_cmd::READ_CURRENT_PROFILE_ACK,
                    180,
                )
                .and_then(|raw| raw.get(2).copied())
                .filter(|&p| (1..=4).contains(&p));
            let live_state = sess.read_live_state(240);
            let (bat_pct, is_chg) = live_state
                .as_ref()
                .map(|st| gamesir_live_battery_pct(sess.iface.model_id, st))
                .unwrap_or_else(|| sess.read_battery_telemetry(180).unwrap_or((None, false)));
            store_gamesir_telemetry(
                Some(sess.iface.pid),
                bat_pct,
                is_chg,
                fw.as_ref().map(|v| v.controller.clone()).filter(|v| !v.is_empty()),
            );
            let name = sess.iface.name.clone();
            let fw_label = fw
                .as_ref()
                .filter(|v| !v.controller.is_empty())
                .map(|v| format!(" · FW {}", v.controller))
                .unwrap_or_default();
            return GameSirHidProbeReport {
                connected: true,
                model_id: sess.iface.model_id,
                device_name: Some(name.clone()),
                pid: Some(sess.iface.pid),
                interface_count: interfaces.len(),
                active_profile,
                firmware: fw,
                live_state,
                summary: format!("{name} live on Usage Page 0xFFF0{fw_label}"),
            };
        }
        let first = &interfaces[0];
        return GameSirHidProbeReport {
            connected: true,
            model_id: first.model_id,
            device_name: Some(first.name.clone()),
            pid: Some(first.pid),
            interface_count: interfaces.len(),
            active_profile: None,
            firmware: None,
            live_state: None,
            summary: format!("{} detected on {} 0xFFF0 interface(s)", first.name, interfaces.len()),
        };
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    GameSirHidProbeReport {
        connected: false,
        model_id: None,
        device_name: None,
        pid: None,
        interface_count: 0,
        active_profile: None,
        firmware: None,
        live_state: None,
        summary: "GameSir HID transport requires Windows or Linux".into(),
    }
}

pub fn read_gamesir_bank_hid(bank: u8) -> Result<GameSirGameProfile, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let sess = win_hid::OpenGameSirSession::open_first_live()
            .ok_or_else(|| "No GameSir VID 0x3537 controller connected".to_string())?;
        let model = sess.iface.model_id.unwrap_or(ControllerModelId::GamesirCyclone2);
        let size = gamesir_model_profile_size(model);
        let raw = sess.read_bank_raw(bank.clamp(1, 5), size)?;
        decode_gamesir_profile_for_model(model, &raw)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = bank;
        Err("GameSir HID read requires Windows or Linux".into())
    }
}

pub fn write_gamesir_bank_hid(
    bank: u8,
    profile: &GameSirGameProfile,
) -> Result<GameSirHidApplyReport, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: coexistence_pause_message(app_name),
        });
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let b = bank.clamp(1, 5);
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok(GameSirHidApplyReport {
                hardware_written: false,
                bytes_written: 0,
                summary: format!("Saved Bank {b} offline (connect GameSir VID 0x3537 to flash live)"),
            });
        };
        if !gamesir_pid_supports_fff0_config(sess.iface.pid) {
            return Err(format!(
                "{} (PID 0x{:04X}) is in a non-configurable fallback mode. Switch to PC/XInput mode before flashing.",
                sess.iface.name, sess.iface.pid
            ));
        }
        let live_model = sess.iface.model_id.unwrap_or(ControllerModelId::GamesirCyclone2);
        // Never overwrite G7 Pro 8K (0x0430) or Tarantula Pro 8K (0x0780) banks with the 680-byte
        // Cyclone 2 binary layout; compile surgical model-accurate register writes instead.
        if matches!(
            live_model,
            ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
        ) {
            let full = game_profile_to_full_payload(live_model, b, profile);
            return apply_gamesir_full_hid(&full);
        }
        let prev = sess.read_bank_raw(b, GAMESIR_GAME_PROFILE_SIZE).ok();
        let next = encode_gamesir_game_profile(profile);
        let written = sess.write_bank_diff(b, &next, prev.as_deref())?;
        Ok(GameSirHidApplyReport {
            hardware_written: true,
            bytes_written: written,
            summary: format!(
                "Flashed {} Bank {b} via 0x0F HID ({} byte{} updated)",
                sess.iface.name,
                written,
                if written == 1 { "" } else { "s" }
            ),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (bank, profile);
        Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: "Saved GameSir bank offline".into(),
        })
    }
}

pub fn read_gamesir_lighting_hid() -> Result<GameSirLightProfile, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let sess = win_hid::OpenGameSirSession::open_first_live()
            .ok_or_else(|| "No GameSir VID 0x3537 controller connected".to_string())?;
        let raw = sess.read_bank_raw(gamesir_bank::LIGHT, GAMESIR_LIGHT_PROFILE_SIZE)?;
        decode_gamesir_light_profile(&raw)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    Err("GameSir HID lighting read requires Windows or Linux".into())
}

pub fn write_gamesir_lighting_hid(
    light: &GameSirLightProfile,
    playing: bool,
    freeze_frame: u8,
) -> Result<GameSirHidApplyReport, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: coexistence_pause_message(app_name),
        });
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok(GameSirHidApplyReport {
                hardware_written: false,
                bytes_written: 0,
                summary: "Saved GameSir Bank 0x20 lighting offline (connect VID 0x3537 to sync live)".into(),
            });
        };
        if sess.iface.model_id != Some(ControllerModelId::GamesirCyclone2) {
            return Err(format!(
                "635-byte Bank 0x20 keyframe lighting is only valid on Cyclone 2, not {} (PID 0x{:04X}).",
                sess.iface.name, sess.iface.pid
            ));
        }
        let prev = sess
            .read_bank_raw(gamesir_bank::LIGHT, GAMESIR_LIGHT_PROFILE_SIZE)
            .ok();
        let next = encode_gamesir_light_profile(light);
        let written = sess.write_bank_diff(gamesir_bank::LIGHT, &next, prev.as_deref())?;
        let _ = sess.write_report(&gamesir_light_status_packet(playing, freeze_frame));
        Ok(GameSirHidApplyReport {
            hardware_written: true,
            bytes_written: written,
            summary: format!(
                "Synced {} Bank 0x20 lighting ({} byte{} written)",
                sess.iface.name,
                written,
                if written == 1 { "" } else { "s" }
            ),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (light, playing, freeze_frame);
        Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: "Saved GameSir lighting offline".into(),
        })
    }
}

pub fn read_gamesir_home_ring_hid() -> Result<GameSirHomeRingConfig, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Err("No live GameSir VID 0x3537 controller connected".into());
        };
        let raw = sess.read_bank_raw(gamesir_bank::LIGHT, 0x00A4)?;
        Ok(GameSirHomeRingConfig {
            mode: raw[0x0000],
            brightness: raw[0x0001].min(100),
            quadrants: [
                decode_gamesir_home_ring_quad(&raw[0x000C..0x0010]),
                decode_gamesir_home_ring_quad(&raw[0x0010..0x0014]),
                decode_gamesir_home_ring_quad(&raw[0x0014..0x0018]),
                decode_gamesir_home_ring_quad(&raw[0x0018..0x001C]),
            ],
            auto_onoff: raw[0x00A0] != 0,
            sleep_minutes: raw[0x00A1],
            dock_led_mode: raw[0x00A2],
            dock_led_brightness: raw[0x00A3].min(100),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    Err("GameSir HID transport requires Windows or Linux".into())
}

pub fn write_gamesir_home_ring_hid(
    cfg: &GameSirHomeRingConfig,
) -> Result<GameSirHidApplyReport, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: coexistence_pause_message(app_name),
        });
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok(GameSirHidApplyReport {
                hardware_written: false,
                bytes_written: 0,
                summary: "Saved G7 Pro 8K Home Ring & Dock settings offline".into(),
            });
        };
        if sess.iface.model_id != Some(ControllerModelId::GamesirG7Pro8k) {
            return Err(format!(
                "Home Ring Bank 0x20 registers are only valid on G7 Pro 8K, not {} (PID 0x{:04X}).",
                sess.iface.name, sess.iface.pid
            ));
        }
        let mut total = 0usize;
        for pkt in gamesir_write_profile_packets(
            gamesir_bank::LIGHT,
            0x0000,
            &[cfg.mode, cfg.brightness.min(100)],
        ) {
            sess.write_profile_packet_ack(&pkt)?;
        }
        total += 2;
        let mut qbuf = [0u8; 16];
        for (i, q) in cfg.quadrants.iter().enumerate() {
            let enc = encode_gamesir_home_ring_quad(*q);
            qbuf[i * 4..i * 4 + 4].copy_from_slice(&enc);
        }
        for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x000C, &qbuf) {
            sess.write_profile_packet_ack(&pkt)?;
        }
        total += 16;
        let dock = [
            u8::from(cfg.auto_onoff),
            cfg.sleep_minutes,
            cfg.dock_led_mode,
            cfg.dock_led_brightness.min(100),
        ];
        for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x00A0, &dock) {
            sess.write_profile_packet_ack(&pkt)?;
        }
        total += 4;
        Ok(GameSirHidApplyReport {
            hardware_written: true,
            bytes_written: total,
            summary: format!("Synced {} Home Ring & Dock registers ({total} bytes)", sess.iface.name),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = cfg;
        Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: "Saved G7 Pro 8K Home Ring settings offline".into(),
        })
    }
}

pub fn gamesir_switch_profile_hid(bank: u8) -> Result<String, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Ok(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let b = bank.clamp(1, 4);
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok(format!("Selected Profile {b} offline"));
        };
        sess.write_report(&gamesir_switch_profile_packet(b))?;
        Ok(format!("Switched {} to Onboard Profile {b}", sess.iface.name))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    Ok(format!("Selected Profile {}", bank.clamp(1, 4)))
}

pub fn gamesir_rumble_test_hid(left: u8, right: u8) -> Result<String, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Err("No GameSir VID 0x3537 controller connected for rumble test".into());
        };
        sess.write_report(&gamesir_vibrate_packet(left, right))?;
        Ok(format!("Pulsed {} motors (L={left}, R={right})", sess.iface.name))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (left, right);
        Err("GameSir rumble test requires Windows or Linux".into())
    }
}

pub fn gamesir_calibration_hid(state: u8) -> Result<String, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok("Calibration saved locally (connect GameSir VID 0x3537 to trigger firmware calibration)".into());
        };
        sess.write_report(&gamesir_calibration_packet(state))?;
        Ok(format!("Sent calibration command (state={state}) to {}", sess.iface.name))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = state;
        Ok("Calibration saved locally".into())
    }
}

fn hex_to_hue_sat_deg(hex: &str) -> (u16, u8) {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return (215, 100);
    }
    let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(61) as f32 / 255.0;
    let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(139) as f32 / 255.0;
    let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(255) as f32 / 255.0;
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let d = max - min;
    let sat = if max <= 0.001 { 0.0 } else { (d / max) * 100.0 };
    let mut h = 0.0;
    if d > 0.001 {
        if (max - r).abs() < 1e-5 {
            h = ((g - b) / d) % 6.0;
        } else if (max - g).abs() < 1e-5 {
            h = (b - r) / d + 2.0;
        } else {
            h = (r - g) / d + 4.0;
        }
    }
    let deg = ((h * 60.0 + 360.0) % 360.0).round() as u16;
    (deg.min(359), sat.round().clamp(0.0, 100.0) as u8)
}

pub fn apply_gamesir_rgb_fast_hid(
    hex_color: &str,
    mode_label: &str,
    brightness_pct: u8,
) -> GameSirHidApplyReport {
    let detected_model = enumerate_gamesir_passive().and_then(|(m, _, _, _)| m);
    if detected_model == Some(ControllerModelId::GamesirG7Pro8k) {
        let mut ring = read_gamesir_home_ring_hid().unwrap_or_default();
        let (hue, sat) = hex_to_hue_sat_deg(hex_color);
        let bri = brightness_pct.min(100);
        ring.mode = match mode_label {
            "Off" => 0,
            "Rainbow" => 3,
            "Cycle" | "Colorful" => 4,
            _ => 1,
        };
        ring.brightness = if mode_label == "Off" { 0 } else { bri };
        ring.dock_led_brightness = ring.brightness;
        for q in &mut ring.quadrants {
            q.hue = hue;
            q.sat = sat;
            // Quadrant intensity stays at 100 (0x64) when active so global brightness at 0x0001
            // controls dimming without squaring the dimming curve.
            q.bright = if mode_label == "Off" { 0 } else { 100 };
        }
        return write_gamesir_home_ring_hid(&ring).unwrap_or_else(|e| GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: format!("Saved G7 Pro 8K Home Ring locally ({e})"),
        });
    }
    if matches!(
        detected_model,
        Some(
            ControllerModelId::GamesirG7Pro
                | ControllerModelId::GamesirG7Se
                | ControllerModelId::GamesirTarantulaPro8k
        )
    ) {
        return GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: "This GameSir model does not have programmable RGB lighting.".into(),
        };
    }
    let mut light = read_gamesir_lighting_hid().unwrap_or_default();
    let slot = (light.active_animation as usize).min(3);
    light.animations[slot] = gamesir_light_preset(mode_label, hex_color, brightness_pct, 0);
    write_gamesir_lighting_hid(&light, mode_label != "Off", 1).unwrap_or_else(|e| GameSirHidApplyReport {
        hardware_written: false,
        bytes_written: 0,
        summary: format!("Saved GameSir RGB locally ({e})"),
    })
}

fn gamesir_model_label(id: ControllerModelId) -> &'static str {
    match id {
        ControllerModelId::GamesirG7Pro8k => "GameSir G7 Pro 8K",
        ControllerModelId::GamesirG7Pro => "GameSir G7 Pro",
        ControllerModelId::GamesirCyclone2 => "GameSir Cyclone 2",
        ControllerModelId::GamesirTarantulaPro8k => "GameSir Tarantula Pro 8K",
        ControllerModelId::GamesirG7Se => "GameSir G7 SE",
        _ => "GameSir",
    }
}

pub fn apply_gamesir_full_hid(
    payload: &GameSirFullApplyPayload,
) -> Result<GameSirHidApplyReport, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: coexistence_pause_message(app_name),
        });
    }
    let planned = compile_gamesir_register_writes(payload.model_id, payload);
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            let summary = match payload.model_id {
                ControllerModelId::GamesirG7Pro | ControllerModelId::GamesirG7Se => format!(
                    "Saved {} Bank {} locally ({} registers compiled). G7 Pro / G7 SE use Xbox GIP USB rather than 0xFFF0 HID; enable PC Mode in Studio for live curves, remaps, macros & haptics on PC",
                    gamesir_model_label(payload.model_id),
                    payload.bank.clamp(1, 4),
                    planned.len()
                ),
                _ => format!(
                    "Saved Bank {} offline ({} registers compiled; connect GameSir VID 0x3537 via USB or 2.4 GHz dongle to flash live)",
                    payload.bank.clamp(1, 5),
                    planned.len()
                ),
            };
            return Ok(GameSirHidApplyReport {
                hardware_written: false,
                bytes_written: 0,
                summary,
            });
        };

        // Safety guard: match register map to the ACTUAL connected controller PID!
        if payload.model_id == ControllerModelId::GamesirG7Pro8k && sess.iface.model_id.is_none() {
            return Err("Cannot verify the G7 Pro 8K model. No settings were sent.".into());
        }
        let target_model = sess.iface.model_id.unwrap_or(payload.model_id);
        if let Some(live_model) = sess.iface.model_id {
            if live_model != payload.model_id {
                return Err(format!(
                    "Connected hardware is {} (PID 0x{:04X}), not {}; switch to the matching model before flashing",
                    sess.iface.name,
                    sess.iface.pid,
                    gamesir_model_label(payload.model_id)
                ));
            }
        }

        if !gamesir_pid_supports_fff0_config(sess.iface.pid) {
            return Err(format!(
                "{} (PID 0x{:04X}) does not expose an active 0xFFF0 configuration channel in its current mode.",
                sess.iface.name, sess.iface.pid
            ));
        }
        let bank = payload.bank.clamp(1, if target_model == ControllerModelId::GamesirG7Se { 3 } else { 5 });
        if (1..=4).contains(&bank) {
            let _ = sess.write_report(&gamesir_switch_profile_packet(bank));
            std::thread::sleep(std::time::Duration::from_millis(40));
        }

        let writes = compile_gamesir_register_writes(target_model, payload);
        let mut total_bytes = 0usize;
        for w in &writes {
            for pkt in gamesir_write_profile_packets(w.bank, usize::from(w.addr), &w.data) {
                sess.write_profile_packet_ack(&pkt)?;
            }
            total_bytes += w.data.len();
        }

        // Cyclone 2 ONLY: also diff-write 635-byte Bank 0x20 keyframe lighting if supplied
        if target_model == ControllerModelId::GamesirCyclone2 {
            if let Some(ref light) = payload.cyclone_light {
                let mut effective = light.clone();
                if payload.eco_mode {
                    for a in &mut effective.animations {
                        a.brightness = 0;
                    }
                }
                let prev = sess.read_bank_raw(gamesir_bank::LIGHT, GAMESIR_LIGHT_PROFILE_SIZE).ok();
                let next = encode_gamesir_light_profile(&effective);
                total_bytes += sess.write_bank_diff(gamesir_bank::LIGHT, &next, prev.as_deref())?;
                let _ = sess.write_report(&gamesir_light_status_packet(
                    !payload.eco_mode && payload.cyclone_light_playing,
                    payload.cyclone_freeze_frame.clamp(1, 8),
                ));
            }
        }

        let mut summary=format!("Sent {} Profile {bank} ({} settings, {total_bytes} bytes).",sess.iface.name,writes.len());
        if target_model==ControllerModelId::GamesirG7Pro8k {
            if let Some(bits)=payload.stick_resolution_shared {
                let readback=sess.read_bank_raw(bank,0x34).ok().and_then(|h|h.get(0x30).copied());
                summary.push_str(&match readback {
                    Some(code @ 0..=4) if 12-code==bits => format!(" Profile confirms {bits}-bit setting. Physical output unmeasured."),
                    Some(code @ 0..=4) => format!(" Requested {bits} bits, profile reports {} bits.",12-code),
                    _ => format!(" Requested {bits} bits. Profile readback unavailable."),
                });
            }
        }
        Ok(GameSirHidApplyReport {hardware_written:true,bytes_written:total_bytes,summary})
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(GameSirHidApplyReport {
            hardware_written: false,
            bytes_written: 0,
            summary: format!("Saved GameSir Bank {} offline ({} registers compiled)", payload.bank, planned.len()),
        })
    }
}

fn curve_to_pts(c: &voltgeist_protocol::StudioCurveInput, npts: usize) -> Vec<[u8; 2]> {
    let to_u8 = |pct: u8| -> u8 { ((u16::from(pct.min(100)) * 255) / 100) as u8 };
    let p1x = to_u8(c.p1x);
    let p1y = to_u8(c.p1y);
    let p2x = to_u8(c.p2x);
    let p2y = to_u8(c.p2y);
    let mid_x = ((u16::from(p1x) + u16::from(p2x)) / 2) as u8;
    let mid_y = ((u16::from(p1y) + u16::from(p2y)) / 2) as u8;
    if npts == 5 {
        vec![
            [p1x / 2, p1y / 2],
            [p1x, p1y],
            [mid_x, mid_y],
            [p2x, p2y],
            [((u16::from(p2x) + 255) / 2) as u8, ((u16::from(p2y) + 255) / 2) as u8],
        ]
    } else {
        vec![[p1x, p1y], [mid_x, mid_y], [p2x, p2y]]
    }
}

pub fn apply_gamesir_studio_hid(
    model_id: ControllerModelId,
    payload: &StudioApplyPayload,
    eco_mode: bool,
) -> GameSirHidApplyReport {
    let npts_stick = if matches!(
        model_id,
        ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
    ) {
        5
    } else {
        3
    };
    let remaps: Vec<(String, [u8; 3])> = payload
        .remaps
        .iter()
        .map(|(src, dst)| {
            let code = if src.eq_ignore_ascii_case(dst) {
                0
            } else {
                gamesir_keycode_from_label(dst)
            };
            (src.clone(), [code, 0, 0])
        })
        .collect();
    let turbo_hz: Vec<(String, u8)> = payload
        .turbo_hz
        .iter()
        .map(|(k, v)| (k.clone(), (*v).min(30)))
        .collect();
    let macros: Vec<GameSirPaddleMacroWrite> = payload
        .macros
        .iter()
        .map(|m| {
            let steps: Vec<GameSirMacroStep> = m
                .steps
                .iter()
                .filter_map(|s| {
                    if s.is_pause {
                        return None;
                    }
                    let code = s.keys.first().map(|k| gamesir_keycode_from_label(k)).unwrap_or(0);
                    if code == 0 {
                        return None;
                    }
                    Some(GameSirMacroStep {
                        key: code,
                        hold_ms: s.duration_ms.clamp(15, 5000),
                        delay_ms: 40,
                    })
                })
                .collect();
            GameSirPaddleMacroWrite {
                slot_name: m.slot_name.clone(),
                enabled: !steps.is_empty(),
                hold_to_trigger: m.trigger_mode == 1,
                loop_enabled: m.trigger_mode == 1 || m.trigger_mode == 2,
                loop_ms: m.loop_interval_ms,
                steps,
            }
        })
        .collect();

    let cyclone_light = if model_id == ControllerModelId::GamesirCyclone2 {
        let mut lp = read_gamesir_lighting_hid().unwrap_or_default();
        let slot = (lp.active_animation as usize).min(3);
        let bri = if eco_mode || payload.rgb_mode == "Off" { 0 } else { payload.rgb_brightness };
        lp.animations[slot] = gamesir_light_preset(&payload.rgb_mode, &payload.rgb_color_hex, bri, payload.rgb_speed);
        Some(lp)
    } else {
        None
    };

    let full = GameSirFullApplyPayload {
        model_id,
        bank: gamesir_bank::P1,
        eco_mode,
        polling_hz: if matches!(
            model_id,
            ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
        ) {
            8000
        } else {
            1000
        },
        stick_resolution_shared: None,
        stick_resolution_l: None,
        stick_resolution_r: None,
        stick_sens_l: None,
        stick_sens_r: None,
        vib_left: payload.left_grip_pct.min(100),
        vib_right: payload.right_grip_pct.min(100),
        vib_trig_left: payload.left_trigger_pct.min(100),
        vib_trig_right: payload.right_trigger_pct.min(100),
        trig_force_l: false,
        trig_sync_l: false,
        trig_force_r: false,
        trig_sync_r: false,
        left_stick_raw: false,
        right_stick_raw: false,
        ls_invert_x: false,
        ls_invert_y: false,
        rs_invert_x: false,
        rs_invert_y: payload.invert_y,
        ls_dz_min_x10: u16::from(payload.left_stick.inner_deadzone.min(40)) * 10,
        ls_dz_max_x10: u16::from(payload.left_stick.outer_full.clamp(50, 100)) * 10,
        ls_adz_min_x10: 0,
        ls_adz_max_x10: 1000,
        rs_dz_min_x10: u16::from(payload.right_stick.inner_deadzone.min(40)) * 10,
        rs_dz_max_x10: u16::from(payload.right_stick.outer_full.clamp(50, 100)) * 10,
        rs_adz_min_x10: 0,
        rs_adz_max_x10: 1000,
        lt_dz_min_x10: u16::from(payload.left_trigger.inner_deadzone.min(40)) * 10,
        lt_dz_max_x10: u16::from(payload.left_trigger.outer_full.clamp(50, 100)) * 10,
        lt_adz_min_x10: 0,
        lt_adz_max_x10: 1000,
        rt_dz_min_x10: u16::from(payload.right_trigger.inner_deadzone.min(40)) * 10,
        rt_dz_max_x10: u16::from(payload.right_trigger.outer_full.clamp(50, 100)) * 10,
        rt_adz_min_x10: 0,
        rt_adz_max_x10: 1000,
        ls_curve_pts: curve_to_pts(&payload.left_stick, npts_stick),
        rs_curve_pts: curve_to_pts(&payload.right_stick, npts_stick),
        lt_curve_pts: curve_to_pts(&payload.left_trigger, 3),
        rt_curve_pts: curve_to_pts(&payload.right_trigger, 3),
        lt_hair_mode: 0,
        lt_hair_start: 5,
        lt_hair_end: 95,
        rt_hair_mode: 0,
        rt_hair_start: 5,
        rt_hair_end: 95,
        dpad_diagonal_lock: false,
        xinput_abxy_swap: false,
        switch_abxy_swap: false,
        remaps,
        turbo_hz,
        continuous_trigger: Vec::new(),
        macros,
        gyro_aim: None,
        gyro_tilt: None,
        cyclone_light,
        cyclone_light_playing: payload.rgb_mode != "Off",
        cyclone_freeze_frame: 1,
        home_ring: None,
        dock_auto_onoff: None,
        dock_sleep_minutes: None,
        dock_led_brightness: None,
    };

    apply_gamesir_full_hid(&full).unwrap_or_else(|e| GameSirHidApplyReport {
        hardware_written: false,
        bytes_written: 0,
        summary: format!("Saved GameSir profile locally ({e})"),
    })
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn game_profile_to_full_payload(
    model_id: ControllerModelId,
    bank: u8,
    prof: &GameSirGameProfile,
) -> GameSirFullApplyPayload {
    const BTN_NAMES: [&str; 16] = [
        "D-Pad Up", "D-Pad Down", "D-Pad Left", "D-Pad Right", "LB", "RB", "L3", "R3", "A", "B",
        "X", "Y", "Home", "View", "Menu", "Capture",
    ];
    let mut remaps = Vec::new();
    let mut turbo_hz = Vec::new();
    let mut continuous_trigger = Vec::new();
    for (idx, name) in BTN_NAMES.into_iter().enumerate() {
        let bm = &prof.buttons[idx];
        remaps.push((
            name.to_string(),
            if bm.map_enabled { bm.map_to } else { [0, 0, 0] },
        ));
        turbo_hz.push((
            name.to_string(),
            if bm.turbo_enabled { bm.turbo_speed } else { 0 },
        ));
        continuous_trigger.push((name.to_string(), bm.toggle));
    }
    remaps.push((
        "L4".into(),
        if prof.l4.mapping.map_enabled {
            prof.l4.mapping.map_to
        } else {
            [0, 0, 0]
        },
    ));
    remaps.push((
        "R4".into(),
        if prof.r4.mapping.map_enabled {
            prof.r4.mapping.map_to
        } else {
            [0, 0, 0]
        },
    ));
    let macros = vec![
        GameSirPaddleMacroWrite {
            slot_name: "L4".into(),
            enabled: prof.l4.macro_cfg.enabled,
            hold_to_trigger: prof.l4.macro_cfg.hold_to_trigger,
            loop_enabled: prof.l4.macro_cfg.loop_enabled,
            loop_ms: prof.l4.macro_cfg.loop_ms,
            steps: prof.l4.macro_cfg.steps.clone(),
        },
        GameSirPaddleMacroWrite {
            slot_name: "R4".into(),
            enabled: prof.r4.macro_cfg.enabled,
            hold_to_trigger: prof.r4.macro_cfg.hold_to_trigger,
            loop_enabled: prof.r4.macro_cfg.loop_enabled,
            loop_ms: prof.r4.macro_cfg.loop_ms,
            steps: prof.r4.macro_cfg.steps.clone(),
        },
    ];
    let lt_hair_mode = if prof.lt.hair_trigger.enabled {
        if prof.lt.hair_trigger.mode == 2 { 2 } else { 1 }
    } else {
        0
    };
    let rt_hair_mode = if prof.rt.hair_trigger.enabled {
        if prof.rt.hair_trigger.mode == 2 { 2 } else { 1 }
    } else {
        0
    };
    let ls_pts = if matches!(
        model_id,
        ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
    ) {
        prof.left_stick.curve.points.to_vec()
    } else {
        prof.left_stick.curve.points[1..4].to_vec()
    };
    let rs_pts = if matches!(
        model_id,
        ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
    ) {
        prof.right_stick.curve.points.to_vec()
    } else {
        prof.right_stick.curve.points[1..4].to_vec()
    };
    GameSirFullApplyPayload {
        model_id,
        bank,
        eco_mode: false,
        polling_hz: gamesir_report_rate_hz(prof.fun.report_rate),
        stick_resolution_shared: None,
        stick_resolution_l: None,
        stick_resolution_r: None,
        stick_sens_l: None,
        stick_sens_r: None,
        vib_left: prof.fun.motors.left,
        vib_right: prof.fun.motors.right,
        vib_trig_left: prof.fun.motors.left_trigger,
        vib_trig_right: prof.fun.motors.right_trigger,
        trig_force_l: false,
        trig_sync_l: false,
        trig_force_r: false,
        trig_sync_r: false,
        left_stick_raw: prof.left_stick.square != 0,
        right_stick_raw: prof.right_stick.square != 0,
        ls_invert_x: false,
        ls_invert_y: false,
        rs_invert_x: false,
        rs_invert_y: false,
        ls_dz_min_x10: u16::from(prof.left_stick.deadzone.start) * 10,
        ls_dz_max_x10: u16::from(prof.left_stick.deadzone.end) * 10,
        ls_adz_min_x10: u16::from(prof.left_stick.deadzone.anti_start) * 10,
        ls_adz_max_x10: u16::from(prof.left_stick.deadzone.anti_end) * 10,
        rs_dz_min_x10: u16::from(prof.right_stick.deadzone.start) * 10,
        rs_dz_max_x10: u16::from(prof.right_stick.deadzone.end) * 10,
        rs_adz_min_x10: u16::from(prof.right_stick.deadzone.anti_start) * 10,
        rs_adz_max_x10: u16::from(prof.right_stick.deadzone.anti_end) * 10,
        lt_dz_min_x10: u16::from(prof.lt.deadzone.start) * 10,
        lt_dz_max_x10: u16::from(prof.lt.deadzone.end) * 10,
        lt_adz_min_x10: u16::from(prof.lt.deadzone.anti_start) * 10,
        lt_adz_max_x10: u16::from(prof.lt.deadzone.anti_end) * 10,
        rt_dz_min_x10: u16::from(prof.rt.deadzone.start) * 10,
        rt_dz_max_x10: u16::from(prof.rt.deadzone.end) * 10,
        rt_adz_min_x10: u16::from(prof.rt.deadzone.anti_start) * 10,
        rt_adz_max_x10: u16::from(prof.rt.deadzone.anti_end) * 10,
        ls_curve_pts: ls_pts,
        rs_curve_pts: rs_pts,
        lt_curve_pts: prof.lt.curve.points[1..4].to_vec(),
        rt_curve_pts: prof.rt.curve.points[1..4].to_vec(),
        lt_hair_mode,
        lt_hair_start: prof.lt.hair_trigger.start,
        lt_hair_end: prof.lt.hair_trigger.end,
        rt_hair_mode,
        rt_hair_start: prof.rt.hair_trigger.start,
        rt_hair_end: prof.rt.hair_trigger.end,
        dpad_diagonal_lock: prof.fun.dpad_diagonal_lock,
        xinput_abxy_swap: prof.fun.xinput_abxy_swap,
        switch_abxy_swap: prof.fun.switch_abxy_swap,
        remaps,
        turbo_hz,
        continuous_trigger,
        macros,
        gyro_aim: None,
        gyro_tilt: None,
        cyclone_light: None,
        cyclone_light_playing: true,
        cyclone_freeze_frame: 1,
        home_ring: None,
        dock_auto_onoff: None,
        dock_sleep_minutes: None,
        dock_led_brightness: None,
    }
}

pub fn apply_gamesir_advanced_hid(
    slot_idx: u8,
    polling_hz: u16,
    inner_dz_pct: u8,
    outer_limit_pct: u8,
    anti_dz_pct: u8,
    hair_trigger: bool,
    hex_color: &str,
    mode_label: &str,
    brightness_pct: u8,
) -> GameSirHidApplyReport {
    let bank = slot_idx.clamp(1, 4);
    let mut prof = read_gamesir_bank_hid(bank).unwrap_or_default();
    prof.fun.report_rate = gamesir_report_rate_code(polling_hz);
    prof.left_stick.deadzone.start = inner_dz_pct.min(40);
    prof.left_stick.deadzone.end = outer_limit_pct.clamp(50, 100);
    prof.left_stick.deadzone.anti_start = anti_dz_pct.min(40);
    prof.right_stick.deadzone.start = inner_dz_pct.min(40);
    prof.right_stick.deadzone.end = outer_limit_pct.clamp(50, 100);
    prof.right_stick.deadzone.anti_start = anti_dz_pct.min(40);
    prof.lt.hair_trigger.enabled = hair_trigger;
    prof.rt.hair_trigger.enabled = hair_trigger;
    let rep = write_gamesir_bank_hid(bank, &prof).unwrap_or_else(|e| GameSirHidApplyReport {
        hardware_written: false,
        bytes_written: 0,
        summary: format!("Saved Bank {bank} locally ({e})"),
    });
    let _ = apply_gamesir_rgb_fast_hid(hex_color, mode_label, brightness_pct);
    rep
}

#[derive(Debug, Clone)]
struct GameSirEcoSnapshot {
    model_id: ControllerModelId,
    bank: u8,
    saved_motors: Vec<u8>,
    saved_report_rate: Option<(usize, u8)>,
    saved_sleep_minutes: Option<(usize, u8)>,
    saved_home_ring: Option<[u8; 2]>,
    saved_dock_brightness: Option<u8>,
    saved_cyclone_light: Option<GameSirLightProfile>,
}

static GAMESIR_ECO_SNAPSHOT: OnceLock<Mutex<Option<GameSirEcoSnapshot>>> = OnceLock::new();

fn gamesir_eco_store() -> &'static Mutex<Option<GameSirEcoSnapshot>> {
    GAMESIR_ECO_SNAPSHOT.get_or_init(|| Mutex::new(None))
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
struct GameSirRumbleStream {
    session: Option<win_hid::OpenGameSirSession>,
    last_open_attempt: Option<Instant>,
    last_sent: (u8, u8),
    last_sent_at: Instant,
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
impl GameSirRumbleStream {
    fn new() -> Self {
        Self {
            session: None,
            last_open_attempt: None,
            last_sent: (0, 0),
            last_sent_at: Instant::now() - Duration::from_secs(5),
        }
    }
}

#[cfg(any(target_os = "windows", target_os = "linux"))]
static GAMESIR_RUMBLE_STREAM: OnceLock<Mutex<GameSirRumbleStream>> = OnceLock::new();

#[cfg(any(target_os = "windows", target_os = "linux"))]
fn gamesir_rumble_stream() -> &'static Mutex<GameSirRumbleStream> {
    GAMESIR_RUMBLE_STREAM.get_or_init(|| Mutex::new(GameSirRumbleStream::new()))
}

fn pct_to_gamesir_motor_u8(pct: u8) -> u8 {
    ((u16::from(pct.min(100)) * 255) / 100) as u8
}

/// Low-latency continuous GameSir `0xFFF0` HID rumble stream for WASAPI Audio Haptics (Music, Games,
/// Cinema, Racing). Uses a cached HID handle so 50 Hz haptics frames never stall on device enumeration.
pub fn set_gamesir_rumble_continuous_hid(left_pct: u8, right_pct: u8) -> Result<(), String> {
    if detect_official_gamesir_app().is_some() {
        close_gamesir_rumble_stream_hid();
        return Ok(());
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let left = pct_to_gamesir_motor_u8(left_pct);
        let right = pct_to_gamesir_motor_u8(right_pct);
        let Ok(mut st) = gamesir_rumble_stream().lock() else {
            return Err("GameSir rumble stream lock poisoned".into());
        };
        let now = Instant::now();
        if left == 0 && right == 0 && st.last_sent == (0, 0) && st.session.is_none() {
            return Ok(());
        }
        if st.session.is_none() {
            let can_retry = st
                .last_open_attempt
                .map(|t| now.duration_since(t) >= Duration::from_secs(2))
                .unwrap_or(true);
            if !can_retry {
                return Err("No live GameSir VID 0x3537 HID session".into());
            }
            st.last_open_attempt = Some(now);
            st.session = win_hid::OpenGameSirSession::open_first_live();
        }
        let Some(ref sess) = st.session else {
            return Err("No live GameSir VID 0x3537 HID session".into());
        };
        if st.last_sent == (left, right)
            && (left == 0 && right == 0 || now.duration_since(st.last_sent_at) < Duration::from_millis(160))
        {
            return Ok(());
        }
        match sess.write_report(&gamesir_vibrate_packet(left, right)) {
            Ok(()) => {
                st.last_sent = (left, right);
                st.last_sent_at = now;
                Ok(())
            }
            Err(err) => {
                st.session = None;
                st.last_sent = (0, 0);
                Err(err)
            }
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (left_pct, right_pct);
        Err("GameSir HID rumble requires Windows or Linux".into())
    }
}

/// Drops any cached GameSir continuous rumble handle cleanly (for Eco Mode / app exit).
pub fn close_gamesir_rumble_stream_hid() {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    if let Ok(mut st) = gamesir_rumble_stream().lock() {
        if let Some(ref sess) = st.session {
            let _ = sess.write_report(&gamesir_vibrate_packet(0, 0));
        }
        st.session = None;
        st.last_sent = (0, 0);
    }
}

/// Fires a timed dual-motor pulse over GameSir `0xFFF0` HID (used by Rumble Test, Soundboard,
/// and Vibration Patterns when a GameSir controller is active outside XInput).
pub fn pulse_gamesir_rumble_hid(
    left_pct: u8,
    right_pct: u8,
    duration_ms: u32,
) -> Result<String, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        return Err(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        let left = pct_to_gamesir_motor_u8(left_pct);
        let right = pct_to_gamesir_motor_u8(right_pct);
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Err("No GameSir VID 0x3537 controller connected on 0xFFF0 HID".into());
        };
        let name = sess.iface.name.clone();
        sess.write_report(&gamesir_vibrate_packet(left, right))?;
        std::thread::sleep(Duration::from_millis(u64::from(duration_ms.clamp(40, 2000))));
        let _ = sess.write_report(&gamesir_vibrate_packet(0, 0));
        Ok(format!(
            "Pulsed {name} via 0xFFF0 HID (L={}%, R={}%, {} ms)",
            left_pct.min(100),
            right_pct.min(100),
            duration_ms.clamp(40, 2000)
        ))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (left_pct, right_pct, duration_ms);
        Err("GameSir HID rumble requires Windows or Linux".into())
    }
}

/// Applies or restores real hardware Eco Battery Saver on any connected GameSir controller via `0xFFF0` HID.
/// - Eco ON: stops live rumble immediately, zeroes onboard grip + trigger motor intensity registers (`0x0020`),
///   steps wireless polling rate down to `250 Hz` (huge savings vs 1000-8000 Hz radio polling), sets fast 5-min
///   idle sleep on models with sleep registers, and disables model-specific LEDs (Cyclone 2 4-zone strips,
///   G7 Pro 8K Home Ring + Dock LED, G7 Pro Dock LED) after snapshotting prior hardware values.
/// - Eco OFF: cleanly restores saved motor intensities, polling rate, sleep timer, and lighting/dock brightness.
pub fn apply_eco_mode_gamesir_hid(
    model_id: ControllerModelId,
    eco_enabled: bool,
) -> Result<String, String> {
    if let Some(app_name) = detect_official_gamesir_app() {
        close_gamesir_rumble_stream_hid();
        return Ok(coexistence_pause_message(app_name));
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        close_gamesir_rumble_stream_hid();
        let Some(sess) = win_hid::OpenGameSirSession::open_first_live() else {
            return Ok(if eco_enabled {
                format!(
                    "Eco Mode ON for {} (motors locked in software; connect via USB/2.4 GHz to step polling to 250 Hz & dim onboard LEDs)",
                    gamesir_model_label(model_id)
                )
            } else {
                format!(
                    "Eco Mode OFF for {} (haptics, polling rate, and lighting unlocked)",
                    gamesir_model_label(model_id)
                )
            });
        };

        let live_model = sess.iface.model_id.unwrap_or(model_id);
        let active_bank = sess
            .transact(
                &gamesir_read_current_profile_packet(),
                gamesir_cmd::READ_CURRENT_PROFILE_ACK,
                160,
            )
            .and_then(|raw| raw.get(2).copied())
            .filter(|&b| (1..=4).contains(&b))
            .unwrap_or(gamesir_bank::P1);

        let motor_len = match live_model {
            ControllerModelId::GamesirG7Pro | ControllerModelId::GamesirG7Se => 4usize,
            _ => 2usize,
        };
        let poll_addr: Option<usize> = match live_model {
            ControllerModelId::GamesirCyclone2
            | ControllerModelId::GamesirG7Pro8k
            | ControllerModelId::GamesirTarantulaPro8k => Some(0x002E),
            ControllerModelId::GamesirG7Pro => Some(0x0030),
            _ => None,
        };

        if eco_enabled {
            let _ = sess.write_report(&gamesir_vibrate_packet(0, 0));

            // Snapshot motors + polling rate from active bank before applying Eco limits
            let bank_head = sess.read_bank_raw(active_bank, 0x0034).ok();
            let saved_motors = bank_head
                .as_ref()
                .map(|raw| raw[0x0020..0x0020 + motor_len].to_vec())
                .unwrap_or_else(|| vec![75u8; motor_len]);
            let saved_report_rate = poll_addr.map(|addr| {
                let prev = bank_head
                    .as_ref()
                    .and_then(|raw| raw.get(addr).copied())
                    .unwrap_or(2);
                (addr, prev)
            });

            // Zero onboard motor intensity registers at 0x0020
            let zero_motors = vec![0u8; motor_len];
            for pkt in gamesir_write_profile_packets(active_bank, 0x0020, &zero_motors) {
                let _ = sess.write_profile_packet_ack(&pkt);
            }

            // Step wireless radio polling down to 250 Hz (code 0) to cut MCU & RF power draw
            if let Some(addr) = poll_addr {
                for pkt in gamesir_write_profile_packets(active_bank, addr, &[0]) {
                    let _ = sess.write_profile_packet_ack(&pkt);
                }
            }

            let mut saved_home_ring: Option<[u8; 2]> = None;
            let mut saved_dock_brightness: Option<u8> = None;
            let mut saved_sleep_minutes: Option<(usize, u8)> = None;
            let mut saved_cyclone_light: Option<GameSirLightProfile> = None;

            match live_model {
                ControllerModelId::GamesirCyclone2 => {
                    if let Ok(raw_light) = sess.read_bank_raw(gamesir_bank::LIGHT, GAMESIR_LIGHT_PROFILE_SIZE) {
                        if let Ok(lp) = decode_gamesir_light_profile(&raw_light) {
                            saved_cyclone_light = Some(lp.clone());
                            let mut eco_lp = lp;
                            for a in &mut eco_lp.animations {
                                a.brightness = 0;
                            }
                            let next = encode_gamesir_light_profile(&eco_lp);
                            let _ = sess.write_bank_diff(gamesir_bank::LIGHT, &next, Some(&raw_light));
                        }
                    }
                    let _ = sess.write_report(&gamesir_light_status_packet(false, 1));
                }
                ControllerModelId::GamesirG7Pro8k => {
                    if let Ok(raw_ring) = sess.read_bank_raw(gamesir_bank::LIGHT, 0x00A4) {
                        saved_home_ring = Some([raw_ring[0x0000], raw_ring[0x0001]]);
                        saved_sleep_minutes = Some((0x00A1, raw_ring[0x00A1]));
                        saved_dock_brightness = Some(raw_ring[0x00A3]);
                    }
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x0000, &[0, 0]) {
                        let _ = sess.write_profile_packet_ack(&pkt);
                    }
                    // Set aggressive 5-minute idle sleep (0x00A1) & dim dock LED (0x00A3)
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x00A1, &[5]) {
                        let _ = sess.write_profile_packet_ack(&pkt);
                    }
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x00A3, &[0]) {
                        let _ = sess.write_profile_packet_ack(&pkt);
                    }
                }
                ControllerModelId::GamesirG7Pro => {
                    if let Ok(raw_dock) = sess.read_bank_raw(gamesir_bank::LIGHT, 0x01FA) {
                        saved_sleep_minutes = Some((0x01F7, raw_dock[0x01F7]));
                        saved_dock_brightness = Some(raw_dock[0x01F9]);
                    }
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x01F7, &[5]) {
                        let _ = sess.write_report(&pkt);
                        std::thread::sleep(Duration::from_millis(6));
                    }
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x01F9, &[0]) {
                        let _ = sess.write_report(&pkt);
                        std::thread::sleep(Duration::from_millis(6));
                    }
                }
                _ => {}
            }

            if let Ok(mut guard) = gamesir_eco_store().lock() {
                *guard = Some(GameSirEcoSnapshot {
                    model_id: live_model,
                    bank: active_bank,
                    saved_motors,
                    saved_report_rate,
                    saved_sleep_minutes,
                    saved_home_ring,
                    saved_dock_brightness,
                    saved_cyclone_light,
                });
            }

            Ok(format!(
                "Eco Mode ON on {} (Bank {active_bank}: motors off, LEDs off, polling stepped to 250 Hz, 5m sleep)",
                sess.iface.name
            ))
        } else {
            let snap = gamesir_eco_store()
                .lock()
                .ok()
                .and_then(|mut g| g.take())
                .filter(|s| s.model_id == live_model);

            let restore_bank = snap.as_ref().map(|s| s.bank).unwrap_or(active_bank);
            let restore_motors = snap
                .as_ref()
                .map(|s| s.saved_motors.clone())
                .filter(|m| !m.is_empty() && m.iter().any(|&v| v > 0))
                .unwrap_or_else(|| vec![75u8; motor_len]);

            for pkt in gamesir_write_profile_packets(restore_bank, 0x0020, &restore_motors) {
                let _ = sess.write_profile_packet_ack(&pkt);
            }

            if let Some((addr, rate)) = snap.as_ref().and_then(|s| s.saved_report_rate) {
                for pkt in gamesir_write_profile_packets(restore_bank, addr, &[rate]) {
                    let _ = sess.write_profile_packet_ack(&pkt);
                }
            }

            if let Some((sleep_addr, sleep_mins)) = snap.as_ref().and_then(|s| s.saved_sleep_minutes) {
                for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, sleep_addr, &[sleep_mins]) {
                    let _ = sess.write_profile_packet_ack(&pkt);
                }
            }

            match live_model {
                ControllerModelId::GamesirCyclone2 => {
                    if let Some(lp) = snap.as_ref().and_then(|s| s.saved_cyclone_light.as_ref()) {
                        let prev = sess.read_bank_raw(gamesir_bank::LIGHT, GAMESIR_LIGHT_PROFILE_SIZE).ok();
                        let next = encode_gamesir_light_profile(lp);
                        let _ = sess.write_bank_diff(gamesir_bank::LIGHT, &next, prev.as_deref());
                    }
                    let _ = sess.write_report(&gamesir_light_status_packet(true, 1));
                }
                ControllerModelId::GamesirG7Pro8k => {
                    let ring = snap
                        .as_ref()
                        .and_then(|s| s.saved_home_ring)
                        .unwrap_or([1, 80]);
                    let dock_bri = snap
                        .as_ref()
                        .and_then(|s| s.saved_dock_brightness)
                        .unwrap_or(80);
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x0000, &ring) {
                        let _ = sess.write_profile_packet_ack(&pkt);
                    }
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x00A3, &[dock_bri]) {
                        let _ = sess.write_profile_packet_ack(&pkt);
                    }
                }
                ControllerModelId::GamesirG7Pro => {
                    let dock_bri = snap
                        .as_ref()
                        .and_then(|s| s.saved_dock_brightness)
                        .unwrap_or(80);
                    for pkt in gamesir_write_profile_packets(gamesir_bank::LIGHT, 0x01F9, &[dock_bri]) {
                        let _ = sess.write_report(&pkt);
                        std::thread::sleep(Duration::from_millis(6));
                    }
                }
                _ => {}
            }

            Ok(format!(
                "Eco Mode OFF on {} (Bank {restore_bank}: motors, polling rate, sleep timer & LEDs restored)",
                sess.iface.name
            ))
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (model_id, eco_enabled);
        Ok("Eco Mode toggled locally".into())
    }
}


fn model_report(raw:&[u8], model:Option<ControllerModelId>)->Option<GameSirLiveState>{
    let mut state=parse_gamesir_state_report(raw)?;
    if model==Some(ControllerModelId::GamesirG7Pro8k) && raw.first()==Some(&0x12) {
        let extra=raw.get(63).copied().unwrap_or_default();
        state.l5=extra&1!=0;
        state.r5=extra&2!=0;
    }
    Some(state)
}

#[cfg(windows)]
pub fn nova_vibration(supernova:bool,levels:Option<[u8;2]>)->Result<[u8;2],String>{
    static BUS:std::sync::Mutex<()>=std::sync::Mutex::new(());
    let _lock=BUS.try_lock().map_err(|_|"Already accessing controller")?;
    if detect_official_gamesir_app().is_some(){return Err("Close GameSir software first".into());}
    if levels.is_some_and(|v|v[0]>100||v[1]>100){return Err("Invalid percentage".into());}
    let mut devices=win_hid::OpenGameSirSession::open_matching(|i|if supernova {
        i.pid==0x103e&&i.usage==0xffa0
    }else{matches!(i.pid,0x100f|0x1098)&&i.usage==0xff7a});
    if devices.len()!=1{return Err("Connect one matching Nova controller. Super Nova requires its 2.4 GHz receiver.".into());}
    let dev=devices.remove(0);
    let exchange=|packet:&[u8],prefix:&[u8]|->Result<Vec<u8>,String>{
        dev.write_report(packet)?;
        let start=std::time::Instant::now();
        while start.elapsed()<std::time::Duration::from_millis(600){
            if let Some(mut d)=dev.read_report_timeout(60){
                if !supernova && d.first()==Some(&0){d.remove(0);}
                if d.starts_with(prefix){return Ok(d);}
            }
        }
        Err("Controller did not acknowledge request".into())
    };
    let actual=if supernova{
        let info=exchange(&[7,3,10,1],&[6])?;
        if info.get(2..5)!=Some(&[10,1,3]){return Err("Receiver is not confirmed as Super Nova".into());}
        let read=||->Result<Vec<u8>,String>{
            let d=exchange(&[7,3,6,2],&[6,9,6,2])?;
            Ok(d.get(4..10).ok_or("Short vibration response")?.to_vec())
        };
        let mut values=read()?;
        if let Some(lr)=levels{
            values[..2].copy_from_slice(&lr);
            let mut pkt=vec![7,9,6,1];pkt.extend(values);
            exchange(&pkt,&[6,4,6,1,0])?;
            exchange(&[7,3,8,3],&[6,4,8,3,0])?;
            values=read()?;
        }
        [values[0],values[1]]
    }else{
        let info=exchange(&[0,1,1,0],&[1])?;
        if info.len()<19||info[1]==0{return Err("Unknown Nova 2 Lite response".into());}
        let frame=|write:u8,left:u8,right:u8|{
            let mut pkt=[0u8;65];
            pkt[1..13].copy_from_slice(&[0x25,1,13,write,left,3*write,0,0,right,3*write,0,0]);
            pkt[13]=pkt[1..13].iter().fold(0u8,|v,b|v.wrapping_add(*b));pkt
        };
        let read=||->Result<[u8;2],String>{
            let d=exchange(&frame(0,0,0),&[0x25,1,13,0])?;
            if d.len()<13{return Err("Short vibration response".into());}
            Ok([d[4],d[8]])
        };
        let mut values=read()?;
        if let Some([l,r])=levels{
            exchange(&frame(1,l,r),&[0x25,1,13,1])?;
            values=read()?;
        }
        values
    };
    if levels.is_some_and(|wanted|wanted!=actual){return Err("Vibration readback differs".into());}
    Ok(actual)
}
