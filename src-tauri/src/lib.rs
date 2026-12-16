mod disconnect_watchdog;
mod discord_rpc;
mod driver_setup;
mod guide_daemon;
mod media_session;
mod desktop;
mod overlay;
mod taskbar;
mod tray;

use std::collections::{BTreeMap, HashSet};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use disconnect_watchdog::{
    DisconnectWatchdogManager, DisconnectWatchdogSnapshot, ExportedDiagnosticReport,
};
use discord_rpc::{DiscordPresenceInput, DiscordRpcManager, DiscordRpcStatus};
use driver_setup::{
    install_vigembus_driver as run_vigembus_install, probe_pc_driver_health,
    repair_bluetooth_and_hidhide as run_bt_hidhide_repair, DriverActionResult, PcDriverHealth,
};
use guide_daemon::{GuideDaemonConfig, GuideDaemonManager};
use media_session::{control_live_media_session, read_live_media_session, LiveMediaSession};
use overlay::{build_overlay_live_snapshot, OverlayConfig, OverlayLiveSnapshot, OverlayManager};
use tauri::{Emitter, Manager};
use tray::{
    hide_popover_to_tray, init_system_tray, refresh_tray_and_taskbar, reveal_popover_if_pending,
    show_full_window, show_quick_tray_popover, TrayController, TrayStatusUpdate,
};
use voltgeist_agent::{recommend_for_prompt_with_standby, AgentResponse};
use voltgeist_community::{
    validate_avatar_bytes, AvatarValidationResult, CommunityActionResult, CommunityFeedResponse,
    CommunityItemComment, CommunityStore, IdentityVaultProfile, PublicChatMessage,
    WorkerHttpResponse,
};
use voltgeist_protocol::discovery::DiscoveryPreset;
use voltgeist_protocol::models::{controller_catalog, make_slot, make_slot_with_link};
use voltgeist_protocol::{
    add_custom_game_exe, add_custom_game_folder, build_d10_hardware_insights,
    cache_and_read_artwork_data_uri, check_github_updates, cleanup_previous_exe_backup,
    compile_studio_packets, crc8, create_backup_snapshot, decode_vgc1_code,
    download_and_install_update, encode_curves_payload, encode_motor_payload, encode_vgc1_code,
    gamesir_device_from_vid_pid, gamesir_model_has_battery,
    get_artwork_cache_stats as protocol_artwork_cache_stats, get_gamedb_status,
    inspect_descriptor_bits, launch_game_entry, list_backups, list_cached_game_icons,
    load_cached_games_fast, pick_daily_game, prefetch_artwork_urls, probe_screen_com_ports,
    process_stick_sample, resolve_game_art_pool as protocol_resolve_game_art_pool,
    resolve_steam_store_art, restore_backup, save_backup, save_gamedb_config, scan_installed_games,
    search_all_game_databases, search_and_add_game_match, sync_launchbox_metadata_db,
    today_iso_date, validate_safe_write, verify_read_back_unlock, AnalogStudioChannel, AppState,
    ApplyConfigReport, ArtworkCacheStats, ConnectionMode, ControllerCatalogEntry,
    ControllerModelId, CurveChannel, D10HardwareInsights, DailyGamePick, DescriptorBitField,
    DiscoveryReport, GameArtPool, GameDbProviderConfig, GameDbSearchResult, GameDbStatus,
    GameEntry, GameSirFullApplyPayload,
    GameSirGameProfile, GameSirHomeRingConfig, GameSirLightProfile, MenuKind, MotorSettings, Op,
    Packet, PlayerSlot, ProtocolSelfTestReport, ReadBackVerification, ResolvedGameArt,
    ScreenComProbeResult, ScreenUploadReport, SettingsBackupSnapshot, StickEvalOutput,
    StudioApplyPayload, UpdateCheckResult, UpdateInstallResult, UpdateRelease, CURRENT_APP_VERSION,
    STICK_MAX_PROGRESS, TRIGGER_MAX_PROGRESS,
};
use voltgeist_haptics::{
    builtin_vibration_patterns, compute_haptics_telemetry, export_x20hap_json, import_x20hap_json,
    sample_screen_ambient_rgb, trigger_soundboard_haptic as haptics_trigger_soundboard,
    AmbientRgbSample, HapticsConfig, HapticsProfileExport, HapticsTelemetrySnapshot,
    SoundboardPreset, SoundboardResult, VibrationPattern, WasapiHapticsRuntime,
    WasapiLoopbackStatus,
};
use voltgeist_pcmode::{
    detect_currently_playing_game as pcmode_detect_currently_playing_game, ForegroundGameMatch,
    MacroRunner, MacroStep, MacroTickOutput, PcMacroOptions, PcModeConfig, PcModeEngine,
    PcModeRuntime, PcModeRuntimeStatus, PcModeStatusReport, VirtualControllerFrame,
};
use voltgeist_transport::{
    apply_eco_mode_ble, apply_eco_mode_gamesir_hid, apply_gamesir_advanced_hid,
    apply_gamesir_full_hid, apply_gamesir_rgb_fast_hid, apply_gamesir_studio_hid,
    apply_lighting_fast_ble, apply_studio_ble_transaction, apply_x10_studio_ble,
    build_discovery_probe_sequence, cached_ble_telemetry, cached_gamesir_telemetry,
    cached_x10_telemetry, clear_cached_ble_telemetry, clear_cached_gamesir_telemetry,
    clear_cached_x10_telemetry, close_gamesir_rumble_stream_hid, detect_official_gamesir_app,
    enumerate_gamesir_passive, enumerate_pnp_instance_ids,
    gamesir_calibration_hid, gamesir_rumble_test_hid,
    gamesir_switch_profile_hid, match_os_battery_for_model, poll_gamesir_telemetry_fast,
    poll_keylinker_battery_fast, poll_x10_battery_fast, poll_xinput_slot, probe_d10_winusb,
    probe_gamesir_hid, probe_screen_com_ports_live,
    publish_live_screen_rgb, pulse_d10_winusb_rumble, pulse_gamesir_rumble_hid,
    pulse_xinput_rumble, read_controller_lighting_ble, read_controller_macros_ble,
    read_gamesir_bank_hid, read_gamesir_home_ring_hid, read_gamesir_lighting_hid,
    read_os_bluetooth_controller_batteries, read_x10_snapshot_ble,
    scan_live_hardware as transport_scan_live_hardware,
    scan_live_hardware_fast, start_rgb_effect_stream_ble, stop_rgb_effect_stream_ble,
    transmit_ble_keylinker_packets, upload_animation_to_x20_pro_screen,
    upload_still_to_x20_pro_screen, write_gamesir_bank_hid, write_gamesir_home_ring_hid,
    write_gamesir_lighting_hid, x10_factory_reset_ble, x10_motor_test_ble, BleGattTransferReport,
    ControllerLightingReadout, ControllerMacrosReadout, D10WinUsbProbeReport,
    FastLightingApplyReport, GameSirHidApplyReport, GameSirHidProbeReport, LiveHardwareReport,
    ReadMacroSlot, ReadMacroStep, RgbEffectStreamConfig, TesterDiagnosticsEngine,
    TesterMetricsReport, X10KrlySnapshot, XInputSnapshot,
};

struct AppStore {
    state: Arc<Mutex<AppState>>,
    last_hw_sig: Arc<Mutex<String>>,
    dismissed_hw_sig: Arc<Mutex<Option<String>>>,
    roll_offset: Arc<Mutex<u32>>,
    unlocked_generic_slots: Arc<Mutex<HashSet<u8>>>,
    last_backup: Arc<Mutex<Option<SettingsBackupSnapshot>>>,
    pc_mode_engine: Arc<Mutex<PcModeEngine>>,
    pc_mode_runtime: Arc<Mutex<PcModeRuntime>>,
    wasapi_runtime: Arc<Mutex<WasapiHapticsRuntime>>,
    diagnostics: Arc<Mutex<[TesterDiagnosticsEngine; 4]>>,
    community: Arc<Mutex<CommunityStore>>,
    discord_rpc: Arc<DiscordRpcManager>,
    tray_controller: Arc<TrayController>,
    guide_daemon: Arc<GuideDaemonManager>,
    disconnect_watchdog: Arc<DisconnectWatchdogManager>,
    overlay: Arc<OverlayManager>,
}

#[cfg(target_os = "windows")]
fn register_windows_app_user_model_id() {
    #[link(name = "shell32")]
    extern "system" {
        fn SetCurrentProcessExplicitAppUserModelID(app_id: *const u16) -> i32;
    }
    let wide: Vec<u16> = "com.x20ctl.app"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(wide.as_ptr());
    }
}

