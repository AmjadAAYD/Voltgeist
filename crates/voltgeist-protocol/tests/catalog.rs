use std::{collections::HashSet, path::Path};
use voltgeist_protocol::{controller_catalog, make_slot, ConnectionMode, ControllerModelId};

#[test]
fn every_catalog_entry_constructs_every_player_without_inventing_a_connection() {
    let entries = controller_catalog();
    let mut ids = HashSet::new();
    assert_eq!(entries.len(), 21);
    for entry in entries {
        let id = serde_json::to_string(&entry.id).unwrap();
        assert!(ids.insert(id.clone()), "duplicate {id}");
        assert_eq!(
            serde_json::from_str::<ControllerModelId>(&id).unwrap(),
            entry.id
        );
        for player in 1..=4 {
            for mode in [
                ConnectionMode::UsbWired,
                ConnectionMode::BluetoothBle,
                ConnectionMode::Dongle24G,
                ConnectionMode::VirtualBridge,
            ] {
                let slot = make_slot(player, entry.id, None, mode);
                assert_eq!(slot.model_id, entry.id);
                assert_eq!(slot.slot_index, player);
                assert_eq!(slot.display_name, entry.name);
                assert_eq!(slot.native_supported, entry.native_supported);
                assert!(!slot.connected);
                assert!(slot.battery_pct.is_none());
                assert_eq!(slot.polling_hz, 0);
            }
        }
    }
}

#[test]
fn every_finish_has_packaged_artwork() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../public");
    for entry in controller_catalog() {
        let mut finishes = HashSet::new();
        let mut paths = vec![entry.image_path, entry.rear_image_path];
        for finish in entry.finishes {
            assert!(finishes.insert(finish.id), "duplicate finish on {}", entry.name);
            paths.extend([finish.front_image, finish.rear_image]);
        }
        for path in paths {
            assert!(path.starts_with("/controllers/"), "{path}");
            let file = root.join(path.trim_start_matches('/'));
            assert!(file.is_file(), "{} missing {path}", entry.name);
            assert!(file.metadata().unwrap().len() > 1000, "{path}");
        }
    }
}
