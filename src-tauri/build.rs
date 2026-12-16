fn main() {
    for asset in ["icons/icon.ico", "icons/icon.png", "icons/tray-active.png"] {
        println!("cargo:rerun-if-changed={asset}");
    }
    tauri_build::build()
}