#[cfg(target_os = "windows")]
mod win_frameless_apps {
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct NccalcsizeParams {
        rgrc: [Rect; 3],
        lppos: *mut c_void,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    const WM_NCDESTROY: u32 = 0x0082;
    const WM_NCCALCSIZE: u32 = 0x0083;
    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const SUBCLASS_ID: usize = 0x5832_3043; // "X20C"

    #[link(name = "user32")]
    extern "system" {
        fn IsZoomed(hwnd: *mut c_void) -> i32;
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmonitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
    }

    #[link(name = "comctl32")]
    extern "system" {
        fn SetWindowSubclass(
            hwnd: *mut c_void,
            pfn_subclass: unsafe extern "system" fn(
                *mut c_void,
                u32,
                usize,
                isize,
                usize,
                usize,
            ) -> isize,
            u_id_subclass: usize,
            dw_ref_data: usize,
        ) -> i32;
        fn RemoveWindowSubclass(
            hwnd: *mut c_void,
            pfn_subclass: unsafe extern "system" fn(
                *mut c_void,
                u32,
                usize,
                isize,
                usize,
                usize,
            ) -> isize,
            u_id_subclass: usize,
        ) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, u_msg: u32, w_param: usize, l_param: isize) -> isize;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *const c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    unsafe extern "system" fn frameless_subclass_proc(
        hwnd: *mut c_void,
        msg: u32,
        w_param: usize,
        l_param: isize,
        id_subclass: usize,
        _ref_data: usize,
    ) -> isize {
        if msg == WM_NCCALCSIZE && w_param != 0 && l_param != 0 {
            if IsZoomed(hwnd) != 0 {
                let params = &mut *(l_param as *mut NccalcsizeParams);
                let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                if !mon.is_null() {
                    let mut mi = MonitorInfo {
                        cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                        rc_monitor: Rect::default(),
                        rc_work: Rect::default(),
                        dw_flags: 0,
                    };
                    if GetMonitorInfoW(mon, &mut mi) != 0 {
                        params.rgrc[0] = mi.rc_work;
                    }
                }
            }
            return 0;
        }
        if msg == WM_NCDESTROY {
            let _ = RemoveWindowSubclass(hwnd, frameless_subclass_proc, id_subclass);
        }
        DefSubclassProc(hwnd, msg, w_param, l_param)
    }

    pub unsafe fn install(raw: *mut c_void) {
        let _ = SetWindowSubclass(raw, frameless_subclass_proc, SUBCLASS_ID, 0);
        // DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2
        let round_pref: u32 = 2;
        let _ = DwmSetWindowAttribute(
            raw,
            33,
            (&round_pref as *const u32).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
        );
    }
}

#[cfg(target_os = "windows")]
fn ensure_windows_app_window(window: &tauri::WebviewWindow) {
    let _ = window.set_skip_taskbar(false);
    let _ = window.set_title("Voltgeist");
    if let Ok(hwnd) = window.hwnd() {
        #[link(name = "user32")]
        extern "system" {
            fn GetWindowLongPtrW(hwnd: *mut std::ffi::c_void, index: i32) -> isize;
            fn SetWindowLongPtrW(hwnd: *mut std::ffi::c_void, index: i32, new_long: isize) -> isize;
            fn SetWindowPos(
                hwnd: *mut std::ffi::c_void,
                insert_after: *mut std::ffi::c_void,
                x: i32,
                y: i32,
                cx: i32,
                cy: i32,
                flags: u32,
            ) -> i32;
        }
        const GWL_STYLE: i32 = -16;
        const GWL_EXSTYLE: i32 = -20;
        const WS_CAPTION: isize = 0x00C0_0000;
        const WS_THICKFRAME: isize = 0x0004_0000;
        const WS_MINIMIZEBOX: isize = 0x0002_0000;
        const WS_MAXIMIZEBOX: isize = 0x0001_0000;
        const WS_SYSMENU: isize = 0x0008_0000;
        const WS_EX_APPWINDOW: isize = 0x0004_0000;
        const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_FRAMECHANGED: u32 = 0x0020;

        unsafe {
            let raw = hwnd.0 as *mut std::ffi::c_void;
            // Install WM_NCCALCSIZE subclass BEFORE adding WS_CAPTION so native chrome never flashes,
            // while Windows 11 Task Manager classifies Voltgeist under "Apps" instead of Background processes.
            win_frameless_apps::install(raw);
            let style = GetWindowLongPtrW(raw, GWL_STYLE);
            let next_style =
                style | WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU;
            if next_style != style {
                SetWindowLongPtrW(raw, GWL_STYLE, next_style);
            }
            let ex_style = GetWindowLongPtrW(raw, GWL_EXSTYLE);
            let next_ex = (ex_style | WS_EX_APPWINDOW) & !WS_EX_TOOLWINDOW;
            if next_ex != ex_style {
                SetWindowLongPtrW(raw, GWL_EXSTYLE, next_ex);
            }
            SetWindowPos(
                raw,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
            );
        }
    }
}

/// Raises the main window above all normal windows and claims foreground input focus on Windows
/// using AttachThreadInput + temporary TOPMOST pulse so cold launch and tray wake never open behind other apps.
pub(crate) fn force_window_foreground(window: &tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = window.hwnd() {
        #[link(name = "user32")]
        extern "system" {
            fn GetForegroundWindow() -> *mut std::ffi::c_void;
            fn GetWindowThreadProcessId(hwnd: *mut std::ffi::c_void, process_id: *mut u32) -> u32;
            fn AttachThreadInput(id_attach: u32, id_attach_to: u32, attach: i32) -> i32;
            fn BringWindowToTop(hwnd: *mut std::ffi::c_void) -> i32;
            fn SetForegroundWindow(hwnd: *mut std::ffi::c_void) -> i32;
            fn SetActiveWindow(hwnd: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
            fn AllowSetForegroundWindow(process_id: u32) -> i32;
            fn SetWindowPos(
                hwnd: *mut std::ffi::c_void,
                insert_after: *mut std::ffi::c_void,
                x: i32,
                y: i32,
                cx: i32,
                cy: i32,
                flags: u32,
            ) -> i32;
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentThreadId() -> u32;
        }
        const HWND_TOPMOST: isize = -1;
        const HWND_NOTOPMOST: isize = -2;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_SHOWWINDOW: u32 = 0x0040;
        const ASFW_ANY: u32 = 0xFFFF_FFFF;

        unsafe {
            let raw = hwnd.0 as *mut std::ffi::c_void;
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let fg = GetForegroundWindow();
            let fg_tid = if !fg.is_null() {
                GetWindowThreadProcessId(fg, std::ptr::null_mut())
            } else {
                0
            };
            let cur_tid = GetCurrentThreadId();
            let attached = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, 1) != 0;

            SetWindowPos(
                raw,
                HWND_TOPMOST as *mut std::ffi::c_void,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );
            SetWindowPos(
                raw,
                HWND_NOTOPMOST as *mut std::ffi::c_void,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );
            let _ = BringWindowToTop(raw);
            let _ = SetForegroundWindow(raw);
            let _ = SetActiveWindow(raw);

            if attached {
                let _ = AttachThreadInput(cur_tid, fg_tid, 0);
            }
        }
    }
    let _ = window.set_focus();
}

fn compute_daily_pick(games: &[GameEntry], roll_offset: u32) -> Option<DailyGamePick> {
    let today = today_iso_date();
    pick_daily_game(games, &today, roll_offset)
}

fn encode_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn build_backup_records(payload: &StudioApplyPayload) -> BTreeMap<String, String> {
    let mut records = BTreeMap::new();
    let ls = CurveChannel::from_ui_percent(
        payload.left_stick.inner_deadzone,
        payload.left_stick.outer_full,
        payload.left_stick.p1x,
        payload.left_stick.p1y,
        payload.left_stick.p2x,
        payload.left_stick.p2y,
        payload.invert_y,
        payload.swap_sticks,
        STICK_MAX_PROGRESS,
    );
    let rs = CurveChannel::from_ui_percent(
        payload.right_stick.inner_deadzone,
        payload.right_stick.outer_full,
        payload.right_stick.p1x,
        payload.right_stick.p1y,
        payload.right_stick.p2x,
        payload.right_stick.p2y,
        payload.invert_y,
        payload.swap_sticks,
        STICK_MAX_PROGRESS,
    );
    if let Ok(sticks_raw) = encode_curves_payload(&[ls, rs]) {
        records.insert("stick".into(), encode_hex(&sticks_raw));
    }

    let lt = CurveChannel::from_ui_percent(
        payload.left_trigger.inner_deadzone,
        payload.left_trigger.outer_full,
        payload.left_trigger.p1x,
        payload.left_trigger.p1y,
        payload.left_trigger.p2x,
        payload.left_trigger.p2y,
        false,
        false,
        TRIGGER_MAX_PROGRESS,
    );
    let rt = CurveChannel::from_ui_percent(
        payload.right_trigger.inner_deadzone,
        payload.right_trigger.outer_full,
        payload.right_trigger.p1x,
        payload.right_trigger.p1y,
        payload.right_trigger.p2x,
        payload.right_trigger.p2y,
        false,
        false,
        TRIGGER_MAX_PROGRESS,
    );
    if let Ok(trigs_raw) = encode_curves_payload(&[lt, rt]) {
        records.insert("trigger".into(), encode_hex(&trigs_raw));
    }

    let motor = MotorSettings::from_percents(
        payload.left_grip_pct,
        payload.right_grip_pct,
        payload.left_trigger_pct,
        payload.right_trigger_pct,
        payload.master_intensity_pct,
        Some(10),
    );
    records.insert("motor".into(), encode_hex(&encode_motor_payload(&motor)));
    records
}

fn hardware_signature(hw: &LiveHardwareReport) -> String {
    let mut usb: Vec<String> = hw
        .usb_links
        .iter()
        .map(|u| u.instance_id.to_ascii_uppercase())
        .collect();
    usb.sort();
    let xi: Vec<String> = hw
        .xinput_slots
        .iter()
        .filter(|x| x.connected)
        .map(|x| x.slot_index.to_string())
        .collect();
    let mut ble: Vec<String> = hw
        .ble_devices
        .iter()
        .filter(|b| b.present)
        .map(|b| format!("{}@{}", b.address, b.name))
        .collect();
    ble.sort();
    format!("usb:[{}]|xi:[{}]|ble:[{}]", usb.join(","), xi.join(","), ble.join(","))
}

fn slot_state_signature(state: &AppState) -> String {
    let slots = state
        .slots
        .iter()
        .map(|s| {
            format!(
                "{}:{:?}:{}:{}:{:?}:{}:{}:{:?}:{}:{}",
                s.slot_index,
                s.model_id,
                s.display_name,
                s.connected,
                s.connection,
                s.transport_label,
                s.polling_hz,
                s.battery_pct,
                s.battery_label,
                s.firmware
            )
        })
        .collect::<Vec<_>>()
        .join("|");
    format!("active:{}|{}", state.active_slot, slots)
}

/// Builds an honest boot state: scans real live hardware and locally installed games only.
/// Zero fake controllers, zero fabricated battery percentages, and zero placeholder states.
fn detect_live_slots() -> Vec<PlayerSlot> {
    let hw = scan_live_hardware_fast();
    build_slots_from_report(&hw)
}

fn pro_ble_name(name: &str) -> bool {
    let compact: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
    let lower = compact.to_ascii_lowercase();
    lower.contains("x20pro") || lower.contains("xpert2")
}

fn build_slots_from_report(hw: &LiveHardwareReport) -> Vec<PlayerSlot> {
    let mut slots = Vec::new();
    let gamesir_inferred: Option<(ControllerModelId, u16)> = hw.usb_links.iter().find_map(|u| {
        let up = u.instance_id.to_ascii_uppercase();
        if !up.contains("VID_3537") {
            return None;
        }
        let pid_pos = up.find("PID_")?;
        let pid_hex = up.get(pid_pos + 4..pid_pos + 8)?;
        let pid = u16::from_str_radix(pid_hex, 16).ok()?;
        gamesir_device_from_vid_pid(0x3537, pid).map(|d| (d.model_id, d.max_polling_hz))
    });

    let eight = voltgeist_transport::eightbitdo_hid::single_xinput_candidate(hw.usb_links.iter().map(|u|u.instance_id.as_str()), hw.xinput_slots.iter().filter(|x|x.connected).count());
    // A USB device list cannot establish which of several XInput players owns it.
    let ambiguous = hw.xinput_slots.iter().filter(|s| s.connected).count() > 1
        || hw.usb_links.len() > 1;
    let inferred_model = if ambiguous {
        ControllerModelId::GenericXinput
    } else if let Some(model) = eight {
        model
    } else if let Some((gs, _)) = gamesir_inferred {
        gs
    } else if hw.usb_links.iter().any(|u| {
        let up = u.instance_id.to_ascii_uppercase();
        up.contains("VID_413D&PID_2131") || (up.contains("VID_EEEF") && up.contains("PID_268A"))
    }) {
        ControllerModelId::X20Pro
    } else if hw
        .usb_links
        .iter()
        .any(|u| {
            let up = u.instance_id.to_ascii_uppercase();
            up.contains("D10") || up.contains("2345&PID_E062") || up.contains("2133")
        })
    {
        ControllerModelId::D10
    } else if hw
        .ble_devices
        .iter()
        .any(|b| pro_ble_name(&b.name))
    {
        ControllerModelId::X20Pro
    } else if hw
        .ble_devices
        .iter()
        .any(|b| {
            let low = b.name.to_ascii_lowercase();
            low.contains("x20") && !low.contains("pro")
        })
    {
        ControllerModelId::X20
    } else if hw
        .ble_devices
        .iter()
        .any(|b| {
            b.name.to_ascii_lowercase().contains("x10")
                || b.config_service_uuid.eq_ignore_ascii_case("0000ff00-0000-1000-8000-00805f9b34fb")
        })
    {
        ControllerModelId::X10
    } else {
        // Never fabricate EasySMX X20 for standard Xbox 360 / generic USB XInput controllers.
        ControllerModelId::GenericXinput
    };

    let inferred_conn = if inferred_model.is_eightbitdo() {
        ConnectionMode::VirtualBridge
    } else if hw
        .usb_links
        .iter()
        .any(|u| u.instance_id.to_ascii_uppercase().contains("VID_413D&PID_2131"))
    {
        ConnectionMode::Dongle24G
    } else if !hw.ble_devices.is_empty() && !hw.xinput_slots.iter().any(|x| x.connected) {
        ConnectionMode::BluetoothBle
    } else if hw
        .usb_links
        .iter()
        .any(|u| matches!(u.kind, voltgeist_transport::UsbLinkKind::UsbOrDongle24G))
    {
        ConnectionMode::Dongle24G
    } else {
        ConnectionMode::UsbWired
    };

    for x in &hw.xinput_slots {
        if x.connected {
            // x.slot_index is ALREADY 1-based (1..=4) in XInputSnapshot!
            let slot_idx = x.slot_index.clamp(1, 4);
            let mut slot = make_slot_with_link(
                slot_idx,
                inferred_model,
                None,
                inferred_conn,
                true,
                x.battery_pct,
                None,
            );
            slot.polling_hz = if ambiguous || inferred_model.is_eightbitdo() {
                0
            } else if let Some((_, gs_hz)) = gamesir_inferred {
                gs_hz
            } else if inferred_conn == ConnectionMode::Dongle24G {
                1000
            } else {
                500
            };
            slots.push(slot);
        }
    }

    // If a GameSir VID 0x3537 controller is live over USB/HID/GIP without XInput enumeration yet,
    // still expose it on Slot 1 so Discord Rich Presence and Studio recognize it immediately.
    if slots.is_empty() {
        if let Some((gs_model, gs_hz)) = gamesir_inferred {
            let mut slot = make_slot_with_link(
                1,
                gs_model,
                None,
                inferred_conn,
                true,
                None,
                None,
            );
            slot.polling_hz = gs_hz;
            slot.transport_label = "GameSir 0xFFF0 HID".into();
            slots.push(slot);
        }
    }

    // If X20 Pro is booted directly into White Flash Mode (VID_EEEF&PID_268A) with no XInput
    // interface active, expose Slot 1 as X20 Pro so the 160x80 Screen Director is immediately reachable.
    let white_flash_present = hw.usb_links.iter().any(|u| {
        let up = u.instance_id.to_ascii_uppercase();
        up.contains("VID_EEEF") && up.contains("PID_268A")
    });
    if slots.is_empty() && white_flash_present {
        let mut slot = make_slot_with_link(
            1,
            ControllerModelId::X20Pro,
            None,
            ConnectionMode::UsbWired,
            true,
            None,
            None,
        );
        slot.polling_hz = 0;
        slot.transport_label = "USB White Flash Mode (160x80 LCD)".into();
        slots.push(slot);
    }

    // Only expose a BLE-only slot if a live advertising BLE peripheral is actively present right now
    let live_ble_present = hw.ble_devices.iter().any(|b| b.present);
    if slots.is_empty() && live_ble_present {
        let mut slot = make_slot_with_link(
            1,
            inferred_model,
            None,
            ConnectionMode::BluetoothBle,
            true,
            None,
            None,
        );
        slot.polling_hz = 250;
        slots.push(slot);
    }
    slots
}

fn default_app_state() -> AppState {
    cleanup_previous_exe_backup();
    let slots = detect_live_slots();
    let active_slot = slots.first().map(|s| s.slot_index).unwrap_or(0);
    // Load cached games instantaneously (<2ms) so the window opens immediately in foreground;
    // setup() refreshes the full installed game library asynchronously right after boot.
    let games = load_cached_games_fast();
    let daily_pick = compute_daily_pick(&games, 0);

    AppState {
        slots,
        active_slot,
        games,
        daily_pick,
        catalog_game_count: get_gamedb_status().total_known_games,
        demo_scenario: "LIVE INPUT".into(),
        protocol_verified: true,
        milestone: "V0.029".into(),
    }
}

#[tauri::command]
fn get_app_state(store: tauri::State<'_, AppStore>) -> AppState {
    store.state.lock().expect("state lock").clone()
}

#[tauri::command]
fn get_controller_catalog() -> Vec<ControllerCatalogEntry> {
    controller_catalog()
}

#[tauri::command]
fn get_discovery_presets() -> Vec<DiscoveryPreset> {
    DiscoveryReport::builtin_presets()
}

#[tauri::command]
fn get_d10_hardware_insights() -> D10HardwareInsights {
    build_d10_hardware_insights()
}

#[tauri::command]
fn select_slot(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<AppState, String> {
    let snapshot = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        if !state.slots.iter().any(|s| s.slot_index == slot_index) {
            return Err(format!("slot P{slot_index} is empty"));
        }
        state.active_slot = slot_index;
        state.clone()
    };
    store.discord_rpc.notify_state_changed();
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
fn add_controller_to_slot(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    slot_index: Option<u8>,
    model_id: ControllerModelId,
    nickname: Option<String>,
    connection: ConnectionMode,
) -> Result<AppState, String> {
    let snapshot = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        let target_index = match slot_index {
            Some(idx) if (1..=4).contains(&idx) => idx,
            _ => (1..=4u8)
                .find(|idx| !state.slots.iter().any(|s| s.slot_index == *idx))
                .ok_or_else(|| "All 4 player slots (P1-P4) are currently full".to_string())?,
        };

        #[cfg(windows)]
        voltgeist_transport::windows_gamepad::bind(target_index,None)?;
        let _ = voltgeist_transport::x01::bind(target_index, None);
        let connection = if model_id == ControllerModelId::X01 {ConnectionMode::UsbWired} else {connection};
        let slot: PlayerSlot = make_slot(target_index, model_id, nickname, connection);
        state.slots.retain(|s| s.slot_index != target_index);
        state.slots.push(slot);
        state.slots.sort_by_key(|s| s.slot_index);
        state.active_slot = target_index;
        state.clone()
    };
    if let Ok(mut dismissed) = store.dismissed_hw_sig.lock() {
        *dismissed = None;
    }
    store.discord_rpc.notify_state_changed();
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
fn remove_slot(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<AppState, String> {
    let (was_active, now_empty, snapshot) = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        let was_active = state.active_slot == slot_index;
        #[cfg(windows)]
        voltgeist_transport::windows_gamepad::bind(slot_index,None)?;
        let _ = voltgeist_transport::x01::bind(slot_index,None);
        state.slots.retain(|s| s.slot_index != slot_index);
        if was_active {
            state.active_slot = state.slots.first().map(|s| s.slot_index).unwrap_or(0);
        }
        let now_empty = state.slots.is_empty();
        (was_active, now_empty, state.clone())
    };

    // Always disconnect PC Mode (ViGEmBus virtual gamepad), audio haptics, and RGB streams
    // whenever the active controller or last controller is removed from the list.
    if was_active || now_empty {
        if let Ok(mut rt) = store.pc_mode_runtime.lock() {
            if rt.is_running() {
                let _ = rt.stop();
            }
        }
        if let Ok(mut eng) = store.pc_mode_engine.lock() {
            let mut off_cfg = eng.status_report().config;
            off_cfg.enabled = false;
            off_cfg.mouse_enabled = false;
            let _ = eng.set_config(off_cfg);
        }
        if let Ok(mut w) = store.wasapi_runtime.lock() {
            let _ = w.stop();
        }
        let _ = voltgeist_transport::set_xinput_rumble_continuous(slot_index.clamp(1, 4), 0, 0);
        let _ = stop_rgb_effect_stream_ble();
        let _ = app.emit("pc-mode-auto-disconnected", serde_json::json!({ "slot_index": slot_index }));
    }

    // Suppress automatic re-adding of the same physical/virtual hardware signature after explicit removal
    // until physical hardware actually changes (unplug/replug or new controller connected).
    let sig_now = hardware_signature(&scan_live_hardware_fast());
    if let Ok(mut last) = store.last_hw_sig.lock() {
        *last = sig_now.clone();
    }
    if let Ok(mut dismissed) = store.dismissed_hw_sig.lock() {
        *dismissed = Some(sig_now);
    }

    store.discord_rpc.notify_state_changed();
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
fn cycle_slot_finish(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<AppState, String> {
    let snapshot = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        let slot = state
            .slots
            .iter_mut()
            .find(|s| s.slot_index == slot_index)
            .ok_or_else(|| format!("slot P{slot_index} not found"))?;
        if slot.available_finishes.len() > 1 {
            let cur = slot
                .available_finishes
                .iter()
                .position(|f| f.id == slot.finish_id)
                .unwrap_or(0);
            let next = &slot.available_finishes[(cur + 1) % slot.available_finishes.len()];
            slot.finish_id = next.id.clone();
            slot.image_path = next.front_image.clone();
            slot.rear_image_path = next.rear_image.clone();
        }
        state.clone()
    };
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
fn set_slot_finish(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    finish_id: String,
) -> Result<AppState, String> {
    let snapshot = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        let slot = state
            .slots
            .iter_mut()
            .find(|s| s.slot_index == slot_index)
            .ok_or_else(|| format!("slot P{slot_index} not found"))?;
        if let Some(found) = slot
            .available_finishes
            .iter()
            .find(|f| f.id.eq_ignore_ascii_case(finish_id.trim()))
            .cloned()
        {
            slot.finish_id = found.id;
            slot.image_path = found.front_image;
            slot.rear_image_path = found.rear_image;
        }
        state.clone()
    };
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
fn cycle_demo_scenario(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<AppState, String> {
    let snapshot = {
        let mut state = store.state.lock().map_err(|e| e.to_string())?;
        let next = match state.demo_scenario.as_str() {
            "LIVE INPUT" => "DEMO: 1 Controller",
            "DEMO: 1 Controller" => "DEMO: 3 Controllers",
            "DEMO: 3 Controllers" => "DEMO: Empty",
            _ => "LIVE INPUT",
        };
        state.demo_scenario = next.to_string();
        state.slots = match next {
            "DEMO: 1 Controller" => vec![make_slot(1, ControllerModelId::X20Pro, None, ConnectionMode::Dongle24G)],
            "DEMO: 3 Controllers" => vec![
                make_slot(1, ControllerModelId::X20Pro, None, ConnectionMode::Dongle24G),
                make_slot(2, ControllerModelId::Dune, None, ConnectionMode::UsbWired),
                make_slot(3, ControllerModelId::D10, None, ConnectionMode::Dongle24G),
            ],
            "DEMO: Empty" => Vec::new(),
            _ => detect_live_slots(),
        };
        state.active_slot = state.slots.first().map(|s| s.slot_index).unwrap_or(0);
        state.clone()
    };
    store.discord_rpc.notify_state_changed();
    let _ = app.emit(
        "app-state-slots-updated",
        serde_json::json!({ "slots": snapshot.slots, "active_slot": snapshot.active_slot }),
    );
    Ok(snapshot)
}

#[tauri::command]
async fn eightbitdo_candidate(slot_index: u8) -> Result<Option<ControllerModelId>, String> {
    #[cfg(target_os="linux")]
    return Ok(voltgeist_transport::linux_pad::device_info(slot_index).and_then(|p|p.model));
    #[cfg(not(target_os="linux"))]
    tauri::async_runtime::spawn_blocking(move || {
        let hw = voltgeist_transport::scan_live_hardware_fast();
        if !hw.xinput_slots.iter().any(|p| p.slot_index == slot_index && p.connected) {
            return None;
        }
        voltgeist_transport::eightbitdo_hid::single_xinput_candidate(
            hw.usb_links.iter().map(|link| link.instance_id.as_str()),
            hw.xinput_slots.iter().filter(|pad| pad.connected).count(),
        )
    })
    .await
    .map_err(|err| err.to_string())
}

#[tauri::command]
async fn eightbitdo_probe() -> Result<Vec<voltgeist_transport::eightbitdo_hid::Interface>,String>{
    tauri::async_runtime::spawn_blocking(voltgeist_transport::eightbitdo_hid::probe).await.map_err(|err| err.to_string())
}

#[tauri::command]
async fn eightbitdo_hid_probe() -> Result<voltgeist_transport::EightBitDoHidProbeReport, String> {
    tauri::async_runtime::spawn_blocking(voltgeist_transport::probe_eightbitdo_hid)
        .await
        .map_err(|e| format!("8BitDo HID probe failed: {e}"))
}

#[tauri::command]
async fn eightbitdo_read_profile(
    model_id: Option<ControllerModelId>,
) -> Result<voltgeist_transport::EightBitDoHidProfileReadout, String> {
    tauri::async_runtime::spawn_blocking(move || {
        voltgeist_transport::read_eightbitdo_profile_hid(model_id)
    })
    .await
    .map_err(|e| format!("8BitDo profile read failed: {e}"))?
}

#[tauri::command]
async fn eightbitdo_ble_profile(model_id:ControllerModelId,patch:Option<voltgeist_protocol::EightBitDoProfilePatch>)->Result<voltgeist_protocol::EightBitDoProfileSummary,String>{
    #[cfg(windows)]
    return voltgeist_transport::eightbitdo_ble::configure(model_id,patch).await;
    #[cfg(not(windows))]
    Err("Bluetooth profiles require Windows".into())
}
#[tauri::command]
async fn eightbitdo_control(model_id:ControllerModelId,action:String,motors:[u8;2])->Result<String,String>{
    tauri::async_runtime::spawn_blocking(move|| voltgeist_transport::eightbitdo_hid::v1_control(model_id,&action,motors)).await.map_err(|e|e.to_string())?
}

#[tauri::command]
fn eightbitdo_preview_profile(model_id:ControllerModelId,patch:voltgeist_protocol::EightBitDoProfilePatch)->Result<voltgeist_protocol::EightBitDoProfileSummary,String>{
    use voltgeist_protocol::eightbitdo::{eightbitdo_native_format_for_model,Profile};
    let fmt=eightbitdo_native_format_for_model(model_id).ok_or("Unsupported profile format")?;
    let mut profile=Profile::decode(fmt,&vec![0;fmt.size()])?;
    profile.apply_patch(&patch)?;
    Ok(Profile::decode(fmt,&profile.encode())?.summary())
}

#[tauri::command]
async fn eightbitdo_write_profile(
    model_id: Option<ControllerModelId>,
    patch: voltgeist_protocol::EightBitDoProfilePatch,
) -> Result<voltgeist_transport::EightBitDoHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        voltgeist_transport::write_eightbitdo_profile_hid(model_id, patch)
    })
    .await
    .map_err(|e| format!("8BitDo profile write failed: {e}"))?
}

#[tauri::command]
async fn eightbitdo_set_led_theme(theme: u8) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        voltgeist_transport::set_eightbitdo_led_theme_hid(theme)
    })
    .await
    .map_err(|e| format!("8BitDo LED theme update failed: {e}"))?
}

#[tauri::command]
async fn toggle_eco_mode(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<AppState, String> {
    let state_arc = Arc::clone(&store.state);
    let wasapi_arc = Arc::clone(&store.wasapi_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let (next_eco, model_id, next_state) = {
            let mut state = state_arc.lock().map_err(|e| e.to_string())?;
            let slot = state
                .slots
                .iter_mut()
                .find(|s| s.slot_index == slot_index)
                .ok_or_else(|| format!("slot P{slot_index} not found"))?;
            slot.eco_mode = !slot.eco_mode;
            (slot.eco_mode, slot.model_id, state.clone())
        };

        if next_eco {
            if let Ok(mut w) = wasapi_arc.lock() {
                let _ = w.stop();
            }
            let _ = voltgeist_transport::set_xinput_rumble_continuous(slot_index.clamp(1, 4), 0, 0);
        }
        // Route hardware Eco Mode strictly by brand so EasySMX BLE and GameSir 0xFFF0 HID stay isolated
        if model_id.is_gamesir() {
            let _ = apply_eco_mode_gamesir_hid(model_id, next_eco);
        } else if !model_id.is_eightbitdo() && !matches!(model_id, ControllerModelId::X01 | ControllerModelId::GenericXinput) {
            let _ = apply_eco_mode_ble(next_eco);
        }

        Ok(next_state)
    })
    .await
    .map_err(|e| format!("Toggle Eco Mode failed: {e}"))?
}

#[tauri::command]
async fn scan_local_games(store: tauri::State<'_, AppStore>) -> Result<AppState, String> {
    let state_arc = Arc::clone(&store.state);
    let offset_arc = Arc::clone(&store.roll_offset);
    tauri::async_runtime::spawn_blocking(move || {
        let games = scan_installed_games(128);
        let offset = *offset_arc.lock().map_err(|e| e.to_string())?;
        let daily_pick = compute_daily_pick(&games, offset);
        let mut state = state_arc.lock().map_err(|e| e.to_string())?;
        state.games = games;
        state.daily_pick = daily_pick;
        Ok(state.clone())
    })
    .await
    .map_err(|e| format!("Game scan task failed: {e}"))?
}

#[tauri::command]
fn roll_daily_game(store: tauri::State<'_, AppStore>) -> Result<AppState, String> {
    let mut offset_guard = store.roll_offset.lock().map_err(|e| e.to_string())?;
    *offset_guard = offset_guard.wrapping_add(1);
    let offset = *offset_guard;
    let mut state = store.state.lock().map_err(|e| e.to_string())?;
    state.daily_pick = compute_daily_pick(&state.games, offset);
    Ok(state.clone())
}

#[tauri::command]
fn match_and_add_game(
    store: tauri::State<'_, AppStore>,
    query: String,
) -> Result<AppState, String> {
    let found = search_and_add_game_match(&query)
        .ok_or_else(|| format!("No close match found for '{query}'"))?;
    let mut state = store.state.lock().map_err(|e| e.to_string())?;
    if !state.games.iter().any(|g| g.title.eq_ignore_ascii_case(&found.title)) {
        state.games.insert(0, found);
    }
    let offset = *store.roll_offset.lock().map_err(|e| e.to_string())?;
    state.daily_pick = compute_daily_pick(&state.games, offset);
    Ok(state.clone())
}

