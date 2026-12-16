use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;

const HUD_KEY: &str = "Ctrl+Alt+O";
pub fn shortcut_available()->bool {
    !cfg!(target_os="linux") || std::env::var_os("DISPLAY").is_some()
}
pub fn register_hud(app: &AppHandle) -> Result<(), String> {
    if !shortcut_available(){return Ok(())}
    app.global_shortcut()
        .on_shortcut(HUD_KEY, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                app.state::<crate::AppStore>()
                    .overlay
                    .toggle_enabled(app, None);
            }
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_preferences(
    app: AppHandle,
    startup: Option<bool>,
    shortcut: Option<bool>,
) -> Result<(bool, bool), String> {
    let auto = app.autolaunch();
    if let Some(on) = startup {
        if on { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())?;
    }
    if let Some(on) = shortcut.filter(|_|shortcut_available()) {
        if on != app.global_shortcut().is_registered(HUD_KEY) {
            if on {
                register_hud(&app)?;
            } else {
                app.global_shortcut()
                    .unregister(HUD_KEY)
                    .map_err(|e| e.to_string())?;
            }
        }
        let path = voltgeist_community::community_data_dir().join("hud-shortcut-off");
        if on {
            if path.exists() {
                std::fs::remove_file(path).map_err(|e| e.to_string())?;
            }
        } else {
            std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(path, b"1").map_err(|e| e.to_string())?;
        }
    }
    Ok((
        auto.is_enabled().map_err(|e| e.to_string())?,
        shortcut_available() && app.global_shortcut().is_registered(HUD_KEY),
    ))
}

#[tauri::command]
pub fn battery_alert(app: AppHandle, slot: u8, level: u8) -> Result<(), String> {
    if !(1..=4).contains(&slot) || level > 100 {
        return Err("Invalid battery reading".into());
    }
    let text = if level == 100 {
        "Fully charged"
    } else {
        "Low battery"
    };
    app.notification()
        .builder()
        .title(format!("Voltgeist • P{slot}"))
        .body(format!("{text} · {level}%"))
        .show()
        .map_err(|e| e.to_string())
}

fn markers() -> Vec<std::path::PathBuf> {
    let mut dirs = vec![voltgeist_community::community_data_dir()];
    if let Some(dir) = std::env::var_os("APPDATA") {
        dirs.push(std::path::PathBuf::from(dir).join("Voltgeist-Vault"));
    }
    #[cfg(target_os = "linux")]
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(std::path::PathBuf::from(home).join(".local/state/voltgeist"));
    }
    dirs.into_iter()
        .map(|dir| dir.join("welcome-complete"))
        .collect()
}

#[tauri::command]
pub fn first_local_use() -> u64 {
    use std::time::{SystemTime,UNIX_EPOCH};
    let dir=voltgeist_community::community_data_dir();
    let stamp=dir.join("first-local-use");
    let now=SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let saved=std::fs::read_to_string(&stamp).ok().and_then(|s|s.trim().parse::<u64>().ok());
    let first=markers().into_iter().chain([dir.join("community_cache_v2.json")])
        .filter_map(|path|std::fs::metadata(path).ok()?.created().ok()?.duration_since(UNIX_EPOCH).ok().map(|d|d.as_secs()))
        .chain(saved).filter(|v|*v>0 && *v<=now).min().unwrap_or(now);
    if saved!=Some(first) && std::fs::create_dir_all(dir).is_ok(){let _=std::fs::write(stamp,first.to_string());}
    first
}

#[tauri::command]
pub fn welcome_seen() -> bool {
    markers().iter().any(|file| file.is_file())
}
#[tauri::command]
pub fn complete_welcome() -> Result<(), String> {
    let mut written = false;
    for file in markers() {
        written |= std::fs::create_dir_all(file.parent().unwrap())
            .and_then(|_| std::fs::write(file, b"1"))
            .is_ok();
    }
    if written {
        Ok(())
    } else {
        Err("Unable to save welcome preferences".into())
    }
}

#[derive(serde::Serialize)]
pub struct Sample {
    left: f32,
    right: f32,
    changes: u32,
    elapsed: f64,
}

#[tauri::command]
pub async fn sample_input(slot: u8) -> Result<Sample, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let mut sample = Sample {
            left: 0.,
            right: 0.,
            changes: 0,
            elapsed: 0.,
        };
        let mut last = None;
        while started.elapsed().as_millis() < 100 {
            let input = voltgeist_transport::poll_motion_sample(slot);
            if !input.connected {
                return Err("Connect the selected controller before starting.".to_owned());
            }
            if last.is_some_and(|p| p != input.packet_number) {
                sample.changes += 1;
            }
            last = Some(input.packet_number);
            sample.left = sample
                .left
                .max(input.left_stick_x.hypot(input.left_stick_y));
            sample.right = sample
                .right
                .max(input.right_stick_x.hypot(input.right_stick_y));
            std::thread::sleep(std::time::Duration::from_micros(500));
        }
        sample.elapsed = started.elapsed().as_secs_f64() * 1000.;
        Ok(sample)
    })
    .await
    .map_err(|e| e.to_string())?
}
