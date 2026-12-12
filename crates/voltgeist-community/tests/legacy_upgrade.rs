use std::{env, fs, process::Command};

// A new process resets the application's Once guard and keeps test paths
// completely separate from the real user's profile and other tests.
#[test]
fn windows_layout_upgrade() {
    if env::var_os("VOLTGEIST_MIGRATION_CHILD").is_some() {
        voltgeist_community::migrate_legacy_data_once();
        return;
    }
    let root = env::temp_dir().join(format!("vg-upgrade-{}-é", std::process::id()));
    fs::create_dir(&root).unwrap();
    let local = root.join("Local");
    let app = root.join("Roaming");
    let old = local.join("X20Ctl");
    let new = local.join("Voltgeist");
    let run = || {
        assert!(Command::new(env::current_exe().unwrap())
            .args(["--exact", "windows_layout_upgrade"])
            .env("VOLTGEIST_MIGRATION_CHILD", "1")
            .env("LOCALAPPDATA", &local)
            .env("APPDATA", &app)
            .env("HOME", &root)
            .env("XDG_CONFIG_HOME", root.join("cfg"))
            .env("XDG_CACHE_HOME", root.join("cache"))
            .status()
            .unwrap()
            .success());
    };
    fs::create_dir_all(old.join("backups")).unwrap();
    fs::create_dir_all(&new).unwrap();
    fs::create_dir_all(app.join("X20CTL-Vault")).unwrap();
    fs::create_dir_all(app.join("X20Ctl")).unwrap();
    fs::write(old.join("X20CTL.exe"), b"old program").unwrap();
    fs::write(old.join("uninstall.exe"), b"old uninstaller").unwrap();
    fs::write(new.join("uninstall.exe"), b"new uninstaller").unwrap();
    fs::write(old.join("overlay-config.json"), b"old").unwrap();
    fs::write(new.join("overlay-config.json"), b"new").unwrap();
    fs::write(
        app.join("X20CTL-Vault/community-identity.v1.json"),
        b"fixture",
    )
    .unwrap();
    fs::write(app.join("X20Ctl/added-games.json"), b"games").unwrap();
    let draft = br#"{"profiles":[{"name":"Racing","buttons":[1,2],"curves":[0,0.25,1],"macros":[2],"rgb":[1,2,3]}]}"#;
    fs::write(old.join("x20ctl-studio-draft.json"), draft).unwrap();
    fs::write(old.join("backups/手柄.json"), draft).unwrap();
    // Simulate a file blocking creation of a nested backup directory.
    fs::write(new.join("backups"), b"blocked").unwrap();
    run();
    assert!(!new.join(".legacy-import-v1").exists());
    assert_eq!(fs::read(new.join("backups")).unwrap(), b"blocked");
    fs::remove_file(new.join("backups")).unwrap();
    run();
    assert!(new.join(".legacy-import-v1").is_file());
    assert_eq!(fs::read(new.join("backups/手柄.json")).unwrap(), draft);
    assert_eq!(
        fs::read(new.join("voltgeist-studio-draft.json")).unwrap(),
        draft
    );
    assert_eq!(fs::read(new.join("overlay-config.json")).unwrap(), b"new");
    assert_eq!(
        fs::read(new.join("uninstall.exe")).unwrap(),
        b"new uninstaller"
    );
    assert!(!new.join("X20CTL.exe").exists());
    for path in ["X20CTL-Vault", "Voltgeist-Vault"] {
        assert_eq!(
            fs::read(app.join(path).join("community-identity.v1.json")).unwrap(),
            b"fixture"
        );
    }
    assert_eq!(
        fs::read(app.join("Voltgeist/added-games.json")).unwrap(),
        b"games"
    );
    fs::write(new.join("voltgeist-studio-draft.json"), b"edited").unwrap();
    fs::remove_file(new.join("backups/手柄.json")).unwrap();
    run();
    assert_eq!(
        fs::read(new.join("voltgeist-studio-draft.json")).unwrap(),
        b"edited"
    );
    assert!(!new.join("backups/手柄.json").exists());
    assert_eq!(
        fs::read(old.join("x20ctl-studio-draft.json")).unwrap(),
        draft
    );
    assert_eq!(fs::read(old.join("backups/手柄.json")).unwrap(), draft);
    fs::remove_dir_all(root).unwrap();
}