#[tauri::command]
async fn add_custom_game(store: tauri::State<'_, AppStore>, exe_path: String) -> Result<AppState, String> {
    let state_arc = Arc::clone(&store.state);
    let offset_arc = Arc::clone(&store.roll_offset);
    tauri::async_runtime::spawn_blocking(move || {
        add_custom_game_exe(&exe_path)?;
        let games = scan_installed_games(128);
        let offset = *offset_arc.lock().map_err(|e| e.to_string())?;
        let daily_pick = compute_daily_pick(&games, offset);
        let mut state = state_arc.lock().map_err(|e| e.to_string())?;
        state.games = games;
        state.daily_pick = daily_pick;
        Ok(state.clone())
    })
    .await
    .map_err(|e| format!("Add game task failed: {e}"))?
}

#[tauri::command]
async fn add_custom_folder(
    store: tauri::State<'_, AppStore>,
    folder_path: String,
) -> Result<AppState, String> {
    let state_arc = Arc::clone(&store.state);
    let offset_arc = Arc::clone(&store.roll_offset);
    tauri::async_runtime::spawn_blocking(move || {
        add_custom_game_folder(&folder_path)?;
        let games = scan_installed_games(128);
        let offset = *offset_arc.lock().map_err(|e| e.to_string())?;
        let daily_pick = compute_daily_pick(&games, offset);
        let mut state = state_arc.lock().map_err(|e| e.to_string())?;
        state.games = games;
        state.daily_pick = daily_pick;
        Ok(state.clone())
    })
    .await
    .map_err(|e| format!("Add folder task failed: {e}"))?
}

#[tauri::command]
async fn launch_game(
    store: tauri::State<'_, AppStore>,
    launch_uri: String,
    install_dir: Option<String>,
) -> Result<String, String> {
    let trimmed = launch_uri.trim().to_string();
    // Resolve against scanned games so passing a game ID, stale URI, or exe path all launch cleanly
    let (resolved_uri, resolved_dir) = store
        .state
        .lock()
        .ok()
        .and_then(|st| {
            st.games
                .iter()
                .find(|g| {
                    g.id == trimmed
                        || g.launch_uri.eq_ignore_ascii_case(&trimmed)
                        || g.exe_path
                            .as_deref()
                            .is_some_and(|e| e.eq_ignore_ascii_case(&trimmed))
                })
                .map(|g| {
                    let uri = if !g.launch_uri.trim().is_empty() {
                        g.launch_uri.clone()
                    } else if let Some(exe) = g.exe_path.clone().filter(|e| !e.trim().is_empty()) {
                        exe
                    } else {
                        trimmed.clone()
                    };
                    let dir = if !g.install_dir.trim().is_empty() {
                        Some(g.install_dir.clone())
                    } else {
                        install_dir.clone()
                    };
                    (uri, dir)
                })
        })
        .unwrap_or_else(|| (trimmed, install_dir));

    tauri::async_runtime::spawn_blocking(move || {
        launch_game_entry(&resolved_uri, resolved_dir.as_deref())
    })
    .await
    .map_err(|e| format!("Launch task failed: {e}"))?
}

fn reconcile_live_hardware_slots(
    state: &mut AppState,
    hw: &LiveHardwareReport,
    hw_changed: bool,
) -> bool {
    let before_sig = slot_state_signature(state);
    let detected = build_slots_from_report(hw);

    if state.slots.is_empty() && !detected.is_empty() {
        state.slots = detected;
        state.active_slot = state.slots.first().map(|s| s.slot_index).unwrap_or(0);
        return slot_state_signature(state) != before_sig;
    }

    // Add newly plugged-in physical slots; when physical hardware topology actually changed
    // (e.g. user unplugged EasySMX X20 and plugged in a GameSir pad on XInput P1), swap the slot's
    // controller model automatically and focus it so Discord Rich Presence switches right away.
    // When physical hardware did NOT change, NEVER overwrite a user's manual picker selection.
    for live in &detected {
        if let Some(existing) = state.slots.iter_mut().find(|s| s.slot_index == live.slot_index) {
            #[cfg(windows)]
            if voltgeist_transport::windows_gamepad::bound(existing.slot_index){continue}
            if hw_changed && existing.model_id != live.model_id && existing.model_id != ControllerModelId::X01
                && live.model_id != ControllerModelId::GenericXinput {
                let preserve_eco = existing.eco_mode;
                let strong_swap = live.model_id.is_gamesir() || live.model_id.is_eightbitdo()
                    || existing.model_id.is_gamesir()
                    || matches!(
                        live.model_id,
                        ControllerModelId::X20Pro | ControllerModelId::D10 | ControllerModelId::X10
                    )
                    || !existing.connected;
                if strong_swap {
                    *existing = live.clone();
                    existing.eco_mode = preserve_eco;
                    state.active_slot = live.slot_index;
                }
            }
        } else {
            state.slots.push(live.clone());
            if hw_changed {
                state.active_slot = live.slot_index;
            }
        }
    }
    state.slots.sort_by_key(|s| s.slot_index);

    // Passive zero-I/O GameSir HID enumeration so routine slot sync never sends 0xF2 heartbeats
    // or steals packets during gameplay or while GameSir Nexus / Connect is open.
    let gs_passive_opt = if state.slots.iter().any(|s| s.model_id.is_gamesir()) {
        enumerate_gamesir_passive()
    } else {
        None
    };
    let gs_official_app = if gs_passive_opt.is_some() {
        detect_official_gamesir_app()
    } else {
        None
    };
    let eb_probe_opt = if state.slots.iter().any(|s| s.model_id.is_eightbitdo()) {
        Some(voltgeist_transport::probe_eightbitdo_hid())
    } else {
        None
    };
    // < 2 ms native Win32 DEVPKEY_Bluetooth_Battery / Linux sysfs power_supply reader
    // Covers Bluetooth-connected EasySMX (X20, X15, X05 Pro, D10, X10, Dune), GameSir BT, 8BitDo BT, Xbox Series X, DualSense
    let os_bt_batteries = read_os_bluetooth_controller_batteries();

    for slot in &mut state.slots {
        #[cfg(windows)]
        if let Some(reading)=voltgeist_transport::windows_gamepad::sample(slot.slot_index){
            slot.connected=reading.connected;
            slot.transport_label=if reading.connected {"Windows Gaming Input"}else{"Reconnect in Input check"}.into();
            slot.battery_pct=None;
            slot.battery_label="Unavailable".into();
            continue;
        }
        if cfg!(windows) && slot.model_id == ControllerModelId::X01 {
            slot.connected=voltgeist_transport::x01::snapshot(slot.slot_index).is_some();
            slot.battery_pct=None;
            slot.battery_label="Wired".into();
            slot.transport_label=if slot.connected {"USB · XUSB".into()}else{"Select wired input in Studio".into()};
            continue;
        }
        let xi_snap = hw
            .xinput_slots
            .iter()
            .find(|x| x.slot_index == slot.slot_index && x.connected);
        let xi_connected = xi_snap.is_some();
        // NEVER infer connected=true from stale offline Windows PnP ghosts; require live advertisement!
        let ble_connected = slot.model_id != ControllerModelId::X01 && !slot.model_id.is_eightbitdo() && !slot.model_id.is_gamesir() && hw.ble_devices.iter().any(|b| b.present);
        let gs_connected = slot.model_id.is_gamesir()
            && gs_passive_opt
                .as_ref()
                .is_some_and(|(model, _, _, _)| *model == Some(slot.model_id));
        let eb_connected = slot.model_id.is_eightbitdo()
            && eb_probe_opt.as_ref().is_some_and(|p| p.connected && p.model_id == Some(slot.model_id));
        let white_flash_connected = slot.model_id == ControllerModelId::X20Pro
            && hw.usb_links.iter().any(|u| {
                let up = u.instance_id.to_ascii_uppercase();
                up.contains("VID_EEEF") && up.contains("PID_268A")
            });
        let connected = xi_connected || ble_connected || gs_connected || eb_connected || white_flash_connected;
        slot.connected = connected;
        slot.transport_label = if !connected {
            "Not detected".into()
        } else if white_flash_connected && !xi_connected {
            "USB White Flash Mode (160x80 LCD)".into()
        } else if eb_connected && eb_probe_opt.as_ref().is_some_and(|p| p.native_supported) {
            if cfg!(target_os = "linux") {
                format!("8BitDo Native HID · Linux P{}", slot.slot_index)
            } else {
                format!("8BitDo Native HID · P{}", slot.slot_index)
            }
        } else if cfg!(target_os="linux") && xi_connected {
            format!("Linux evdev P{}",slot.slot_index)
        } else if slot.model_id.is_eightbitdo() {
            format!("XInput P{} · PC Mode", slot.slot_index)
        } else if gs_connected {
            if let Some(app_name) = gs_official_app {
                format!("XInput · Paused for {app_name}")
            } else {
                "GameSir 0xFFF0 HID".into()
            }
        } else if xi_connected && ble_connected {
            match slot.connection {
                ConnectionMode::Dongle24G => "2.4 GHz + BLE Ready".into(),
                ConnectionMode::UsbWired => "USB + BLE Ready".into(),
                ConnectionMode::BluetoothBle => "Bluetooth LE".into(),
                ConnectionMode::VirtualBridge => "Virtual Bridge".into(),
            }
        } else if xi_connected {
            match slot.connection {
                ConnectionMode::Dongle24G => "2.4 GHz Receiver".into(),
                ConnectionMode::UsbWired => "USB Wired".into(),
                ConnectionMode::BluetoothBle => "Bluetooth".into(),
                ConnectionMode::VirtualBridge => "Virtual Bridge".into(),
            }
        } else {
            "Bluetooth LE".into()
        };
        let hw_tel = if connected {
            if slot.model_id.is_gamesir() {
                cached_gamesir_telemetry()
            } else if slot.model_id.is_eightbitdo() {
                voltgeist_transport::cached_eightbitdo_telemetry()
                    .map(|(bat, fw)| (bat, false, fw))
            } else {
                match slot.model_id {
                    ControllerModelId::X20Pro
                    | ControllerModelId::X20
                    | ControllerModelId::GenericKeylinker => cached_ble_telemetry(),
                    ControllerModelId::X10 => cached_x10_telemetry().or_else(cached_ble_telemetry),
                    ControllerModelId::X15
                    | ControllerModelId::X05Pro
                    | ControllerModelId::D10
                    | ControllerModelId::Dune => cached_ble_telemetry(),
                    _ => None,
                }
            }
        } else {
            None
        };
        let os_bt_match = if connected {
            match_os_battery_for_model(&os_bt_batteries, slot.model_id)
        } else {
            None
        };
        let wired_only_gamesir = slot.model_id.is_gamesir() && !gamesir_model_has_battery(slot.model_id);
        if let Some(snap) = xi_snap {
            // Priority: Native HID/BLE telemetry -> OS Bluetooth Battery (DEVPKEY/sysfs) -> XInput Alkaline/NiMH.
            // Wired-only GameSir pads (G7 SE, Tarantula Pro 8K) have no internal battery and report "Wired".
            let (effective_bat, is_charging) = if wired_only_gamesir {
                (None, false)
            } else {
                let proto_bat = hw_tel.as_ref().and_then(|(b, _, _)| *b);
                let proto_chg = hw_tel.as_ref().map(|(_, c, _)| *c).unwrap_or(false);
                if let Some(p) = proto_bat {
                    (Some(p), proto_chg)
                } else if let Some((bt_p, bt_c)) = os_bt_match {
                    (Some(bt_p), proto_chg || bt_c)
                } else {
                    (snap.battery_pct, proto_chg)
                }
            };
            slot.battery_pct = effective_bat;
            slot.battery_label = match effective_bat {
                Some(p) if is_charging => format!("{p}% · Charging"),
                Some(p) => format!("{p}%"),
                None if is_charging => "Charging".into(),
                None if wired_only_gamesir => "Wired".into(),
                None if (slot.connection == ConnectionMode::Dongle24G || slot.model_id.is_eightbitdo())
                    && snap.battery_kind == "Wired" =>
                {
                    // 2.4 GHz USB receivers masquerade as "Wired" to XInput; never claim Wired on a wireless dongle.
                    "Not reported".into()
                }
                None => snap.battery_kind.clone(),
            };
            if let Some((_, _, Some(fw))) = &hw_tel {
                if slot.firmware.is_empty()
                    || slot.firmware == "Not reported"
                    || slot.firmware == "Not readable over XInput"
                {
                    slot.firmware = fw.clone();
                }
            }
            if slot.polling_hz == 0 && !slot.model_id.is_eightbitdo() {
                slot.polling_hz = if matches!(
                    slot.model_id,
                    ControllerModelId::GamesirG7Pro8k | ControllerModelId::GamesirTarantulaPro8k
                ) {
                    8000
                } else if slot.connection == ConnectionMode::Dongle24G {
                    1000
                } else {
                    500
                };
            }
        } else if connected {
            let proto_bat = hw_tel.as_ref().and_then(|(b, _, _)| *b);
            let proto_chg = hw_tel.as_ref().map(|(_, c, _)| *c).unwrap_or(false);
            let fw_opt = hw_tel.as_ref().and_then(|(_, _, fw)| fw.clone());
            let (effective_bat, is_charging) = if wired_only_gamesir {
                (None, false)
            } else if let Some(p) = proto_bat {
                (Some(p), proto_chg)
            } else if let Some((bt_p, bt_c)) = os_bt_match {
                (Some(bt_p), proto_chg || bt_c)
            } else {
                (None, proto_chg)
            };
            slot.battery_pct = effective_bat;
            slot.battery_label = match effective_bat {
                Some(p) if is_charging => format!("{p}% · Charging"),
                Some(p) => format!("{p}%"),
                None if is_charging => "Charging".into(),
                None if wired_only_gamesir => "Wired".into(),
                None if slot.model_id.is_gamesir() => "GameSir HID".into(),
                None => "Bluetooth LE".into(),
            };
            if let Some(fw) = fw_opt {
                slot.firmware = fw;
            }
        } else {
            if slot.model_id.is_gamesir() {
                clear_cached_gamesir_telemetry();
            } else {
                match slot.model_id {
                    ControllerModelId::X10 => clear_cached_x10_telemetry(),
                    ControllerModelId::X20Pro
                    | ControllerModelId::X20
                    | ControllerModelId::GenericKeylinker => clear_cached_ble_telemetry(),
                    _ => {}
                }
            }
            slot.battery_pct = None;
            slot.battery_label = "Not reported".into();
            slot.firmware = "Not reported".into();
            slot.polling_hz = 0;
        }
    }
    if state.active_slot == 0 {
        state.active_slot = state.slots.first().map(|s| s.slot_index).unwrap_or(0);
    }
    slot_state_signature(state) != before_sig
}

#[tauri::command]
async fn refresh_live_hardware_slots(store: tauri::State<'_, AppStore>) -> Result<AppState, String> {
    let state_arc = Arc::clone(&store.state);
    let hw_sig_arc = Arc::clone(&store.last_hw_sig);
    let dismissed_arc = Arc::clone(&store.dismissed_hw_sig);
    let rpc_arc = Arc::clone(&store.discord_rpc);
    tauri::async_runtime::spawn_blocking(move || {
        // Explicit user scan clears any manual removal suppression
        if let Ok(mut d) = dismissed_arc.lock() {
            *d = None;
        }
        // Fast native <1ms scan (XInput + cfgmgr32.dll + cached BLE).
        // Explicit user-triggered scans call scan_live_hardware() for active BLE discovery.
        let hw = scan_live_hardware_fast();
        let next_hw_sig = hardware_signature(&hw);
        let hw_changed = {
            let mut prev = hw_sig_arc.lock().map_err(|e| e.to_string())?;
            let changed = *prev != next_hw_sig;
            if changed {
                *prev = next_hw_sig;
            }
            changed
        };
        let (snapshot, changed) = {
            let mut state = state_arc.lock().map_err(|e| e.to_string())?;
            let changed = reconcile_live_hardware_slots(&mut state, &hw, hw_changed);
            (state.clone(), changed)
        };
        if changed {
            rpc_arc.notify_state_changed();
        }
        Ok(snapshot)
    })
    .await
    .map_err(|e| format!("Hardware refresh failed: {e}"))?
}

#[tauri::command]
async fn check_for_github_updates(current_version: Option<String>) -> Result<UpdateCheckResult, String> {
    let ver = current_version
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| CURRENT_APP_VERSION.to_string());
    tauri::async_runtime::spawn_blocking(move || check_github_updates(&ver))
        .await
        .map_err(|e| format!("Update check failed: {e}"))
}

#[tauri::command]
async fn install_github_update(release: UpdateRelease) -> Result<UpdateInstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || match std::env::current_exe() {
        Ok(exe) => download_and_install_update(&release, &exe),
        Err(err) => UpdateInstallResult {
            ok: false,
            installed_version: None,
            sha256_verified: false,
            restart_ready: false,
            message: format!("Could not resolve current executable path: {err}"),
        },
    })
    .await
    .map_err(|e| format!("Update install failed: {e}"))
}

#[tauri::command]
fn restart_after_update(app: tauri::AppHandle) -> Result<(), String> {
    let exe = voltgeist_protocol::updater::installed_path().ok_or("No verified update pending")?;
    std::process::Command::new(exe)
        .spawn()
        .map_err(|e| format!("Failed to relaunch updated binary: {e}"))?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn evaluate_analog_studio_sample(
    raw_x: f64,
    raw_y: f64,
    config: AnalogStudioChannel,
) -> StickEvalOutput {
    process_stick_sample(raw_x, raw_y, &config)
}

#[tauri::command]
fn encode_analog_studio_code(config: AnalogStudioChannel) -> Result<String, String> {
    encode_vgc1_code(&config)
}

#[tauri::command]
fn decode_analog_studio_code(code: String) -> Result<AnalogStudioChannel, String> {
    decode_vgc1_code(&code)
}

#[tauri::command]
fn simulate_pc_macro_sequence(
    steps: Vec<MacroStep>,
    options: PcMacroOptions,
    duration_ms: u32,
) -> Vec<MacroTickOutput> {
    let mut runner = MacroRunner::new(steps, options);
    let mut trace = Vec::new();
    let total = duration_ms.min(5000);
    let mut elapsed = 0u32;
    while elapsed < total {
        let held = elapsed < (total * 2 / 3);
        trace.push(runner.tick(held, 20));
        elapsed += 20;
    }
    trace
}

#[tauri::command]
fn get_builtin_vibration_patterns() -> Vec<VibrationPattern> {
    builtin_vibration_patterns()
}

#[tauri::command]
fn export_haptics_profile_json(profile: HapticsProfileExport) -> Result<String, String> {
    export_x20hap_json(&profile)
}

#[tauri::command]
fn import_haptics_profile_json(raw: String) -> Result<HapticsProfileExport, String> {
    import_x20hap_json(&raw)
}

#[tauri::command]
async fn sample_ambient_screen_rgb() -> Result<AmbientRgbSample, String> {
    tauri::async_runtime::spawn_blocking(sample_screen_ambient_rgb)
        .await
        .map_err(|e| format!("Ambient RGB sample failed: {e}"))
}

#[tauri::command]
async fn probe_screen_flash_ports() -> Result<ScreenComProbeResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let live = probe_screen_com_ports_live();
        if live.white_flash_ready {
            return live;
        }
        let pnp = enumerate_pnp_instance_ids();
        probe_screen_com_ports(&pnp)
    })
    .await
    .map_err(|e| format!("COM port probe failed: {e}"))
}

#[tauri::command]
async fn upload_screen_rgba(
    rgba: Vec<u8>,
    port_override: Option<String>,
) -> Result<ScreenUploadReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        upload_still_to_x20_pro_screen(&rgba, port_override.as_deref())
    })
    .await
    .map_err(|e| format!("Screen upload task failed: {e}"))?
}

#[tauri::command]
async fn upload_screen_animation(
    frames: Vec<Vec<u8>>,
    delay_ms: u32,
    port_override: Option<String>,
) -> Result<ScreenUploadReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        upload_animation_to_x20_pro_screen(&frames, delay_ms, port_override.as_deref())
    })
    .await
    .map_err(|e| format!("Screen animation upload task failed: {e}"))?
}

