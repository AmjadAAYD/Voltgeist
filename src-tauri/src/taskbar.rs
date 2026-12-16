//! Native Windows `ITaskbarList3` progress/status overlay & work-area helper.
//! Displays subtle battery charging progress or red low-battery state directly on
//! the Windows taskbar icon without spamming Windows toast notifications.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskbarBatteryVisual {
    None,
    Normal(u64),
    WarningAmber(u64),
    CriticalRed(u64),
}

pub fn classify_taskbar_battery(
    connected: bool,
    battery_pct: Option<u8>,
    charging: bool,
) -> TaskbarBatteryVisual {
    if !connected {
        return TaskbarBatteryVisual::None;
    }
    let Some(pct) = battery_pct else {
        return TaskbarBatteryVisual::None;
    };
    let clamped = u64::from(pct.min(100));
    if charging {
        TaskbarBatteryVisual::Normal(clamped.max(8))
    } else if clamped <= 20 {
        TaskbarBatteryVisual::CriticalRed(clamped.max(12))
    } else if clamped <= 35 {
        TaskbarBatteryVisual::WarningAmber(clamped)
    } else {
        TaskbarBatteryVisual::Normal(clamped)
    }
}

#[cfg(target_os = "windows")]
pub fn apply_taskbar_progress(
    hwnd_raw: isize,
    connected: bool,
    battery_pct: Option<u8>,
    charging: bool,
    tab_percent: Option<u8>,
) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        ITaskbarList3, TaskbarList, TBPF_ERROR, TBPF_NOPROGRESS, TBPF_NORMAL, TBPF_PAUSED,
    };

    if hwnd_raw == 0 {
        return;
    }
    let visual = match tab_percent {
        Some(0) => TaskbarBatteryVisual::None,
        Some(progress) => TaskbarBatteryVisual::Normal(u64::from(progress.min(100))),
        None => classify_taskbar_battery(connected, battery_pct, charging),
    };
    unsafe {
        struct Apartment;
        impl Drop for Apartment {
            fn drop(&mut self) { unsafe { windows::Win32::System::Com::CoUninitialize() } }
        }
        let _guard = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok().then_some(()).map(|_| Apartment);
        let Ok(taskbar): Result<ITaskbarList3, _> =
            CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        else {
            return;
        };
        let _ = taskbar.HrInit();
        let hwnd = HWND(hwnd_raw as *mut c_void);
        match visual {
            TaskbarBatteryVisual::None => {
                let _ = taskbar.SetProgressState(hwnd, TBPF_NOPROGRESS);
            }
            TaskbarBatteryVisual::Normal(val) => {
                let _ = taskbar.SetProgressState(hwnd, TBPF_NORMAL);
                let _ = taskbar.SetProgressValue(hwnd, val, 100);
            }
            TaskbarBatteryVisual::WarningAmber(val) => {
                let _ = taskbar.SetProgressState(hwnd, TBPF_PAUSED);
                let _ = taskbar.SetProgressValue(hwnd, val, 100);
            }
            TaskbarBatteryVisual::CriticalRed(val) => {
                let _ = taskbar.SetProgressState(hwnd, TBPF_ERROR);
                let _ = taskbar.SetProgressValue(hwnd, val, 100);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn apply_taskbar_progress(
    _hwnd_raw: isize,
    _connected: bool,
    _battery_pct: Option<u8>,
    _charging: bool,
    _tab_percent: Option<u8>,
) {
}

/// Returns `(left, top, right, bottom)` of the Windows primary monitor work area
/// (excluding the Windows taskbar) in physical pixels for Quick Tray Popover anchoring.
#[cfg(target_os = "windows")]
pub fn primary_work_area() -> Option<(i32, i32, i32, i32)> {
    use std::ffi::c_void;
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETWORKAREA, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    };

    unsafe {
        let mut rect = RECT::default();
        if SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some((&mut rect as *mut RECT).cast::<c_void>()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .is_ok()
        {
            return Some((rect.left, rect.top, rect.right, rect.bottom));
        }
    }
    None
}

#[allow(dead_code)]
pub fn parse_x11_net_workarea(stdout: &str) -> Option<(i32, i32, i32, i32)> {
    let rhs = stdout.split('=').nth(1)?;
    let nums: Vec<i32> = rhs
        .split(',')
        .take(4)
        .filter_map(|s| s.trim().parse::<i32>().ok())
        .collect();
    if nums.len() == 4 && nums[2] > 0 && nums[3] > 0 {
        Some((nums[0], nums[1], nums[0] + nums[2], nums[1] + nums[3]))
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
pub fn primary_work_area() -> Option<(i32, i32, i32, i32)> {
    if std::env::var_os("DISPLAY").is_none() {
        return None;
    }
    let out = std::process::Command::new("xprop")
        .args(["-root", "_NET_WORKAREA"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    parse_x11_net_workarea(&String::from_utf8_lossy(&out.stdout))
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn primary_work_area() -> Option<(i32, i32, i32, i32)> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_linux_x11_net_workarea() {
        let raw = "_NET_WORKAREA(CARDINAL) = 0, 32, 1920, 1048, 0, 32, 1920, 1048\n";
        assert_eq!(parse_x11_net_workarea(raw), Some((0, 32, 1920, 1080)));
        assert_eq!(parse_x11_net_workarea("_NET_WORKAREA: not found."), None);
    }

    #[test]
    fn classifies_battery_states_into_taskbar_overlays() {
        assert_eq!(
            classify_taskbar_battery(false, Some(80), false),
            TaskbarBatteryVisual::None
        );
        assert_eq!(
            classify_taskbar_battery(true, None, false),
            TaskbarBatteryVisual::None
        );
        assert_eq!(
            classify_taskbar_battery(true, Some(15), false),
            TaskbarBatteryVisual::CriticalRed(15)
        );
        assert_eq!(
            classify_taskbar_battery(true, Some(5), false),
            TaskbarBatteryVisual::CriticalRed(12)
        );
        assert_eq!(
            classify_taskbar_battery(true, Some(28), false),
            TaskbarBatteryVisual::WarningAmber(28)
        );
        assert_eq!(
            classify_taskbar_battery(true, Some(82), false),
            TaskbarBatteryVisual::Normal(82)
        );
        assert_eq!(
            classify_taskbar_battery(true, Some(18), true),
            TaskbarBatteryVisual::Normal(18)
        );
    }
}