fn base64_decode_bytes(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf = 0u32;
    let mut bits = 0u8;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\r' | b'\n' | b' ' => continue,
            _ => return Err("Invalid base64 byte in screen animation payload".into()),
        };
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

#[tauri::command]
async fn upload_screen_animation_b64(
    frames_b64: String,
    frame_count: usize,
    delay_ms: u32,
    port_override: Option<String>,
) -> Result<ScreenUploadReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let raw = base64_decode_bytes(&frames_b64)?;
        let frame_bytes = (voltgeist_protocol::SCREEN_WIDTH as usize)
            * (voltgeist_protocol::SCREEN_HEIGHT as usize)
            * 4;
        if frame_count == 0 || raw.len() != frame_count.saturating_mul(frame_bytes) {
            return Err(format!(
                "Packed animation byte length mismatch: expected {} bytes for {frame_count} frame(s), got {}",
                frame_count.saturating_mul(frame_bytes),
                raw.len()
            ));
        }
        let frames: Vec<Vec<u8>> = raw.chunks_exact(frame_bytes).map(|c| c.to_vec()).collect();
        upload_animation_to_x20_pro_screen(&frames, delay_ms, port_override.as_deref())
    })
    .await
    .map_err(|e| format!("Packed screen animation upload task failed: {e}"))?
}

fn base64_encode_bytes(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn sniff_image_mime(bytes: &[u8]) -> &'static str {
    if bytes.len() >= 6 && (&bytes[..6] == b"GIF89a" || &bytes[..6] == b"GIF87a") {
        "image/gif"
    } else if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        "image/png"
    } else if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        "image/jpeg"
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

#[tauri::command]
async fn fetch_screen_asset_data_uri(url: String) -> Result<String, String> {
    let trimmed = url.trim().to_string();
    if trimmed.starts_with("data:") {
        return Ok(trimmed);
    }
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("Unsupported screen asset URL scheme".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = std::process::Command::new("curl");
        cmd.args([
            "--fail",
            "--location",
            "--silent",
            "--max-time",
            "15",
            "-H",
            "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) Voltgeist/0.029",
            &trimmed,
        ]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let out = cmd
            .output()
            .map_err(|e| format!("Could not fetch screen asset: {e}"))?;
        if !out.status.success() || out.stdout.is_empty() {
            return Err(format!("Screen asset download failed ({})", out.status));
        }
        if out.stdout.len() > 8 * 1024 * 1024 {
            return Err("Screen asset exceeds 8 MB safety limit".into());
        }
        let mime = sniff_image_mime(&out.stdout);
        let b64 = base64_encode_bytes(&out.stdout);
        Ok(format!("data:{mime};base64,{b64}"))
    })
    .await
    .map_err(|e| format!("Screen asset fetch task failed: {e}"))?
}

#[tauri::command]
async fn x10_read_krly_snapshot(
    store: tauri::State<'_, AppStore>,
) -> Result<X10KrlySnapshot, String> {
    let snap = tauri::async_runtime::spawn_blocking(read_x10_snapshot_ble)
        .await
        .map_err(|e| format!("X10 KRLY BLE read failed: {e}"))??;
    if snap.connected {
        if let Ok(mut st) = store.state.lock() {
            let active_idx = st.active_slot;
            let pos = st
                .slots
                .iter()
                .position(|s| s.slot_index == active_idx && s.model_id == ControllerModelId::X10)
                .or_else(|| st.slots.iter().position(|s| s.model_id == ControllerModelId::X10));
            if let Some(idx) = pos {
                let slot = &mut st.slots[idx];
                slot.connected = true;
                slot.transport_label = "Bluetooth LE (KRLY)".into();
                if let Some(bat) = snap.battery {
                    slot.battery_pct = Some(bat.percent);
                    slot.battery_label = if bat.charging {
                        format!("{}% · Charging", bat.percent)
                    } else {
                        format!("{}%", bat.percent)
                    };
                }
                if let Some(ref ver) = snap.version {
                    slot.firmware = ver.firmware.clone();
                }
            }
        }
    }
    Ok(snap)
}

#[tauri::command]
async fn x10_motor_test(
    left_pct: u8,
    right_pct: u8,
    duration_ms: u16,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || x10_motor_test_ble(left_pct, right_pct, duration_ms))
        .await
        .map_err(|e| format!("X10 KRLY motor test failed: {e}"))?
}

#[tauri::command]
async fn x10_factory_reset() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(x10_factory_reset_ble)
        .await
        .map_err(|e| format!("X10 KRLY factory reset failed: {e}"))?
}

#[tauri::command]
async fn d10_probe_winusb() -> Result<D10WinUsbProbeReport, String> {
    tauri::async_runtime::spawn_blocking(probe_d10_winusb)
        .await
        .map_err(|e| format!("D10 WinUSB probe failed: {e}"))
}

#[tauri::command]
async fn d10_rumble_test(
    left_pct: u8,
    right_pct: u8,
    duration_ms: u16,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match pulse_d10_winusb_rumble(left_pct, right_pct, duration_ms) {
            Ok(msg) => Ok(msg),
            Err(_) => pulse_xinput_rumble(1, left_pct, right_pct, duration_ms),
        }
    })
    .await
    .map_err(|e| format!("D10 rumble test failed: {e}"))?
}

#[tauri::command]
async fn read_controller_macros(
    slot_index: u8,
    macro_slot: Option<String>,
    store: tauri::State<'_, AppStore>,
) -> Result<ControllerMacrosReadout, String> {
    let model_id = store
        .state
        .lock()
        .ok()
        .and_then(|st| {
            st.slots
                .iter()
                .find(|s| s.slot_index == slot_index)
                .map(|s| s.model_id)
        })
        .ok_or("Select a player before reading macros")?;

    if model_id.is_eightbitdo() || matches!(model_id,ControllerModelId::X01 | ControllerModelId::GenericXinput) {
        return Err("This controller uses local PC profiles. Onboard macro reads are unavailable.".into());
    }
    if model_id == ControllerModelId::D10 {
        return Ok(ControllerMacrosReadout {
            connected: false,
            device_name: "EasySMX D10".into(),
            device_address: "WINUSB".into(),
            slots: Vec::new(),
            summary: "EasySMX D10 uses WinUSB direct mode; onboard BLE macro read is available on X20 Pro, X20, and X10.".into(),
        });
    }

    if model_id == ControllerModelId::X10 {
        let filter = macro_slot.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            let snap = read_x10_snapshot_ble()?;
            if !snap.connected {
                return Ok(ControllerMacrosReadout {
                    connected: false,
                    device_name: snap.device_name,
                    device_address: snap.address,
                    slots: Vec::new(),
                    summary: snap.summary,
                });
            }
            let mut slots = Vec::new();
            for (paddle, assign) in &snap.paddles {
                if let Some(ref f) = filter {
                    if !paddle.eq_ignore_ascii_case(f) {
                        continue;
                    }
                }
                let mut steps = Vec::new();
                match assign.kind {
                    voltgeist_protocol::KrlyPaddleKind::Macro => {
                        for st in &assign.steps {
                            steps.push(ReadMacroStep {
                                keys: vec![st.key.clone()],
                                duration_ms: st.hold_ms.max(5),
                                is_pause: false,
                            });
                            if st.wait_ms > 0 {
                                steps.push(ReadMacroStep {
                                    keys: Vec::new(),
                                    duration_ms: st.wait_ms.max(5),
                                    is_pause: true,
                                });
                            }
                        }
                    }
                    voltgeist_protocol::KrlyPaddleKind::Passthrough => {
                        if let Some(ref target) = assign.target_key {
                            steps.push(ReadMacroStep {
                                keys: vec![target.clone()],
                                duration_ms: 50,
                                is_pause: false,
                            });
                        }
                    }
                    _ => {}
                }
                slots.push(ReadMacroSlot {
                    slot_name: paddle.clone(),
                    loop_interval_ms: 0,
                    trigger_mode: if assign.repeat { 1 } else { 0 },
                    steps,
                    raw_hex: String::new(),
                });
            }
            let total: usize = slots.iter().map(|s| s.steps.len()).sum();
            let summary = if let Some(ref f) = filter {
                if total > 0 {
                    format!("Read {total} step(s) from {f} on {} (KRLY BLE).", snap.device_name)
                } else {
                    format!("{f} has no recorded macro on {}.", snap.device_name)
                }
            } else {
                format!("Read {total} macro step(s) from {} (KRLY BLE).", snap.device_name)
            };
            Ok(ControllerMacrosReadout {
                connected: true,
                device_name: snap.device_name,
                device_address: snap.address,
                slots,
                summary,
            })
        })
        .await
        .map_err(|e| format!("X10 macro read failed: {e}"))?;
    }

    tauri::async_runtime::spawn_blocking(move || read_controller_macros_ble(macro_slot))
        .await
        .map_err(|e| format!("BLE macro read failed: {e}"))?
}

#[tauri::command]
async fn ble_read_controller_lighting(
    store: tauri::State<'_, AppStore>,
) -> Result<ControllerLightingReadout, String> {
    let readout = tauri::async_runtime::spawn_blocking(read_controller_lighting_ble)
        .await
        .map_err(|e| format!("BLE lighting read failed: {e}"))??;
    if readout.connected && (readout.battery_pct.is_some() || readout.firmware.is_some()) {
        if let Ok(mut st) = store.state.lock() {
            let active_idx = st.active_slot;
            let target_pos = st
                .slots
                .iter()
                .position(|s| s.slot_index == active_idx && s.connected)
                .or_else(|| st.slots.iter().position(|s| s.connected));
            if let Some(pos) = target_pos {
                let slot = &mut st.slots[pos];
                if let Some(pct) = readout.battery_pct {
                    slot.battery_pct = Some(pct);
                    slot.battery_label = if readout.charging {
                        format!("{pct}% · Charging")
                    } else {
                        format!("{pct}%")
                    };
                }
                if let Some(ref fw) = readout.firmware {
                    slot.firmware = fw.clone();
                }
            }
        }
    }
    Ok(readout)
}

fn active_slot_model_id(store: &tauri::State<'_, AppStore>) -> Option<ControllerModelId> {
    store.state.lock().ok().and_then(|st| {
        st.slots
            .iter()
            .find(|s| s.slot_index == st.active_slot)
            .or_else(|| st.slots.first())
            .map(|s| s.model_id)
    })
}

#[tauri::command]
async fn ble_apply_lighting_fast(
    store: tauri::State<'_, AppStore>,
    hex_color: String,
    mode_label: String,
    brightness_pct: u8,
) -> Result<FastLightingApplyReport, String> {
    RGB_FEEDER_GEN.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut w) = store.wasapi_runtime.lock() {
        w.stop_audio_metering_if_owned();
    }
    let active_model = active_slot_model_id(&store);
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(model) = active_model {
            if model.is_gamesir() {
                let rep = apply_gamesir_rgb_fast_hid(&hex_color, &mode_label, brightness_pct);
                return Ok(FastLightingApplyReport {
                    applied: rep.hardware_written,
                    skipped_unchanged: false,
                    elapsed_ms: 4,
                    summary: rep.summary,
                });
            }
            if model.is_eightbitdo() || model == ControllerModelId::X01 {
                return Ok(FastLightingApplyReport {
                    applied: false,
                    skipped_unchanged: true,
                    elapsed_ms: 0,
                    summary: "Use the model's native Onboard controls for LED configuration.".into(),
                });
            }
        }
        apply_lighting_fast_ble(&hex_color, &mode_label, brightness_pct)
    })
    .await
    .map_err(|e| format!("BLE fast lighting write failed: {e}"))?
}

static RGB_FEEDER_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

#[tauri::command]
async fn ble_start_rgb_effect(
    store: tauri::State<'_, AppStore>,
    config: RgbEffectStreamConfig,
) -> Result<String, String> {
    let gen = RGB_FEEDER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let effect_lower = config.effect.trim().to_ascii_lowercase();
    if effect_lower != "audio_reactive" {
        if let Ok(mut w) = store.wasapi_runtime.lock() {
            w.stop_audio_metering_if_owned();
        }
    }
    if effect_lower == "screen_ambient" {
        std::thread::spawn(move || {
            while RGB_FEEDER_GEN.load(Ordering::SeqCst) == gen {
                let sample = sample_screen_ambient_rgb();
                let r = ((u16::from(sample.left_r) + u16::from(sample.right_r)) / 2) as u8;
                let g = ((u16::from(sample.left_g) + u16::from(sample.right_g)) / 2) as u8;
                let b = ((u16::from(sample.left_b) + u16::from(sample.right_b)) / 2) as u8;
                publish_live_screen_rgb(r, g, b);
                std::thread::sleep(std::time::Duration::from_millis(85));
            }
        });
    } else if effect_lower == "audio_reactive" {
        // Ensure live WASAPI audio loopback metering is active even when Universal Haptics is OFF.
        if let Ok(mut w) = store.wasapi_runtime.lock() {
            w.ensure_audio_metering();
        }
    }
    let active_model = active_slot_model_id(&store);
    if let Some(model) = active_model {
        if model.is_gamesir() {
            return tauri::async_runtime::spawn_blocking(move || {
                let mode = if config.effect.to_ascii_lowercase().contains("rainbow") {
                    "Rainbow"
                } else if config.effect.to_ascii_lowercase().contains("fade")
                    || config.effect.to_ascii_lowercase().contains("pulse")
                {
                    "Breathe"
                } else if config.effect.to_ascii_lowercase().contains("jump") {
                    "Cycle"
                } else {
                    "Solid"
                };
                let rep = apply_gamesir_rgb_fast_hid(&config.color_hex, mode, config.brightness);
                Ok(rep.summary)
            })
            .await
            .map_err(|e| format!("GameSir RGB write failed: {e}"))?;
        }
        if model.is_eightbitdo() || model == ControllerModelId::X01 {
            return Ok("Live BLE RGB effects are not used on this controller.".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || start_rgb_effect_stream_ble(config))
        .await
        .map_err(|e| format!("BLE RGB effect stream failed: {e}"))?
}

#[tauri::command]
async fn apply_gamesir_advanced(
    slot_idx: u8,
    polling_hz: u16,
    inner_dz_pct: u8,
    outer_limit_pct: u8,
    anti_dz_pct: u8,
    hair_trigger: bool,
    hex_color: String,
    mode_label: String,
    brightness_pct: u8,
) -> Result<GameSirHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        apply_gamesir_advanced_hid(
            slot_idx,
            polling_hz,
            inner_dz_pct,
            outer_limit_pct,
            anti_dz_pct,
            hair_trigger,
            &hex_color,
            &mode_label,
            brightness_pct,
        )
    })
    .await
    .map_err(|e| format!("GameSir HID apply failed: {e}"))
}

#[tauri::command]
async fn gamesir_probe_hid() -> Result<GameSirHidProbeReport, String> {
    tauri::async_runtime::spawn_blocking(probe_gamesir_hid)
        .await
        .map_err(|e| format!("GameSir HID probe failed: {e}"))
}

#[tauri::command]
async fn gamesir_read_bank(bank: u8) -> Result<GameSirGameProfile, String> {
    tauri::async_runtime::spawn_blocking(move || read_gamesir_bank_hid(bank))
        .await
        .map_err(|e| format!("GameSir read bank failed: {e}"))?
}

#[tauri::command]
async fn gamesir_write_bank(
    bank: u8,
    profile: GameSirGameProfile,
) -> Result<GameSirHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || write_gamesir_bank_hid(bank, &profile))
        .await
        .map_err(|e| format!("GameSir write bank failed: {e}"))?
}

#[tauri::command]
async fn gamesir_read_lighting() -> Result<GameSirLightProfile, String> {
    tauri::async_runtime::spawn_blocking(read_gamesir_lighting_hid)
        .await
        .map_err(|e| format!("GameSir read lighting failed: {e}"))?
}

#[tauri::command]
async fn gamesir_write_lighting(
    light: GameSirLightProfile,
    playing: bool,
    freeze_frame: u8,
) -> Result<GameSirHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        write_gamesir_lighting_hid(&light, playing, freeze_frame)
    })
    .await
    .map_err(|e| format!("GameSir write lighting failed: {e}"))?
}

#[tauri::command]
async fn nova_vibration(supernova:bool,levels:Option<[u8;2]>)->Result<[u8;2],String>{
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move||voltgeist_transport::gamesir_hid::nova_vibration(supernova,levels)).await.map_err(|e|e.to_string())?;
    #[cfg(not(windows))]
    Err("Nova configuration requires Windows".into())
}

#[tauri::command]
fn gamesir_preview_profile(payload:GameSirFullApplyPayload)->Vec<voltgeist_protocol::gamesir::GameSirRegWrite>{
    voltgeist_protocol::gamesir::compile_gamesir_register_writes(payload.model_id,&payload)
}

#[tauri::command]
async fn gamesir_apply_full_config(
    payload: GameSirFullApplyPayload,
) -> Result<GameSirHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || apply_gamesir_full_hid(&payload))
        .await
        .map_err(|e| format!("GameSir full apply failed: {e}"))?
}

#[tauri::command]
async fn gamesir_read_home_ring() -> Result<GameSirHomeRingConfig, String> {
    tauri::async_runtime::spawn_blocking(read_gamesir_home_ring_hid)
        .await
        .map_err(|e| format!("GameSir read home ring failed: {e}"))?
}

#[tauri::command]
async fn gamesir_write_home_ring(
    cfg: GameSirHomeRingConfig,
) -> Result<GameSirHidApplyReport, String> {
    tauri::async_runtime::spawn_blocking(move || write_gamesir_home_ring_hid(&cfg))
        .await
        .map_err(|e| format!("GameSir write home ring failed: {e}"))?
}

#[tauri::command]
async fn gamesir_switch_profile(bank: u8) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || gamesir_switch_profile_hid(bank))
        .await
        .map_err(|e| format!("GameSir switch profile failed: {e}"))?
}

#[tauri::command]
async fn gamesir_rumble_test(
    store: tauri::State<'_, AppStore>,
    left: u8,
    right: u8,
) -> Result<String, String> {
    let eco_locked = store
        .state
        .lock()
        .ok()
        .map(|st| st.slots.iter().any(|s| s.model_id.is_gamesir() && s.eco_mode))
        .unwrap_or(false);
    if eco_locked && (left > 0 || right > 0) {
        return Err("Eco Saver is active on this GameSir controller; disable Eco Mode before testing motors.".into());
    }
    tauri::async_runtime::spawn_blocking(move || gamesir_rumble_test_hid(left, right))
        .await
        .map_err(|e| format!("GameSir rumble test failed: {e}"))?
}

#[tauri::command]
async fn gamesir_calibration_cmd(state: u8) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || gamesir_calibration_hid(state))
        .await
        .map_err(|e| format!("GameSir calibration command failed: {e}"))?
}

#[tauri::command]
fn ble_stop_rgb_effect(store: tauri::State<'_, AppStore>) -> Result<(), String> {
    RGB_FEEDER_GEN.fetch_add(1, Ordering::SeqCst);
    stop_rgb_effect_stream_ble();
    if let Ok(mut w) = store.wasapi_runtime.lock() {
        w.stop_audio_metering_if_owned();
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    RGB_FEEDER_GEN.fetch_add(1, Ordering::SeqCst);
    stop_rgb_effect_stream_ble();
    close_gamesir_rumble_stream_hid();
    app.exit(0);
}

#[tauri::command]
async fn community_list_channel_chat(
    store: tauri::State<'_, AppStore>,
    channel_id: String,
) -> Result<Vec<PublicChatMessage>, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        Ok(hub.fetch_channel_chat_live(&channel_id))
    })
    .await
    .map_err(|e| format!("Chat fetch failed: {e}"))?
}

#[tauri::command]
async fn community_send_channel_chat(
    store: tauri::State<'_, AppStore>,
    channel_id: String,
    author: String,
    body: String,
    reply_to_author: Option<String>,
    reply_to_snippet: Option<String>,
) -> Result<Vec<PublicChatMessage>, String> {
    let _ = author;
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let author = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.send_channel_message(&channel_id, &author, &body, reply_to_author, reply_to_snippet)
    })
    .await
    .map_err(|e| format!("Send chat failed: {e}"))?
}

#[tauri::command]
async fn community_admin_visible(store: tauri::State<'_, AppStore>) -> Result<bool,String> {
    let comm=Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let hub=comm.lock().map_err(|e|e.to_string())?;
        Ok(hub.admin_visible())
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn community_delete_chat(
    store: tauri::State<'_, AppStore>,
    message_id: String,
) -> Result<(), String> {
    let comm = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.delete_message(&message_id)
    })
    .await
    .map_err(|e| format!("Delete failed: {e}"))?
}

#[tauri::command]
async fn community_list_comments(
    store: tauri::State<'_, AppStore>,
    item_id: String,
) -> Result<Vec<CommunityItemComment>, String> {
    let comm = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let hub = comm.lock().map_err(|e| e.to_string())?;
        hub.list_item_comments(&item_id)
    })
    .await
    .map_err(|e| format!("Comment load failed: {e}"))?
}

#[tauri::command]
async fn community_add_comment(
    store: tauri::State<'_, AppStore>,
    item_id: String,
    body: String,
) -> Result<Vec<CommunityItemComment>, String> {
    let comm = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let hub = comm.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.add_item_comment(&item_id, &body)
    })
    .await
    .map_err(|e| format!("Comment post failed: {e}"))?
}

#[tauri::command]
async fn community_delete_comment(
    store: tauri::State<'_, AppStore>,
    comment_id: String,
) -> Result<(), String> {
    let comm = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let hub = comm.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.delete_item_comment(&comment_id)
    })
    .await
    .map_err(|e| format!("Comment delete failed: {e}"))?
}

#[tauri::command]
async fn community_react_chat(
    store: tauri::State<'_, AppStore>,
    message_id: String,
    emoji: String,
) -> Result<PublicChatMessage, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.react_to_message(&message_id, &emoji)
    })
    .await
    .map_err(|e| format!("React chat failed: {e}"))?
}

#[tauri::command]
async fn community_claim_handle(
    store: tauri::State<'_, AppStore>,
    handle: String,
) -> Result<IdentityVaultProfile, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        hub.claim_identity(&handle)
    })
    .await
    .map_err(|e| format!("Claim handle failed: {e}"))?
}

#[tauri::command]
async fn submit_wallpaper(store: tauri::State<'_, AppStore>, game:String, image:String) -> Result<String,String> {
    let community=Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        community.lock().map_err(|e|e.to_string())?.submit_wallpaper(&game,image)
    }).await.map_err(|e|format!("Submission failed: {e}"))?
}

#[tauri::command]
async fn community_update_picture(store: tauri::State<'_, AppStore>, uid: String, png: Vec<u8>) -> Result<IdentityVaultProfile,String> {
    let community=Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        community.lock().map_err(|e|e.to_string())?.update_picture(&uid,&png)
    }).await.map_err(|e|format!("Picture sync failed: {e}"))?
}

#[tauri::command]
async fn community_equip_badge(
    store: tauri::State<'_, AppStore>,
    badge_id: Option<String>,
) -> Result<IdentityVaultProfile, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        hub.equip_badge(badge_id.as_deref())
    })
    .await
    .map_err(|e| format!("Equip badge failed: {e}"))?
}

#[tauri::command]
async fn get_local_community_identity(
    store: tauri::State<'_, AppStore>,
) -> Result<Option<IdentityVaultProfile>, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let hub = comm_arc.lock().map_err(|e| e.to_string())?;
        Ok(hub.get_local_identity())
    })
    .await
    .map_err(|e| format!("Load identity failed: {e}"))?
}

#[tauri::command]
async fn ble_read_keylinker_probe() -> Result<BleGattTransferReport, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let probes = build_discovery_probe_sequence()?;
        let hexes: Vec<String> = probes.into_iter().map(|p| p.hex).collect();
        transmit_ble_keylinker_packets("auto", &hexes)
    })
    .await
    .map_err(|e| format!("BLE probe failed: {e}"))?
}

#[tauri::command]
fn window_minimize(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_fullscreen().unwrap_or(false) {
            let _ = w.set_fullscreen(false);
        }
        w.minimize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn window_toggle_maximize(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(w) = app.get_webview_window("main") {
        let is_fs = w.is_fullscreen().unwrap_or(false);
        let is_max = w.is_maximized().map_err(|e| e.to_string())?;
        if is_fs || is_max {
            if is_fs {
                w.set_fullscreen(false).map_err(|e| e.to_string())?;
                if let Some(ctrl) = app.try_state::<Arc<tray::TrayController>>() {
                    ctrl.currently_in_console_mode
                        .store(false, std::sync::atomic::Ordering::SeqCst);
                }
            }
            if w.is_maximized().unwrap_or(false) {
                w.unmaximize().map_err(|e| e.to_string())?;
            }
            // Guarantee a visible floating window even on 125%/150% DPI laptop displays
            if let Ok(Some(mon)) = w.current_monitor() {
                let scale = mon.scale_factor().max(1.0);
                let mon_w = mon.size().width as f64 / scale;
                let mon_h = mon.size().height as f64 / scale;
                let cur = w.outer_size().ok();
                let cur_w = cur.map(|s| s.width as f64 / scale).unwrap_or(mon_w);
                let cur_h = cur.map(|s| s.height as f64 / scale).unwrap_or(mon_h);
                if cur_w >= mon_w * 0.92 || cur_h >= mon_h * 0.90 {
                    let target_w = (mon_w * 0.84).clamp(960.0, 1340.0).min((mon_w - 48.0).max(860.0));
                    let target_h = (mon_h * 0.82).clamp(580.0, 780.0).min((mon_h - 64.0).max(540.0));
                    let _ = w.set_size(tauri::LogicalSize::new(target_w, target_h));
                    let _ = w.center();
                }
            }
            return Ok(false);
        } else {
            w.maximize().map_err(|e| e.to_string())?;
            return Ok(true);
        }
    }
    Ok(false)
}

#[tauri::command]
fn window_toggle_fullscreen(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(w) = app.get_webview_window("main") {
        let is_fs = w.is_fullscreen().map_err(|e| e.to_string())?;
        w.set_fullscreen(!is_fs).map_err(|e| e.to_string())?;
        return Ok(!is_fs);
    }
    Ok(false)
}

#[tauri::command]
fn window_close(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        w.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_cached_game_icons() -> Vec<String> {
    list_cached_game_icons()
}

#[tauri::command]
fn probe_keylinker_descriptor(raw_hex: String, device_name: String) -> Result<DiscoveryReport, String> {
    DiscoveryReport::from_raw_hex(&device_name, &raw_hex).map_err(|e| e.to_string())
}

#[tauri::command]
fn run_protocol_self_test() -> Result<ProtocolSelfTestReport, String> {
    let menu_pkt = Packet::build_menu_query(0, MenuKind::Menu, 1, 0x42).map_err(|e| e.to_string())?;
    let parsed = Packet::parse(&menu_pkt, true).map_err(|e| e.to_string())?;
    let roundtrip_ok = parsed.opcode == Op::HostMenu as u8
        && parsed.payload == vec![0x00, 0x01]
        && parsed.crc_valid();
    let crc_ok = crc8(&[0xB0, 0x07, 0x01, 0x42, 0x00, 0x01]) == parsed.crc;
    let ota_blocked = validate_safe_write(Op::SetMode as u8, &[0x02, 0xDF, 0xAB]).is_err();

    Ok(ProtocolSelfTestReport {
        passed: roundtrip_ok && crc_ok && ota_blocked,
        crc_table_ok: crc_ok,
        scramble_roundtrip_ok: roundtrip_ok,
        ota_guard_ok: ota_blocked,
        sample_menu_packet_hex: menu_pkt.iter().map(|b| format!("{b:02x}")).collect::<String>(),
        notes: "Verified CRC-8 0xEB table, bidirectional KeyLinker scramble, and hard OTA opcode block.".into(),
    })
}

#[tauri::command]
async fn scan_live_hardware() -> Result<LiveHardwareReport, String> {
    tauri::async_runtime::spawn_blocking(transport_scan_live_hardware)
        .await
        .map_err(|e| format!("Hardware scan failed: {e}"))
}

fn player_snapshot(store: &AppStore, slot_index: u8) -> Result<XInputSnapshot, String> {
    let x01 = store.state.lock().map_err(|e| e.to_string())?.slots.iter()
        .any(|s| s.slot_index == slot_index && s.model_id == ControllerModelId::X01);
    Ok(if x01 {
        voltgeist_transport::x01::snapshot(slot_index).unwrap_or_else(|| XInputSnapshot::disconnected(slot_index))
    } else {
        poll_xinput_slot(slot_index)
    })
}

#[tauri::command]
fn windows_sources()->Result<serde_json::Value,String>{
    #[cfg(windows)]
    return Ok(serde_json::json!(voltgeist_transport::windows_gamepad::list()?));
    #[cfg(not(windows))]
    Ok(serde_json::json!([]))
}

#[tauri::command]
fn windows_bind(store:tauri::State<'_,AppStore>,slot_index:u8,id:Option<String>)->Result<(),String>{
    #[cfg(windows)]
    {
        let state=store.state.lock().map_err(|e|e.to_string())?;
        let slot=state.slots.iter().find(|s|s.slot_index==slot_index).ok_or("Choose a player first")?;
        if slot.native_supported {return Err("Use this model's dedicated transport.".into())}
        voltgeist_transport::windows_gamepad::bind(slot_index,id)?;
        let _=voltgeist_transport::x01::bind(slot_index,None);
        Ok(())
    }
    #[cfg(not(windows))]
    Err("Use Linux input routing.".into())
}

#[tauri::command]
async fn poll_xinput_state(app: tauri::AppHandle, slot_index: u8) -> Result<XInputSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || player_snapshot(&app.state::<AppStore>(), slot_index))
    .await
    .map_err(|e| format!("Input poll failed ({e})"))?
}

#[tauri::command]
async fn send_rumble_pulse(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    left_pct: u8,
    right_pct: u8,
    duration_ms: u16,
) -> Result<String, String> {
    let state_arc = Arc::clone(&store.state);
    tauri::async_runtime::spawn_blocking(move || {
        let (eco_locked, model_id) = state_arc
            .lock()
            .map_err(|e| e.to_string())?
            .slots
            .iter()
            .find(|s| s.slot_index == slot_index)
            .map(|s| (s.eco_mode, Some(s.model_id)))
            .ok_or("Choose a player before testing rumble")?;
        #[cfg(windows)]
        if model_id == Some(ControllerModelId::X01) && !voltgeist_transport::windows_gamepad::bound(slot_index) {
            return Err("The X01 reader is input only.".into());
        }
        if eco_locked {
            return Err("Eco Saver is enabled on this controller; unlock Eco Mode before sending rumble pulses.".into());
        }
        if model_id == Some(ControllerModelId::D10) {
            if let Ok(msg) = pulse_d10_winusb_rumble(left_pct, right_pct, duration_ms) {
                return Ok(msg);
            }
        }
        match pulse_xinput_rumble(slot_index.clamp(1, 4), left_pct, right_pct, duration_ms) {
            Ok(msg) => Ok(msg),
            Err(reason) => {
                if !cfg!(target_os="linux") && model_id.map(|m| m.is_gamesir()).unwrap_or(false) {
                    if let Ok(msg) = pulse_gamesir_rumble_hid(left_pct, right_pct, u32::from(duration_ms)) {
                        return Ok(msg);
                    }
                }
                if model_id == Some(ControllerModelId::X10) {
                    if let Ok(msg) = x10_motor_test_ble(left_pct, right_pct, duration_ms) {
                        return Ok(msg);
                    }
                }
                Err(reason)
            }
        }
    })
    .await
    .map_err(|e| format!("Rumble task failed: {e}"))?
}

#[tauri::command]
fn create_settings_backup(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    payload: StudioApplyPayload,
) -> Result<SettingsBackupSnapshot, String> {
    let state = store.state.lock().map_err(|e| e.to_string())?;
    let slot = state
        .slots
        .iter()
        .find(|s| s.slot_index == slot_index)
        .ok_or_else(|| format!("slot P{slot_index} not found"))?;
    let mut snap = create_backup_snapshot(
        &slot.display_name,
        &slot.capabilities,
        build_backup_records(&payload),
    );
    drop(state);
    save_backup(&mut snap)?;
    *store.last_backup.lock().map_err(|e| e.to_string())? = Some(snap.clone());
    Ok(snap)
}

#[tauri::command]
fn verify_and_unlock_generic_writes(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    snapshot_id: String,
    expected_hex: String,
    readback_hex: String,
) -> Result<ReadBackVerification, String> {
    let backup_guard = store.last_backup.lock().map_err(|e| e.to_string())?;
    let matching_snap = backup_guard
        .as_ref()
        .filter(|s| s.snapshot_id == snapshot_id || snapshot_id.is_empty());
    let result = verify_read_back_unlock(matching_snap, &expected_hex, &readback_hex);
    drop(backup_guard);
    if result.unlocked {
        store
            .unlocked_generic_slots
            .lock()
            .map_err(|e| e.to_string())?
            .insert(slot_index);
    }
    Ok(result)
}

#[tauri::command]
async fn apply_studio_config(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    payload: StudioApplyPayload,
) -> Result<ApplyConfigReport, String> {
    let state_arc = Arc::clone(&store.state);
    let backup_arc = Arc::clone(&store.last_backup);
    let unlocked_arc = Arc::clone(&store.unlocked_generic_slots);
    let pc_rt_arc = Arc::clone(&store.pc_mode_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let pc_mode_active = pc_rt_arc
            .lock()
            .map(|rt| rt.running_for(slot_index))
            .unwrap_or(false);
        let state = state_arc.lock().map_err(|e| e.to_string())?;
        let slot = state
            .slots
            .iter()
            .find(|s| s.slot_index == slot_index)
            .cloned()
            .ok_or_else(|| format!("Player {slot_index} is no longer assigned"))?;
        drop(state);

        let mut snap = create_backup_snapshot(
            &slot.display_name,
            &slot.capabilities,
            build_backup_records(&payload),
        );
        save_backup(&mut snap)?;
        let snap_id = snap.snapshot_id.clone();
        *backup_arc.lock().map_err(|e| e.to_string())? = Some(snap);

        let unlocked = slot.model_id != ControllerModelId::GenericKeylinker
            || unlocked_arc
                .lock()
                .map_err(|e| e.to_string())?
                .contains(&slot.slot_index);

        let mut report = compile_studio_packets(
            slot.slot_index,
            &payload,
            &slot.capabilities,
            slot.eco_mode,
            unlocked,
            Some(snap_id),
        )
        .map_err(|e| e.to_string())?;

        // Route hardware Apply strictly according to each controller's real transport!
        if slot.model_id.is_eightbitdo() || slot.model_id == ControllerModelId::X01 {
            report.summary = if pc_mode_active { "Local profile saved. PC Mode is running." } else { "Local profile saved. Enable PC Mode to use it." }.into();
            return Ok(report);
        }
        if !slot.native_supported || pc_mode_active || !slot.connected {
            report.summary = if pc_mode_active {
                "Profile saved locally. Check PC Mode for output status.".into()
            } else if !slot.connected {
                "Profile saved locally. Connect the controller to apply.".into()
            } else {
                "Profile saved locally. Enable PC Mode to use it.".into()
            };
            return Ok(report);
        }

        match slot.model_id {
            ControllerModelId::X10 => match apply_x10_studio_ble(&payload, slot.eco_mode) {
                Ok(rep) => {
                    if let Ok(mut st) = state_arc.lock() {
                        if let Some(s) = st.slots.iter_mut().find(|s| s.slot_index == slot.slot_index) {
                            if let Some(pct) = rep.battery_pct {
                                s.battery_pct = Some(pct);
                                s.battery_label = if rep.charging {
                                    format!("{pct}% · Charging")
                                } else {
                                    format!("{pct}%")
                                };
                            }
                            if let Some(fw) = rep.firmware {
                                s.firmware = fw;
                            }
                        }
                    }
                    report.summary = rep.summary;
                }
                Err(err) => {
                    report.summary = format!("Saved locally · X10 KRLY BLE sync failed ({err})");
                }
            },
            ControllerModelId::D10 => {
                let probe = probe_d10_winusb();
                report.summary = if probe.has_winusb_device {
                    format!("Saved D10 native profile · {}", probe.summary)
                } else {
                    "Saved D10 native profile locally · Connect D10 via WinUSB (PadLab) or enable PC Mode for live output".into()
                };
            }
            ControllerModelId::X20Pro
            | ControllerModelId::X20
            | ControllerModelId::GenericKeylinker => {
                if report.write_unlocked {
                    match apply_studio_ble_transaction(&payload, slot.eco_mode) {
                        Ok(tx) => {
                            report.summary = tx.summary;
                        }
                        Err(err) => {
                            report.summary = format!("Saved locally · BLE apply failed ({err})");
                        }
                    }
                }
            }
            ControllerModelId::GamesirG7Pro8k
            | ControllerModelId::GamesirG7Pro
            | ControllerModelId::GamesirCyclone2
            | ControllerModelId::GamesirTarantulaPro8k
            | ControllerModelId::GamesirG7Se => {
                let rep = apply_gamesir_studio_hid(slot.model_id, &payload, slot.eco_mode);
                report.summary = rep.summary;
            }
            _ => {
                report.summary = format!(
                    "Saved locally for {} (PC Mode configuration)",
                    slot.display_name
                );
            }
        }

        Ok(report)
    })
    .await
    .map_err(|e| format!("Apply config failed: {e}"))?
}

#[tauri::command]
fn get_pc_mode_status(store: tauri::State<'_, AppStore>) -> Result<PcModeStatusReport, String> {
    let eng = store.pc_mode_engine.lock().map_err(|e| e.to_string())?;
    Ok(eng.status_report())
}

fn scope_pc_input(state:&AppState,slot:u8,config:&mut PcModeConfig) {
    let model = state.slots.iter().find(|s|s.slot_index==slot).map(|s|s.model_id);
    if model!=Some(ControllerModelId::GamesirG7Pro8k) || !matches!(config.g7_output_bits,Some(8..=12)) {
        config.g7_output_bits=None;
    }
    #[cfg(target_os="linux")]
    {
        let input=match config.mouse_source_slot.as_str() {
            "XInput 1"=>1,"XInput 2"=>2,"XInput 3"=>3,"XInput 4"=>4,_=>slot,
        };
        config.linux_rumble &= !state.slots.iter().any(|s|(s.slot_index==slot || s.slot_index==input) && s.eco_mode);
    }
    config.x01_slot=(model==Some(ControllerModelId::X01)).then_some(slot);
}

#[cfg(target_os="linux")]
fn gamescope_session()->bool {
    std::env::var_os("GAMESCOPE_WAYLAND_DISPLAY").is_some() ||
    std::env::var("VOLTGEIST_GAMESCOPE").as_deref()==Ok("1") ||
    ["XDG_CURRENT_DESKTOP","XDG_SESSION_DESKTOP"].iter().any(|name|
        std::env::var(name).unwrap_or_default().to_lowercase().contains("gamescope"))
}

#[tauri::command]
fn linux_input_status(slot_index:u8)->serde_json::Value{
    #[cfg(target_os="linux")]
    {
        let deck=std::env::var("SteamDeck").as_deref()==Ok("1") ||
            matches!(std::fs::read_to_string("/sys/class/dmi/id/product_name").unwrap_or_default().trim(),"Jupiter"|"Galileo");
        let wayland=std::env::var_os("WAYLAND_DISPLAY").is_some() || std::env::var("XDG_SESSION_TYPE").as_deref()==Ok("wayland");
        serde_json::json!({
            "deck":deck,"gamescope":gamescope_session(),"wayland":wayland,
            "device":voltgeist_transport::linux_pad::device_info(slot_index)
        })
    }
    #[cfg(not(target_os="linux"))]
    {let _=slot_index;serde_json::Value::Null}
}

#[tauri::command]
async fn x01_devices() -> Result<Vec<String>,String> {
    tauri::async_runtime::spawn_blocking(voltgeist_transport::x01::candidates)
        .await.map_err(|err|err.to_string())
}

#[tauri::command]
async fn x01_bind(store:tauri::State<'_,AppStore>,slot_index:u8,instance:Option<String>) -> Result<(),String> {
    let state=Arc::clone(&store.state);
    tauri::async_runtime::spawn_blocking(move || {
        let st=state.lock().map_err(|e|e.to_string())?;
        if !st.slots.iter().any(|s|s.slot_index==slot_index && s.model_id==ControllerModelId::X01) {
            return Err("Assign the X01 in Studio first.".into())
        }
        #[cfg(windows)]
        voltgeist_transport::windows_gamepad::bind(slot_index,None)?;
        voltgeist_transport::x01::bind(slot_index,instance)
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn x01_input(slot_index:u8) -> Result<serde_json::Value,String> {
    tauri::async_runtime::spawn_blocking(move || {
        let input=voltgeist_transport::x01::snapshot(slot_index);
        let instance=voltgeist_transport::x01::selected(slot_index);
        serde_json::json!({"instance":instance,"input":input})
    }).await.map_err(|e|e.to_string())
}

#[tauri::command]
async fn configure_pc_mode(
    store: tauri::State<'_, AppStore>,
    config: PcModeConfig,
) -> Result<PcModeStatusReport, String> {
    let state_arc = Arc::clone(&store.state);
    let eng_arc = Arc::clone(&store.pc_mode_engine);
    let rt_arc = Arc::clone(&store.pc_mode_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let mut config=config;
        let active_slot={
            let state=state_arc.lock().map_err(|e|e.to_string())?;
            let slot=state.active_slot.clamp(1,4);
            scope_pc_input(&state,slot,&mut config);
            slot
        };
        let report = {
            let mut eng = eng_arc.lock().map_err(|e| e.to_string())?;
            eng.set_config(config.clone())
        };
        let mut rt = rt_arc.lock().map_err(|e| e.to_string())?;
        if config.enabled || config.mouse_enabled {
            if rt.running_for(active_slot) {
                rt.update_config(config);
            } else {
                rt.start(active_slot, config);
            }
        } else if rt.is_running() {
            rt.stop();
        }
        Ok(report)
    })
    .await
    .map_err(|e| format!("Configure PC Mode failed: {e}"))?
}

#[tauri::command]
async fn detect_foreground_game(store: tauri::State<'_, AppStore>) -> Result<ForegroundGameMatch, String> {
    let state_arc = Arc::clone(&store.state);
    tauri::async_runtime::spawn_blocking(move || {
        let games: Vec<voltgeist_protocol::GameEntry> = state_arc
            .lock()
            .map_err(|e| e.to_string())?
            .games
            .iter()
            .map(|g| voltgeist_protocol::GameEntry {
                id: g.id.clone(),
                title: g.title.clone(),
                platform: g.platform.clone(),
                install_dir: g.install_dir.clone(),
                profile_name: g.profile_name.clone(),
                genre: g.genre.clone(),
                accent_hex: g.accent_hex.clone(),
                matched_catalog_id: g.matched_catalog_id.clone(),
                launch_uri: String::new(),
                exe_path: g.exe_path.clone(),
                cover_data_uri: None,
                hero_data_uri: None,
                logo_data_uri: None,
            })
            .collect();
        Ok(pcmode_detect_currently_playing_game(&games))
    })
    .await
    .map_err(|e| format!("Foreground game detect failed: {e}"))?
}

#[tauri::command]
fn step_virtual_bridge_preview(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<VirtualControllerFrame, String> {
    let snap = player_snapshot(&store, slot_index)?;
    let mut eng = store.pc_mode_engine.lock().map_err(|e| e.to_string())?;
    Ok(eng.process_snapshot(&snap, (0.0, 0.0)))
}

#[tauri::command]
fn get_haptics_telemetry(
    config: HapticsConfig,
    eco_mode: bool,
) -> HapticsTelemetrySnapshot {
    compute_haptics_telemetry(&config, eco_mode)
}

#[tauri::command]
async fn trigger_soundboard_haptic(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    preset: SoundboardPreset,
    config: HapticsConfig,
) -> Result<SoundboardResult, String> {
    let state_arc = Arc::clone(&store.state);
    tauri::async_runtime::spawn_blocking(move || {
        let state = state_arc.lock().map_err(|e| e.to_string())?;
        let slot = state
            .slots
            .iter()
            .find(|s| s.slot_index == slot_index)
            .ok_or_else(|| format!("slot P{slot_index} not found"))?;
        let eco_mode = slot.eco_mode;
        drop(state);
        haptics_trigger_soundboard(slot_index, preset, &config, eco_mode)
    })
    .await
    .map_err(|e| format!("Soundboard haptic failed: {e}"))?
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct ExportedSetupEnvelope {
    format: String,
    version: u32,
    name: String,
    game_tag: String,
    payload: StudioApplyPayload,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct ImportedSetupSummary {
    name: String,
    game_tag: String,
    remap_count: usize,
    macro_count: usize,
    message: String,
}

#[tauri::command]
fn get_diagnostics_metrics(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<TesterMetricsReport, String> {
    let diag = store.diagnostics.lock().map_err(|e| e.to_string())?;
    let diag = diag.get(slot_index.wrapping_sub(1) as usize).ok_or("Invalid player")?;
    Ok(diag.report(slot_index))
}

#[tauri::command]
fn record_tester_sample(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    delta_ms: Option<f32>,
) -> Result<TesterMetricsReport, String> {
    let snap = player_snapshot(&store, slot_index)?;
    let mut diag = store.diagnostics.lock().map_err(|e| e.to_string())?;
    let diag = diag.get_mut(slot_index.wrapping_sub(1) as usize).ok_or("Invalid player")?;
    Ok(diag.record_sample(&snap, delta_ms))
}

#[tauri::command]
fn run_hardware_calibration(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    action: String,
) -> Result<TesterMetricsReport, String> {
    let snap = player_snapshot(&store, slot_index)?;
    let mut diag = store.diagnostics.lock().map_err(|e| e.to_string())?;
    let diag = diag.get_mut(slot_index.wrapping_sub(1) as usize).ok_or("Invalid player")?;
    if !snap.connected && action != "reset_tester" {
        return Err("Connect the selected player first.".into());
    }
    let report = match action.as_str() {
        "sticks" => diag.calibrate_sticks(&snap),
        "triggers" => diag.calibrate_triggers(&snap),
        "gyro" => return Err("Gyroscope data is unavailable through XInput.".into()),
        "reset_tester" => diag.reset_session(slot_index),
        other => return Err(format!("Unsupported calibration action '{other}'")),
    };
    Ok(report)
}

#[tauri::command]
fn inspect_keylinker_bits(raw_hex: String) -> Result<Vec<DescriptorBitField>, String> {
    inspect_descriptor_bits(&raw_hex)
}

#[tauri::command]
fn list_settings_backups() -> Vec<SettingsBackupSnapshot> {
    list_backups()
}

#[tauri::command]
fn restore_settings_backup(
    store: tauri::State<'_, AppStore>,
    snapshot_id: String,
) -> Result<SettingsBackupSnapshot, String> {
    let restored = restore_backup(&snapshot_id)?;
    *store.last_backup.lock().map_err(|e| e.to_string())? = Some(restored.clone());
    Ok(restored)
}

#[tauri::command]
fn export_setup_json(
    name: String,
    game_tag: String,
    payload: StudioApplyPayload,
) -> Result<String, String> {
    let envelope = ExportedSetupEnvelope {
        format: "voltgeist-setup".into(),
        version: 1,
        name: if name.trim().is_empty() {
            "Custom Setup".into()
        } else {
            name.trim().into()
        },
        game_tag: if game_tag.trim().is_empty() {
            "General".into()
        } else {
            game_tag.trim().into()
        },
        payload,
    };
    serde_json::to_string_pretty(&envelope).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_setup_json(raw_json: String) -> Result<ImportedSetupSummary, String> {
    let env: ExportedSetupEnvelope =
        serde_json::from_str(&raw_json).map_err(|e| format!("Invalid setup JSON: {e}"))?;
    if (env.format != "voltgeist-setup" && env.format != concat!("x20", "ctl-setup")) || env.version != 1 {
        return Err("Unsupported setup format (expected voltgeist-setup v1)".into());
    }
    let remap_count = env.payload.remaps.len();
    let macro_count = env.payload.macros.len();
    Ok(ImportedSetupSummary {
        name: env.name.clone(),
        game_tag: env.game_tag.clone(),
        remap_count,
        macro_count,
        message: format!(
            "Imported '{}' ({remap_count} remaps, {macro_count} macro slots)",
            env.name
        ),
    })
}

#[tauri::command]
async fn community_list_items(
    store: tauri::State<'_, AppStore>,
    kind_filter: Option<String>,
    account_id: String,
) -> Result<CommunityFeedResponse, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        Ok(hub.list_items_live(kind_filter.as_deref(), &account_id))
    })
    .await
    .map_err(|e| format!("Community list failed: {e}"))?
}

#[tauri::command]
async fn community_pulse(store: tauri::State<'_, AppStore>) -> Result<usize, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        Ok(hub.pulse_online())
    })
    .await
    .map_err(|e| format!("Community pulse failed: {e}"))?
}

#[tauri::command]
async fn community_upload_item(
    store: tauri::State<'_, AppStore>,
    account_id: String,
    kind: String,
    title: String,
    author: String,
    game_tag: String,
    payload_json: String,
    target_model: Option<String>,
    target_mode: Option<String>,
) -> Result<CommunityActionResult, String> {
    let _ = author;
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let author = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        Ok(hub.upload_item_for_model(
            &account_id,
            &kind,
            &title,
            &author,
            &game_tag,
            &payload_json,
            target_model.as_deref(),
            target_mode.as_deref(),
        ))
    })
    .await
    .map_err(|e| format!("Community upload failed: {e}"))?
}

#[tauri::command]
async fn community_vote_item(
    store: tauri::State<'_, AppStore>,
    account_id: String,
    item_id: String,
) -> Result<CommunityActionResult, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        Ok(hub.vote_item(&account_id, &item_id))
    })
    .await
    .map_err(|e| format!("Community vote failed: {e}"))?
}

#[tauri::command]
async fn community_install_item(
    store: tauri::State<'_, AppStore>,
    account_id: String,
    item_id: String,
) -> Result<CommunityActionResult, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let _handle = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        Ok(hub.install_item(&account_id, &item_id))
    })
    .await
    .map_err(|e| format!("Community install failed: {e}"))?
}

#[tauri::command]
fn community_list_chat(store: tauri::State<'_, AppStore>) -> Result<Vec<PublicChatMessage>, String> {
    let hub = store.community.lock().map_err(|e| e.to_string())?;
    Ok(hub.list_chat())
}

#[tauri::command]
async fn community_send_chat(
    store: tauri::State<'_, AppStore>,
    author: String,
    body: String,
) -> Result<Vec<PublicChatMessage>, String> {
    let _ = author;
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        let author = hub.get_local_identity().map(|profile| profile.handle)
            .filter(|h| !h.trim().is_empty()).ok_or_else(|| "Claim a Voltgeist handle first.".to_string())?;
        hub.send_public_chat(&author, &body)
    })
    .await
    .map_err(|e| format!("Send chat failed: {e}"))?
}

#[tauri::command]
fn community_validate_avatar(bytes: Vec<u8>) -> AvatarValidationResult {
    validate_avatar_bytes(&bytes)
}

#[tauri::command]
fn ask_voltgeist_agent(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    prompt: String,
) -> Result<AgentResponse, String> {
    let state = store.state.lock().map_err(|e| e.to_string())?;
    let slot = state
        .slots
        .iter()
        .find(|s| s.slot_index == slot_index)
        .or_else(|| state.slots.first())
        .cloned();
    drop(state);
    Ok(recommend_for_prompt_with_standby(&prompt, slot.as_ref()))
}

#[tauri::command]
async fn ble_transmit_packets(
    device_address: String,
    packets_hex: Vec<String>,
) -> Result<BleGattTransferReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        transmit_ble_keylinker_packets(&device_address, &packets_hex)
    })
    .await
    .map_err(|e| format!("BLE transmit failed: {e}"))?
}

#[tauri::command]
async fn start_pc_mode_runtime(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    config: PcModeConfig,
) -> Result<PcModeRuntimeStatus, String> {
    let rt_arc = Arc::clone(&store.pc_mode_runtime);
    let mut config=config;
    {
        let state=store.state.lock().map_err(|e|e.to_string())?;
        scope_pc_input(&state,slot_index,&mut config);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut rt = rt_arc.lock().map_err(|e| e.to_string())?;
        Ok(rt.start(slot_index, config))
    })
    .await
    .map_err(|e| format!("Start PC Mode failed: {e}"))?
}

#[tauri::command]
async fn stop_pc_mode_runtime(store: tauri::State<'_, AppStore>) -> Result<PcModeRuntimeStatus, String> {
    let rt_arc = Arc::clone(&store.pc_mode_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let mut rt = rt_arc.lock().map_err(|e| e.to_string())?;
        Ok(rt.stop())
    })
    .await
    .map_err(|e| format!("Stop PC Mode failed: {e}"))?
}

#[tauri::command]
fn get_pc_mode_runtime_status(
    store: tauri::State<'_, AppStore>,
) -> Result<PcModeRuntimeStatus, String> {
    let rt = store.pc_mode_runtime.lock().map_err(|e| e.to_string())?;
    Ok(rt.status())
}

#[tauri::command]
async fn start_wasapi_haptics(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    config: HapticsConfig,
    eco_mode: bool,
) -> Result<WasapiLoopbackStatus, String> {
    let slot_eco = store
        .state
        .lock()
        .ok()
        .and_then(|st| st.slots.iter().find(|s| s.slot_index == slot_index).map(|s| s.eco_mode))
        .unwrap_or(false);
    let effective_eco = eco_mode || slot_eco;
    let rt_arc = Arc::clone(&store.wasapi_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let mut rt = rt_arc.lock().map_err(|e| e.to_string())?;
        Ok(rt.start(slot_index, config, effective_eco))
    })
    .await
    .map_err(|e| format!("Start WASAPI haptics failed: {e}"))?
}

#[tauri::command]
async fn stop_wasapi_haptics(store: tauri::State<'_, AppStore>) -> Result<WasapiLoopbackStatus, String> {
    let rt_arc = Arc::clone(&store.wasapi_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        let mut rt = rt_arc.lock().map_err(|e| e.to_string())?;
        Ok(rt.stop())
    })
    .await
    .map_err(|e| format!("Stop WASAPI haptics failed: {e}"))?
}

#[tauri::command]
fn get_wasapi_haptics_status(
    store: tauri::State<'_, AppStore>,
) -> Result<WasapiLoopbackStatus, String> {
    let rt = store.wasapi_runtime.lock().map_err(|e| e.to_string())?;
    Ok(rt.status())
}

#[tauri::command]
fn update_wasapi_haptics_config(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
    config: HapticsConfig,
    eco_mode: bool,
) -> Result<WasapiLoopbackStatus, String> {
    let rt = store.wasapi_runtime.lock().map_err(|e| e.to_string())?;
    Ok(rt.update_config(slot_index, config, eco_mode))
}

#[tauri::command]
fn set_wasapi_trigger_rumble_owner(
    store: tauri::State<'_, AppStore>,
    owned: bool,
) -> Result<(), String> {
    let rt = store.wasapi_runtime.lock().map_err(|e| e.to_string())?;
    rt.set_trigger_rumble_owner(owned);
    Ok(())
}

#[tauri::command]
async fn community_sync_online(
    store: tauri::State<'_, AppStore>,
    online: bool,
    worker_url: Option<String>,
) -> Result<WorkerHttpResponse, String> {
    let comm_arc = Arc::clone(&store.community);
    tauri::async_runtime::spawn_blocking(move || {
        let mut hub = comm_arc.lock().map_err(|e| e.to_string())?;
        Ok(hub.set_online_mode(online, worker_url))
    })
    .await
    .map_err(|e| format!("Community sync failed: {e}"))?
}

#[tauri::command]
async fn load_local_studio_config() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let dir = voltgeist_community::community_data_dir();
        let mut path = dir.join("voltgeist-studio-draft.json");
        if !path.exists() {
            path = dir.join("x20ctl-studio-draft.json");
        }
        if !path.is_file() {
            return Ok(None);
        }
        let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        Ok(Some(raw))
    })
    .await
    .map_err(|e| format!("Load studio config failed: {e}"))?
}

#[tauri::command]
async fn save_local_studio_config(json: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = voltgeist_community::community_data_dir();
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = dir.join("voltgeist-studio-draft.json");
        let tmp = dir.join(".voltgeist-studio-draft.tmp");
        std::fs::write(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Save studio config failed: {e}"))?
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[tauri::command]
async fn open_external_url(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = url.trim();
        let allowed = trimmed.starts_with("https://")
            || trimmed.starts_with("http://")
            || trimmed.eq_ignore_ascii_case("ms-settings:bluetooth")
            || trimmed.eq_ignore_ascii_case("ms-settings:gaming-gamebar");
        if !allowed {
            return Err("Unsupported external URL scheme".into());
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            std::process::Command::new("explorer.exe")
                .arg(trimmed)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to open link: {e}"))?;
            return Ok(format!("Opened {trimmed}"));
        }
        #[cfg(not(target_os = "windows"))]
        {
            if trimmed.eq_ignore_ascii_case("ms-settings:bluetooth") {
                const BT_LAUNCHERS: &[(&str, &[&str])] = &[
                    ("blueman-manager", &[]),
                    ("gnome-control-center", &["bluetooth"]),
                    ("kcmshell6", &["kcm_bluetooth"]),
                    ("kcmshell5", &["bluedevil"]),
                    ("systemsettings", &["kcm_bluetooth"]),
                    ("blueberry", &[]),
                ];
                for &(bin, args) in BT_LAUNCHERS {
                    if std::process::Command::new(bin).args(args).spawn().is_ok() {
                        return Ok(format!("Opened Linux Bluetooth settings ({bin})"));
                    }
                }
                return Err(
                    "No desktop Bluetooth manager found. Open Bluetooth in your desktop settings or pair via bluetoothctl."
                        .into(),
                );
            }
            if trimmed.eq_ignore_ascii_case("ms-settings:gaming-gamebar") {
                return Err("Xbox Game Bar settings apply to Windows only.".into());
            }
            if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
                let _ = std::process::Command::new("xdg-open").arg(trimmed).spawn();
            }
            Ok(format!("Opened {trimmed}"))
        }
    })
    .await
    .map_err(|e| format!("Open URL failed: {e}"))?
}

#[tauri::command]
fn update_discord_presence(
    store: tauri::State<'_, AppStore>,
    input: DiscordPresenceInput,
) -> DiscordRpcStatus {
    store.discord_rpc.update(input)
}

#[tauri::command]
fn get_discord_presence_status(store: tauri::State<'_, AppStore>) -> DiscordRpcStatus {
    store.discord_rpc.status()
}

#[tauri::command]
fn update_tray_and_taskbar(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    update: TrayStatusUpdate,
) -> Result<(), String> {
    refresh_tray_and_taskbar(&app, &store.tray_controller, update);
    Ok(())
}

#[tauri::command]
fn tray_expand_full_window(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<(), String> {
    show_full_window(&app, &store.tray_controller);
    Ok(())
}

#[tauri::command]
fn tray_hide_popover(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<(), String> {
    hide_popover_to_tray(&app, &store.tray_controller);
    Ok(())
}

#[tauri::command]
fn tray_show_popover(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<(), String> {
    show_quick_tray_popover(&app, &store.tray_controller);
    Ok(())
}

#[tauri::command]
fn tray_reveal_popover(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<(), String> {
    reveal_popover_if_pending(&app, &store.tray_controller);
    Ok(())
}

#[tauri::command]
fn set_tray_popover_mode(
    store: tauri::State<'_, AppStore>,
    enabled: bool,
) -> Result<bool, String> {
    store
        .tray_controller
        .popover_mode_enabled
        .store(enabled, Ordering::SeqCst);
    Ok(enabled)
}

#[tauri::command]
fn get_guide_daemon_config(store: tauri::State<'_, AppStore>) -> GuideDaemonConfig {
    store.guide_daemon.get_config()
}

#[tauri::command]
fn set_guide_daemon_config(
    store: tauri::State<'_, AppStore>,
    config: GuideDaemonConfig,
) -> GuideDaemonConfig {
    store.guide_daemon.set_config(config)
}

#[tauri::command]
async fn sleep_active_controller(
    store: tauri::State<'_, AppStore>,
    slot_index: u8,
) -> Result<String, String> {
    let state_arc = Arc::clone(&store.state);
    let wasapi_arc = Arc::clone(&store.wasapi_runtime);
    tauri::async_runtime::spawn_blocking(move || {
        // Stop haptics, zero rumble motors, and engage Eco standby cleanly
        if let Ok(mut w) = wasapi_arc.lock() {
            let _ = w.stop();
        }
        let _ = voltgeist_transport::set_xinput_rumble_continuous(slot_index.clamp(1, 4), 0, 0);
        let mut target_model: Option<ControllerModelId> = None;
        if let Ok(mut state) = state_arc.lock() {
            if let Some(slot) = state
                .slots
                .iter_mut()
                .find(|s| s.slot_index == slot_index)
            {
                slot.eco_mode = true;
                target_model = Some(slot.model_id);
            }
        }
        if let Some(m) = target_model {
            if m.is_gamesir() {
                let _ = apply_eco_mode_gamesir_hid(m, true);
            } else if !m.is_eightbitdo() && !matches!(m, ControllerModelId::X01 | ControllerModelId::GenericXinput) {
                let _ = apply_eco_mode_ble(true);
            }
        }
        Ok(format!(
            "Slot P{slot_index} motors cleared and Eco sleep standby enabled."
        ))
    })
    .await
    .map_err(|e| format!("Sleep controller failed: {e}"))?
}

#[tauri::command]
async fn resolve_game_art(
    appid: Option<String>,
    title: String,
) -> Result<ResolvedGameArt, String> {
    tauri::async_runtime::spawn_blocking(move || {
        resolve_steam_store_art(appid.as_deref(), &title)
    })
    .await
    .map_err(|e| format!("Game art resolver failed: {e}"))
}

#[tauri::command]
async fn resolve_game_art_pool(
    appid: Option<String>,
    title: String,
    catalog_id: Option<String>,
    install_dir: Option<String>,
    exe_path: Option<String>,
    force_refresh: Option<bool>,
) -> Result<GameArtPool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        protocol_resolve_game_art_pool(
            appid.as_deref(),
            &title,
            catalog_id.as_deref(),
            install_dir.as_deref(),
            exe_path.as_deref(),
            force_refresh.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| format!("Game art pool resolver failed: {e}"))
}

// Only public Atom feeds selected by the app. Never pass a renderer-supplied URL to curl.
fn official_channel(channel:&str)->Result<&'static str,String>{
    Ok(match channel {
        "GameSir" => "UCNDccbcXX0SqzXNLShdBK2g",
        "EasySMX" => "UC22V9yNxi2VxSpvzm9xA7dQ",
        "8BitDo" => "UCq8DaEJTsIzrh0O6nIVzKoQ",
        _ => return Err("Unknown channel".into()),
    })
}

#[tauri::command]
async fn official_video_details(channel:String,id:String)->Result<serde_json::Value,String>{
    let owner=official_channel(&channel)?;
    if id.len()!=11 || !id.bytes().all(|x|x.is_ascii_alphanumeric()||b"-_".contains(&x)){return Err("Invalid video".into())}
    tauri::async_runtime::spawn_blocking(move||{
        let mut cmd=std::process::Command::new("curl");
        #[cfg(windows)] {use std::os::windows::process::CommandExt;cmd.creation_flags(0x0800_0000);}
        let out=cmd.args(["-q","-fsS","--max-time","6","--max-filesize","4194304",&format!("https://www.youtube.com/watch?v={id}")]).output().map_err(|e|e.to_string())?;
        let html=std::str::from_utf8(&out.stdout).map_err(|_|"Invalid metadata")?;
        let data=html.split_once("var ytInitialPlayerResponse = ").ok_or("No player metadata")?.1;
        let v=serde_json::Deserializer::from_str(data).into_iter::<serde_json::Value>().next().ok_or("No details")?.map_err(|_|"Invalid JSON")?;
        let d=&v["videoDetails"];
        let seconds=d["lengthSeconds"].as_str().and_then(|s|s.parse::<u32>().ok()).unwrap_or(0);
        if d["channelId"]!=owner||d["videoId"]!=id||d["isLiveContent"]!=false||d["isLive"]==true||
            !v["microformat"]["playerMicroformatRenderer"]["liveBroadcastDetails"].is_null()||!(1..=600).contains(&seconds){
            return Err("Outside news selection".to_string());
        }
        let title=d["title"].as_str().ok_or("Missing title")?;
        let summary=d["shortDescription"].as_str().unwrap_or("").lines().map(str::trim)
            .filter(|l|l.len()>28&&!l.contains("http")&&!l.starts_with('#')&&!l.eq_ignore_ascii_case(title))
            .take(2).collect::<Vec<_>>().join(" ");
        if summary.is_empty(){return Err("Missing description".into())}
        let mut brief=summary.chars().take(235).collect::<String>();
        if brief.len()<summary.len(){brief.push('…');}
        Ok(serde_json::json!({"title":title,"seconds":seconds,"summary":brief}))
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn controller_feed(channel: String) -> Result<String, String> {
    let id=official_channel(&channel)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = std::process::Command::new("curl");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let output = cmd.args(["-q", "-fsS", "--proto", "=https", "--max-time", "9",
            "--max-filesize", "1048576", &format!("https://www.youtube.com/feeds/videos.xml?channel_id={id}")])
            .output().map_err(|e| e.to_string())?;
        if !output.status.success() || output.stdout.len() > 1048576 {
            return Err("Feed unavailable".into());
        }
        String::from_utf8(output.stdout).map_err(|e| e.to_string())
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn dashboard_backgrounds(titles: Vec<String>) -> Result<Vec<Vec<voltgeist_protocol::artwork::GameWallpaperItem>>,String> {
    tauri::async_runtime::spawn_blocking(move || {
        let enabled=voltgeist_protocol::gamedb::load_gamedb_config().enable_launchbox;
        titles.into_iter().take(50).map(|title| {
            if !enabled { return vec![]; }
            voltgeist_protocol::gamedb::exact_artwork(&title).map(|v|v.wallpapers).unwrap_or_default()
        }).collect()
    }).await.map_err(|e|e.to_string())
}

#[tauri::command]
async fn read_cached_artwork_image(url: String,cache_only:Option<bool>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || if cache_only==Some(true) {
        voltgeist_protocol::artwork::read_picture(&url,true)
    }else{cache_and_read_artwork_data_uri(&url)})
        .await
        .map_err(|e| format!("Artwork cache read failed: {e}"))?
}

#[tauri::command]
async fn prefetch_game_wallpapers(urls: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || prefetch_artwork_urls(&urls))
        .await
        .map_err(|e| format!("Artwork prefetch failed: {e}"))
}

#[tauri::command]
async fn get_artwork_cache_stats() -> Result<ArtworkCacheStats, String> {
    tauri::async_runtime::spawn_blocking(protocol_artwork_cache_stats)
        .await
        .map_err(|e| format!("Artwork cache stats failed: {e}"))
}

#[tauri::command]
async fn get_game_db_status() -> Result<GameDbStatus, String> {
    tauri::async_runtime::spawn_blocking(get_gamedb_status)
        .await
        .map_err(|e| format!("Game database status failed: {e}"))
}

#[tauri::command]
async fn save_game_db_config(config: GameDbProviderConfig) -> Result<GameDbStatus, String> {
    tauri::async_runtime::spawn_blocking(move || save_gamedb_config(&config))
        .await
        .map_err(|e| format!("Save game database config failed: {e}"))?
}

#[tauri::command]
async fn sync_launchbox_database(
    store: tauri::State<'_, AppStore>,
) -> Result<GameDbStatus, String> {
    let state_arc = Arc::clone(&store.state);
    tauri::async_runtime::spawn_blocking(move || {
        let status = sync_launchbox_metadata_db()?;
        if let Ok(mut st) = state_arc.lock() {
            st.catalog_game_count = status.total_known_games;
        }
        Ok(status)
    })
    .await
    .map_err(|e| format!("LaunchBox database sync failed: {e}"))?
}

#[tauri::command]
async fn search_game_databases(
    query: String,
    steam_appid: Option<String>,
) -> Result<Vec<GameDbSearchResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_all_game_databases(&query, steam_appid.as_deref())
    })
    .await
    .map_err(|e| format!("Game database search failed: {e}"))
}

#[tauri::command]
async fn get_live_media_session() -> Result<LiveMediaSession, String> {
    tauri::async_runtime::spawn_blocking(read_live_media_session)
        .await
        .map_err(|e| format!("Media session poll failed: {e}"))
}

#[tauri::command]
async fn control_live_media(action: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || control_live_media_session(&action))
        .await
        .map_err(|e| format!("Media control failed: {e}"))?
}

#[tauri::command]
async fn get_pc_driver_health() -> Result<PcDriverHealth, String> {
    tauri::async_runtime::spawn_blocking(probe_pc_driver_health)
        .await
        .map_err(|e| format!("Driver health probe failed: {e}"))
}

#[tauri::command]
async fn install_vigembus_driver() -> Result<DriverActionResult, String> {
    tauri::async_runtime::spawn_blocking(run_vigembus_install)
        .await
        .map_err(|e| format!("ViGEmBus setup task failed: {e}"))
}

#[tauri::command]
async fn repair_bluetooth_hidhide() -> Result<DriverActionResult, String> {
    tauri::async_runtime::spawn_blocking(run_bt_hidhide_repair)
        .await
        .map_err(|e| format!("Bluetooth repair task failed: {e}"))
}

#[tauri::command]
fn get_disconnect_watchdog_status(
    store: tauri::State<'_, AppStore>,
) -> DisconnectWatchdogSnapshot {
    store.disconnect_watchdog.snapshot()
}

#[tauri::command]
fn set_disconnect_watchdog_monitoring(
    store: tauri::State<'_, AppStore>,
    enabled: bool,
) -> DisconnectWatchdogSnapshot {
    store.disconnect_watchdog.set_monitoring(enabled)
}

#[tauri::command]
async fn run_disconnect_power_audit(
    store: tauri::State<'_, AppStore>,
) -> Result<DisconnectWatchdogSnapshot, String> {
    let watchdog = Arc::clone(&store.disconnect_watchdog);
    tauri::async_runtime::spawn_blocking(move || watchdog.run_full_audit())
        .await
        .map_err(|e| format!("Disconnect power audit failed: {e}"))
}

#[tauri::command]
fn clear_disconnect_watchdog_events(
    store: tauri::State<'_, AppStore>,
) -> DisconnectWatchdogSnapshot {
    store.disconnect_watchdog.clear_events()
}

#[tauri::command]
async fn export_disconnect_report(
    store: tauri::State<'_, AppStore>,
) -> Result<ExportedDiagnosticReport, String> {
    let watchdog = Arc::clone(&store.disconnect_watchdog);
    tauri::async_runtime::spawn_blocking(move || watchdog.export_report())
        .await
        .map_err(|e| format!("Disconnect report export failed: {e}"))?
}

#[tauri::command]
async fn get_overlay_config(store: tauri::State<'_, AppStore>) -> Result<OverlayConfig, String> {
    Ok(store.overlay.get_config())
}

#[tauri::command]
async fn set_overlay_config(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    config: OverlayConfig,
) -> Result<OverlayConfig, String> {
    Ok(store.overlay.update_config(&app, config))
}

#[tauri::command]
async fn toggle_overlay_window(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    enabled: Option<bool>,
) -> Result<OverlayConfig, String> {
    Ok(store.overlay.toggle_enabled(&app, enabled))
}

#[tauri::command]
async fn toggle_overlay_click_through(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<OverlayConfig, String> {
    Ok(store.overlay.toggle_click_through(&app))
}

#[tauri::command]
async fn save_overlay_position(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
    x: i32,
    y: i32,
    game_key: Option<String>,
) -> Result<OverlayConfig, String> {
    Ok(store.overlay.save_position(&app, x, y, game_key))
}

#[tauri::command]
async fn clear_overlay_game_positions(
    app: tauri::AppHandle,
    store: tauri::State<'_, AppStore>,
) -> Result<OverlayConfig, String> {
    Ok(store.overlay.clear_per_game_positions(&app))
}

#[tauri::command]
async fn get_overlay_live_snapshot(
    store: tauri::State<'_, AppStore>,
) -> Result<OverlayLiveSnapshot, String> {
    Ok(build_overlay_live_snapshot(&store.overlay, &store))
}

#[tauri::command]
fn live_rgb_preview() -> Option<[u8; 4]> {
    voltgeist_transport::rgb_effects::preview_frame()
}

#[tauri::command]
fn live_pack(id: String) -> Result<tauri::ipc::Response, String> {
    if id.len() > 32 || !id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_') {
        return Err("Invalid model identifier".into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = exe.with_file_name("ControllerPacks").join(format!("{id}.pack"));
    let bytes = std::fs::read(path).map_err(|_| format!("Missing ControllerPacks/{id}.pack"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

static ARRIVED: std::sync::Once = std::sync::Once::new();

#[tauri::command]
fn first_frame(window: tauri::WebviewWindow) {
    if window.label() != "main" || std::env::args_os().any(|a| a == "--tray") { return; }
    ARRIVED.call_once(|| {
        #[cfg(target_os = "windows")]
        ensure_windows_app_window(&window);
        let _ = window.show();
        #[cfg(target_os = "windows")]
        force_window_foreground(&window);
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    voltgeist_community::migrate_legacy_data_once();
    #[cfg(target_os = "windows")]
    register_windows_app_user_model_id();

    let initial_hw = scan_live_hardware_fast();
    let last_hw_sig = Arc::new(Mutex::new(hardware_signature(&initial_hw)));
    let dismissed_hw_sig = Arc::new(Mutex::new(None::<String>));
    let app_state = Arc::new(Mutex::new(default_app_state()));
    let state_for_bg_scan = Arc::clone(&app_state);
    let state_for_hw_watch = Arc::clone(&app_state);
    let hw_sig_for_watch = Arc::clone(&last_hw_sig);
    let dismissed_for_watch = Arc::clone(&dismissed_hw_sig);
    let tray_controller = Arc::new(TrayController::default());
    let tray_for_setup = Arc::clone(&tray_controller);
    let guide_daemon = Arc::new(GuideDaemonManager::new());
    let guide_for_setup = Arc::clone(&guide_daemon);
    let wasapi_runtime = Arc::new(Mutex::new(WasapiHapticsRuntime::new()));
    let disconnect_watchdog = Arc::new(DisconnectWatchdogManager::new(
        Arc::clone(&app_state),
        Arc::clone(&wasapi_runtime),
    ));
    let discord_rpc = Arc::new(DiscordRpcManager::start(Arc::clone(&app_state)));
    let rpc_for_hw_watch = Arc::clone(&discord_rpc);
    let overlay = Arc::new(OverlayManager::load_or_default());
    let overlay_for_setup = Arc::clone(&overlay);
    let state_for_overlay = Arc::clone(&app_state);

    let builder=tauri::Builder::default()
        .plugin(tauri_plugin_autostart::Builder::new().arg("--tray").build());
    let builder=if desktop::shortcut_available(){
        builder.plugin(tauri_plugin_global_shortcut::Builder::new().build())
    }else{builder};
    builder
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let hidden = std::env::args_os().any(|arg|arg=="--tray");
            if !hidden {
                if let Some(main)=app.get_webview_window("main"){
                    #[cfg(target_os="linux")]
                    if gamescope_session() {
                        // The first Wayland configure can reapply the default maximized state.
                        let _=main.unmaximize();
                        let fullscreen=main.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(350));
                            let _=fullscreen.unmaximize();
                            let _=fullscreen.set_fullscreen(true);
                        });
                    }
                    // Hidden webviews may throttle animation frames.
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(4));
                        first_frame(main);
                    });
                }
            }
            // Boot-phase background game refresh runs quietly during the 4.3s wake intro so newly
            // installed or updated games are ready before the dashboard appears, and ONLY emits IPC
            // when the game list actually changed (zero redundant base64 transfer on unchanged boots).
            let app_scan = app.handle().clone();
            let state_scan = Arc::clone(&state_for_bg_scan);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(350));
                let scanned = scan_installed_games(128);
                let updated_snapshot = if let Ok(mut st) = state_scan.lock() {
                    let prev_ids: Vec<&str> = st.games.iter().map(|g| g.id.as_str()).collect();
                    let next_ids: Vec<&str> = scanned.iter().map(|g| g.id.as_str()).collect();
                    let prev_art = st
                        .games
                        .iter()
                        .filter(|g| g.cover_data_uri.is_some() || g.hero_data_uri.is_some() || g.logo_data_uri.is_some())
                        .count();
                    let next_art = scanned
                        .iter()
                        .filter(|g| g.cover_data_uri.is_some() || g.hero_data_uri.is_some() || g.logo_data_uri.is_some())
                        .count();
                    let changed = prev_ids != next_ids || prev_art != next_art;
                    if changed {
                        st.games = scanned;
                        st.daily_pick = compute_daily_pick(&st.games, 0);
                        Some(st.clone())
                    } else {
                        None
                    }
                } else {
                    None
                };
                if let Some(snapshot) = updated_snapshot {
                    let _ = app_scan.emit("app-state-games-refreshed", snapshot);
                }
            });
            // Fast non-blocking battery & firmware reader across ALL controller transports:
            // - GameSir vendor HID (Report 0x12 + G7 Pro 0x10/A2/E0 across all VID 0x3537 collections)
            // - EasySMX KeyLinker BLE (0x1D power query + SIG Battery Service 0x180F/0x2A19, works on non-RGB pads too)
            // - EasySMX X10 KRLY BLE (fast 0x31 battery-only query + 0x180F/0x2A19 fallback)
            // - Native OS Bluetooth PnP battery (DEVPKEY_Bluetooth_Battery / Linux sysfs) for ALL Bluetooth pads
            let app_bat = app.handle().clone();
            let state_bat = Arc::clone(&state_for_hw_watch);
            let rpc_bat = Arc::clone(&rpc_for_hw_watch);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(350));
                let mut last_gamesir_hid_probe =
                    std::time::Instant::now() - std::time::Duration::from_secs(600);
                let mut last_easysmx_ble_probe =
                    std::time::Instant::now() - std::time::Duration::from_secs(60);
                let mut last_x10_ble_probe =
                    std::time::Instant::now() - std::time::Duration::from_secs(60);
                loop {
                    let targets: Vec<(ControllerModelId, bool, Option<u8>)> = state_bat
                        .lock()
                        .map(|st| {
                            st.slots
                                .iter()
                                .filter(|s| s.connected)
                                .map(|s| (s.model_id, s.model_id.is_gamesir(), s.battery_pct))
                                .collect()
                        })
                        .unwrap_or_default();

                    let main_visible = app_bat
                        .get_webview_window("main")
                        .map(|w| {
                            w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false)
                        })
                        .unwrap_or(false);
                    let overlay_visible = app_bat
                        .get_webview_window("overlay")
                        .map(|w| w.is_visible().unwrap_or(false))
                        .unwrap_or(false);

                    let mut should_reconcile = !targets.is_empty() && (main_visible || overlay_visible);

                    // Respect active gameplay and GameSir Nexus / Connect:
                    // - Zero 0xFFF0 polling while an official GameSir app is open.
                    // - Zero periodic 0xFFF0 polling while hidden in tray with overlay closed
                    //   so 1000-8000 Hz gaming links never suffer USB config interrupts.
                    // - Wired-only GameSir pads only read firmware once on connect.
                    let gs_targets: Vec<(ControllerModelId, Option<u8>)> = targets
                        .iter()
                        .filter(|(_, is_gs, _)| *is_gs)
                        .map(|(m, _, bat)| (*m, *bat))
                        .collect();
                    if !gs_targets.is_empty() && detect_official_gamesir_app().is_none() {
                        let cached_fw = cached_gamesir_telemetry().and_then(|(_, _, fw)| fw);
                        let has_battery_model = gs_targets
                            .iter()
                            .any(|(m, _)| gamesir_model_has_battery(*m));
                        let needs_initial = gs_targets.iter().any(|(m, bat)| {
                            (gamesir_model_has_battery(*m) && bat.is_none()) || cached_fw.is_none()
                        });
                        let elapsed = last_gamesir_hid_probe.elapsed();
                        let should_poll_gs = if needs_initial {
                            elapsed >= std::time::Duration::from_secs(20)
                        } else if !has_battery_model {
                            false
                        } else if main_visible {
                            elapsed >= std::time::Duration::from_secs(45)
                        } else if overlay_visible {
                            elapsed >= std::time::Duration::from_secs(90)
                        } else {
                            false
                        };
                        if should_poll_gs {
                            last_gamesir_hid_probe = std::time::Instant::now();
                            if poll_gamesir_telemetry_fast().is_some() {
                                should_reconcile = true;
                            }
                        }
                    }

                    // Independent fast X10 KRLY battery poll (never mutually exclusive with KeyLinker)
                    let x10_needs_ble = targets.iter().any(|(m, _, bat)| {
                        *m == ControllerModelId::X10
                            && (bat.is_none()
                                || last_x10_ble_probe.elapsed() >= std::time::Duration::from_secs(25))
                    });
                    if x10_needs_ble
                        && last_x10_ble_probe.elapsed() >= std::time::Duration::from_secs(10)
                    {
                        last_x10_ble_probe = std::time::Instant::now();
                        if poll_x10_battery_fast().is_some() {
                            should_reconcile = true;
                        }
                    }

                    // Independent fast KeyLinker + SIG GATT 0x180F battery poll across EasySMX & generic pads
                    let keylinker_needs_ble = targets.iter().any(|(m, is_gs, bat)| {
                        !*is_gs
                            && matches!(
                                m,
                                ControllerModelId::X20Pro
                                    | ControllerModelId::X20
                                    | ControllerModelId::X15
                                    | ControllerModelId::X05Pro
                                    | ControllerModelId::D10
                                    | ControllerModelId::Dune
                                    | ControllerModelId::GenericKeylinker
                            )
                            && (bat.is_none()
                                || last_easysmx_ble_probe.elapsed()
                                    >= std::time::Duration::from_secs(25))
                    });
                    if keylinker_needs_ble
                        && last_easysmx_ble_probe.elapsed() >= std::time::Duration::from_secs(10)
                    {
                        last_easysmx_ble_probe = std::time::Instant::now();
                        if poll_keylinker_battery_fast().is_some() {
                            should_reconcile = true;
                        }
                    }

                    if should_reconcile {
                        let hw = scan_live_hardware_fast();
                        let emitted = state_bat
                            .lock()
                            .ok()
                            .and_then(|mut st| {
                                if reconcile_live_hardware_slots(&mut st, &hw, false) {
                                    Some((st.slots.clone(), st.active_slot))
                                } else {
                                    None
                                }
                            });
                        if let Some((slots, active_slot)) = emitted {
                            rpc_bat.notify_state_changed();
                            let _ = app_bat.emit(
                                "app-state-slots-updated",
                                serde_json::json!({ "slots": slots, "active_slot": active_slot }),
                            );
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_secs(10));
                }
            });

            // Low-overhead physical controller hot-swap watcher (starts after wake intro settles).
            // Automatically swaps EasySMX <-> GameSir slots and pushes Discord Rich Presence even
            // while Voltgeist is minimized to the system tray or behind a fullscreen game.
            let app_hw = app.handle().clone();
            let state_hw = Arc::clone(&state_for_hw_watch);
            let sig_hw = Arc::clone(&hw_sig_for_watch);
            let dismissed_hw = Arc::clone(&dismissed_for_watch);
            let rpc_hw = Arc::clone(&rpc_for_hw_watch);
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(5600));
                loop {
                    let hw = scan_live_hardware_fast();
                    let next_sig = hardware_signature(&hw);
                    let is_dismissed = dismissed_hw
                        .lock()
                        .map(|mut d| {
                            if d.as_deref() == Some(next_sig.as_str()) {
                                true
                            } else {
                                if d.is_some() {
                                    *d = None;
                                }
                                false
                            }
                        })
                        .unwrap_or(false);
                    if is_dismissed {
                        std::thread::sleep(std::time::Duration::from_millis(2500));
                        continue;
                    }
                    let hw_changed = sig_hw
                        .lock()
                        .map(|mut prev| {
                            if *prev != next_sig {
                                *prev = next_sig;
                                true
                            } else {
                                false
                            }
                        })
                        .unwrap_or(false);
                    if hw_changed {
                        let emitted = if let Ok(mut st) = state_hw.lock() {
                            if reconcile_live_hardware_slots(&mut st, &hw, true) {
                                Some((st.slots.clone(), st.active_slot))
                            } else {
                                None
                            }
                        } else {
                            None
                        };
                        if let Some((slots, active_slot)) = emitted {
                            rpc_hw.notify_state_changed();
                            let _ = app_hw.emit(
                                "app-state-slots-updated",
                                serde_json::json!({ "slots": slots, "active_slot": active_slot }),
                            );
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(2500));
                }
            });
            if let Err(err) = init_system_tray(app, Arc::clone(&tray_for_setup)) {
                eprintln!("System tray init warning: {err}");
                if let Some(main)=app.get_webview_window("main"){
                    let _=main.show();
                }
            }
            if !voltgeist_community::community_data_dir().join("hud-shortcut-off").exists() {
                if let Err(err)=desktop::register_hud(app.handle()){eprintln!("HUD shortcut unavailable: {err}");}
            }
            guide_for_setup.start_background_loop(app.handle().clone(), Arc::clone(&tray_for_setup));
            overlay_for_setup.start_game_position_watcher(app.handle().clone(), state_for_overlay);
            Ok(())
        })
        .manage(AppStore {
            state: app_state,
            last_hw_sig,
            dismissed_hw_sig,
            roll_offset: Arc::new(Mutex::new(0)),
            unlocked_generic_slots: Arc::new(Mutex::new(HashSet::new())),
            last_backup: Arc::new(Mutex::new(None)),
            pc_mode_engine: Arc::new(Mutex::new(PcModeEngine::new())),
            pc_mode_runtime: Arc::new(Mutex::new(PcModeRuntime::new())),
            wasapi_runtime,
            diagnostics: Arc::new(Mutex::new(std::array::from_fn(|_| TesterDiagnosticsEngine::new()))),
            community: Arc::new(Mutex::new(CommunityStore::load_or_init())),
            discord_rpc,
            tray_controller,
            guide_daemon,
            disconnect_watchdog,
            overlay,
        })
        .invoke_handler(tauri::generate_handler![
            live_pack,
            live_rgb_preview,
            eightbitdo_probe,
            eightbitdo_candidate,
            linux_input_status,
            x01_devices,
            x01_bind,
            x01_input,
            get_app_state,
            get_controller_catalog,
            get_discovery_presets,
            get_d10_hardware_insights,
            select_slot,
            add_controller_to_slot,
            remove_slot,
            cycle_slot_finish,
            set_slot_finish,
            cycle_demo_scenario,
            toggle_eco_mode,
            scan_local_games,
            roll_daily_game,
            match_and_add_game,
            get_cached_game_icons,
            probe_keylinker_descriptor,
            run_protocol_self_test,
            scan_live_hardware,
            windows_sources,
            windows_bind,
            poll_xinput_state,
            send_rumble_pulse,
            create_settings_backup,
            verify_and_unlock_generic_writes,
            apply_studio_config,
            get_pc_mode_status,
            configure_pc_mode,
            detect_foreground_game,
            step_virtual_bridge_preview,
            get_haptics_telemetry,
            trigger_soundboard_haptic,
            get_diagnostics_metrics,
            record_tester_sample,
            run_hardware_calibration,
            inspect_keylinker_bits,
            list_settings_backups,
            restore_settings_backup,
            export_setup_json,
            import_setup_json,
            community_list_items,
            community_pulse,
            community_upload_item,
            community_vote_item,
            community_install_item,
            community_list_chat,
            community_send_chat,
            community_validate_avatar,
            ask_voltgeist_agent,
            ble_transmit_packets,
            start_pc_mode_runtime,
            stop_pc_mode_runtime,
            get_pc_mode_runtime_status,
            start_wasapi_haptics,
            stop_wasapi_haptics,
            get_wasapi_haptics_status,
            update_wasapi_haptics_config,
            set_wasapi_trigger_rumble_owner,
            community_sync_online,
            add_custom_game,
            add_custom_folder,
            launch_game,
            first_frame,
            refresh_live_hardware_slots,
            check_for_github_updates,
            install_github_update,
            restart_after_update,
            evaluate_analog_studio_sample,
            encode_analog_studio_code,
            decode_analog_studio_code,
            simulate_pc_macro_sequence,
            get_builtin_vibration_patterns,
            export_haptics_profile_json,
            import_haptics_profile_json,
            sample_ambient_screen_rgb,
            probe_screen_flash_ports,
            upload_screen_rgba,
            upload_screen_animation,
            upload_screen_animation_b64,
            fetch_screen_asset_data_uri,
            ble_read_controller_lighting,
            read_controller_macros,
            ble_apply_lighting_fast,
            ble_start_rgb_effect,
            ble_stop_rgb_effect,
            apply_gamesir_advanced,
            gamesir_probe_hid,
            gamesir_read_bank,
            gamesir_write_bank,
            gamesir_read_lighting,
            gamesir_write_lighting,
            nova_vibration,
            gamesir_preview_profile,
            gamesir_apply_full_config,
            gamesir_read_home_ring,
            gamesir_write_home_ring,
            gamesir_switch_profile,
            gamesir_rumble_test,
            gamesir_calibration_cmd,
            eightbitdo_hid_probe,
            eightbitdo_read_profile,
            eightbitdo_ble_profile,
            eightbitdo_control,
            eightbitdo_preview_profile,
            eightbitdo_write_profile,
            eightbitdo_set_led_theme,
            x10_read_krly_snapshot,
            x10_motor_test,
            x10_factory_reset,
            d10_probe_winusb,
            d10_rumble_test,
            quit_app,
            community_list_channel_chat,
            community_send_channel_chat,
            community_admin_visible,
            community_delete_chat,
            community_list_comments,
            community_add_comment,
            community_delete_comment,
            community_react_chat,
            community_claim_handle,
            community_equip_badge,
            submit_wallpaper,
            community_update_picture,
            get_local_community_identity,
            ble_read_keylinker_probe,
            restart_app,
            open_external_url,
            load_local_studio_config,
            save_local_studio_config,
            window_minimize,
            window_toggle_maximize,
            window_toggle_fullscreen,
            window_close,
            update_discord_presence,
            get_discord_presence_status,
            update_tray_and_taskbar,
            tray_expand_full_window,
            tray_hide_popover,
            tray_show_popover,
            tray_reveal_popover,
            set_tray_popover_mode,
            get_guide_daemon_config,
            set_guide_daemon_config,
            sleep_active_controller,
            resolve_game_art,
            resolve_game_art_pool,
            official_video_details,
            controller_feed,
            dashboard_backgrounds,
            read_cached_artwork_image,
            prefetch_game_wallpapers,
            get_artwork_cache_stats,
            get_game_db_status,
            save_game_db_config,
            sync_launchbox_database,
            search_game_databases,
            get_live_media_session,
            control_live_media,
            get_pc_driver_health,
            install_vigembus_driver,
            repair_bluetooth_hidhide,
            get_disconnect_watchdog_status,
            set_disconnect_watchdog_monitoring,
            run_disconnect_power_audit,
            clear_disconnect_watchdog_events,
            export_disconnect_report,
            desktop::first_local_use,
            desktop::welcome_seen,
            desktop::complete_welcome,
            desktop::desktop_preferences,
            desktop::battery_alert,
            desktop::sample_input,
            get_overlay_config,
            set_overlay_config,
            toggle_overlay_window,
            toggle_overlay_click_through,
            save_overlay_position,
            clear_overlay_game_positions,
            get_overlay_live_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Voltgeist");
}

#[cfg(test)]
mod slot_sync_tests {
    use super::*;
    use voltgeist_transport::{DetectedUsbLink, UsbLinkKind};

    fn empty_state_with_slots(slots: Vec<PlayerSlot>, active_slot: u8) -> AppState {
        AppState {
            slots,
            active_slot,
            games: Vec::new(),
            daily_pick: None,
            catalog_game_count: 800,
            demo_scenario: "LIVE INPUT".into(),
            protocol_verified: true,
            milestone: "V0.029".into(),
        }
    }

    fn report_with_gamesir_g7_pro_8k() -> LiveHardwareReport {
        LiveHardwareReport {
            xinput_slots: vec![XInputSnapshot {
                connected: true,
                battery_pct: Some(92),
                battery_kind: "92%".into(),
                ..XInputSnapshot::disconnected(1)
            }],
            usb_links: vec![DetectedUsbLink {
                kind: UsbLinkKind::UsbOrDongle24G,
                label: "GameSir G7 Pro 8K · 8000 Hz · VID 3537 PID 10C6".into(),
                detail: "GameSir 0xFFF0 HID".into(),
                instance_id: r"USB\VID_3537&PID_10C6\0001".into(),
            }],
            ble_devices: Vec::new(),
            active_transport_summary: String::new(),
            ota_service_blocked: true,
        }
    }

    #[test]
    fn multi_pad_scan_never_clones_the_first_model_onto_other_players() {
        let mut hw = report_with_gamesir_g7_pro_8k();
        hw.xinput_slots.push(XInputSnapshot {connected:true,..XInputSnapshot::disconnected(2)});
        let slots = build_slots_from_report(&hw);
        assert_eq!(slots.len(), 2);
        assert!(slots.iter().all(|s| s.model_id == ControllerModelId::GenericXinput));
    }

    #[test]
    fn eightbitdo_assignment_survives_generic_reconnection() {
        let mut hw = report_with_gamesir_g7_pro_8k();
        hw.usb_links.clear();
        for entry in voltgeist_protocol::controller_catalog().into_iter().filter(|e|e.id.is_eightbitdo()) {
            let slot = make_slot(1,entry.id,None,ConnectionMode::VirtualBridge);
            let mut state = empty_state_with_slots(vec![slot],1);
            reconcile_live_hardware_slots(&mut state,&hw,true);
            assert_eq!(state.slots[0].model_id, entry.id);
            assert!(state.slots[0].connected);
            assert_eq!(
                state.slots[0].native_supported,
                voltgeist_protocol::eightbitdo_native_format_for_model(entry.id).is_some()
            );
        }
    }

    #[test]
    fn pc_input_extensions_are_model_scoped() {
        let s=empty_state_with_slots(vec![
            make_slot(1, ControllerModelId::X01, None, ConnectionMode::UsbWired),
            make_slot(2, ControllerModelId::GamesirG7Pro8k, None, ConnectionMode::UsbWired),
            make_slot(3, ControllerModelId::X20Pro, None, ConnectionMode::UsbWired),
        ],1);
        let mut cfg=PcModeConfig::default();
        for slot in 1..=4 {
            cfg.g7_output_bits=Some(12);
            scope_pc_input(&s,slot,&mut cfg);
            assert_eq!(cfg.g7_output_bits,(slot==2).then_some(12));
            assert_eq!(cfg.x01_slot,(slot==1).then_some(1));
        }
    }

    #[test]
    fn physical_hotswap_from_x20_to_gamesir_replaces_slot_and_preserves_8k_hz() {
        let x20 = make_slot_with_link(
            1,
            ControllerModelId::X20,
            None,
            ConnectionMode::Dongle24G,
            true,
            None,
            None,
        );
        let mut state = empty_state_with_slots(vec![x20], 1);
        let hw = report_with_gamesir_g7_pro_8k();
        let changed = reconcile_live_hardware_slots(&mut state, &hw, true);
        assert!(changed);
        assert_eq!(state.active_slot, 1);
        assert_eq!(state.slots[0].model_id, ControllerModelId::GamesirG7Pro8k);
        assert_eq!(state.slots[0].display_name, "GameSir G7 Pro 8K");
        assert_eq!(state.slots[0].polling_hz, 8000);
    }

    #[test]
    fn manual_controller_pick_is_never_clobbered_when_hardware_is_unchanged() {
        let gs = make_slot(
            1,
            ControllerModelId::GamesirCyclone2,
            None,
            ConnectionMode::Dongle24G,
        );
        let mut state = empty_state_with_slots(vec![gs], 1);
        let x20_hw = LiveHardwareReport {
            xinput_slots: vec![XInputSnapshot {
                connected: true,
                battery_kind: "Wired/Receiver".into(),
                ..XInputSnapshot::disconnected(1)
            }],
            usb_links: vec![DetectedUsbLink {
                kind: UsbLinkKind::UsbOrDongle24G,
                label: "XInput Receiver".into(),
                detail: "2.4 GHz Receiver".into(),
                instance_id: r"USB\VID_045E&PID_028E\1234".into(),
            }],
            ble_devices: Vec::new(),
            active_transport_summary: String::new(),
            ota_service_blocked: true,
        };
        let _ = reconcile_live_hardware_slots(&mut state, &x20_hw, false);
        assert_eq!(state.slots[0].model_id, ControllerModelId::GamesirCyclone2);
        assert_eq!(state.slots[0].display_name, "GameSir Cyclone 2");
    }

    #[test]
    fn generic_xbox_360_xinput_controller_never_falsely_identifies_as_easysmx_x20() {
        let generic_hw = LiveHardwareReport {
            xinput_slots: vec![XInputSnapshot {
                connected: true,
                battery_kind: "Wired".into(),
                ..XInputSnapshot::disconnected(1)
            }],
            usb_links: vec![DetectedUsbLink {
                kind: UsbLinkKind::OtherDongle,
                label: "Xbox 360 / XInput Controller".into(),
                detail: "Standard Xbox 360 / XInput USB transport (VID 045E PID 028E)".into(),
                instance_id: r"USB\VID_045E&PID_028E\1234".into(),
            }],
            ble_devices: Vec::new(),
            active_transport_summary: String::new(),
            ota_service_blocked: true,
        };
        let detected = build_slots_from_report(&generic_hw);
        assert_eq!(detected.len(), 1);
        assert_eq!(detected[0].model_id, ControllerModelId::GenericXinput);
        assert_ne!(detected[0].model_id, ControllerModelId::X20);
    }

    #[test]
    fn pro_reconnect_after_empty_scan() {
        assert!(pro_ble_name("EasySMX X20PRO"));
        assert!(pro_ble_name("X20-Pro"));
        assert!(!pro_ble_name("EasySMX X20"));
        let mut state = empty_state_with_slots(vec![], 1);
        let report = LiveHardwareReport {
            xinput_slots: vec![XInputSnapshot { connected: true,
                battery_kind: "Wired/Receiver".into(), ..XInputSnapshot::disconnected(1) }],
            usb_links: vec![DetectedUsbLink {
                kind: UsbLinkKind::UsbOrDongle24G, label: "Receiver".into(),
                detail: "2.4 GHz Receiver".into(),
                instance_id: r"USB\VID_413D&PID_2131\0001".into(),
            }],
            ble_devices: vec![], active_transport_summary: String::new(), ota_service_blocked: true,
        };
        reconcile_live_hardware_slots(&mut state, &report, true);
        assert_eq!(state.slots.len(), 1);
        let slot = &state.slots[0];
        assert_eq!(slot.model_id, ControllerModelId::X20Pro);
        assert!(slot.connected && slot.has_screen && slot.has_rgb);
    }

    #[test]
    fn white_flash_mode_boot_exposes_x20_pro_screen_slot() {
        let flash_hw = LiveHardwareReport {
            xinput_slots: Vec::new(),
            usb_links: vec![DetectedUsbLink {
                kind: UsbLinkKind::UsbOrDongle24G,
                label: "EasySMX X20 Pro (White Flash Mode)".into(),
                detail: "160x80 LCD Flash Mode USB Serial (VID EEEF PID 268A)".into(),
                instance_id: r"USB\VID_EEEF&PID_268A\0001".into(),
            }],
            ble_devices: Vec::new(),
            active_transport_summary: String::new(),
            ota_service_blocked: true,
        };
        let detected = build_slots_from_report(&flash_hw);
        assert_eq!(detected.len(), 1);
        assert_eq!(detected[0].model_id, ControllerModelId::X20Pro);
        assert!(detected[0].has_screen);
        assert!(detected[0].connected);
    }
}
