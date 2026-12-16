use voltgeist_protocol::eightbitdo::{
    eightbitdo_device_from_vid_pid, eightbitdo_native_format_for_model, Format, Profile,
    EIGHTBITDO_VID,
};
use voltgeist_protocol::{controller_catalog, ControllerModelId as Model};

#[test]
fn upstream_ultimate2_blank_config_is_lossless() {
    // MiguelSanzBr/8bitdo-ultimate2-linux/tests/fixtures/blank_config.bin (MIT).
    let blank = include_bytes!("fixtures/ultimate2-blank.bin");
    let p = Profile::decode(Format::Ultimate2, blank).unwrap();
    assert_eq!(p.active(), 3);
    assert_eq!(p.encode(), blank.as_slice());
    assert!(Profile::decode(Format::Radio, blank).is_err());
    let mut edited = p.clone();
    edited.palette_v2(0, [0x123456; 24]).unwrap();
    for (offset, data) in p.changes(&edited).unwrap() {
        assert!(offset >= 1292 && offset + data.len() <= 1392);
    }
    assert_eq!(edited.gyro_v2(1).unwrap(), p.gyro_v2(1).unwrap());
    assert!(edited.select(0).is_err());
}

#[test]
fn six_model_mapping_matches_repository_evidence() {
    use Model::*;
    for (pid, model, id) in [
        (0x310b, EightbitdoUltimate2Wireless, "ultimate_2_wireless"),
        (0x310a, EightbitdoUltimate2c, "ultimate_2c"),
        (0x6007, EightbitdoUltimateBt, "ultimate_bt"),
        (0x3012, EightbitdoUltimate24g, "ultimate_24g"),
        (0x6003, EightbitdoPro2, "pro_2"),
        (0x200f, EightbitdoUltimate3Mode, "ultimate_3mode"),
    ] {
        assert_eq!(
            eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, pid),
            Some(model)
        );
        assert_eq!(
            serde_json::to_value(model).unwrap(),
            format!("eightbitdo_{id}")
        );
        let device = controller_catalog()
            .into_iter()
            .find(|d| d.id == model)
            .unwrap();
        assert_eq!(device.vendor, "8BitDo");
        assert!(!device.keylinker_capable);
        assert_eq!(
            device.native_supported,
            eightbitdo_native_format_for_model(model).is_some()
        );
        for finish in device.finishes {
            for path in [finish.front_image, finish.rear_image] {
                let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../../public")
                    .join(path.trim_start_matches('/'));
                assert!(file.is_file(), "missing {path}");
            }
        }
    }
}

#[test]
fn v1_repository_crc_vector_and_truncation() {
    let mut r = vec![0; 64];
    r[..6].copy_from_slice(&[2, 4, 4, 0, 2, 0]);
    r[6] = 45;
    r[10..14].copy_from_slice(&1652u32.to_le_bytes());
    let mut all = vec![r; 37];
    for (n, frame) in all.iter_mut().enumerate() {
        frame[14..18].copy_from_slice(&((n * 45) as u32).to_le_bytes());
    }
    all[36][6] = 32;
    // Verified against 8BitDoAdvance.dll: V1 Bluetooth packet headers use CRC-16/MODBUS (0xA001).
    let msg = b"123456789";
    assert_eq!(voltgeist_protocol::eightbitdo::crc16(msg), 0x4b37);
    all[0][18..27].copy_from_slice(msg);
    let crc = voltgeist_protocol::eightbitdo::crc16(&all[0][18..63]);
    all[0][8..10].copy_from_slice(&crc.to_le_bytes());
    let p = Format::Bluetooth.decode_replies(&all).unwrap();
    assert_eq!(&p.encode()[..9], msg);
    assert!(Format::Bluetooth.decode_replies(&all[..36]).is_err());
    all[0][18] ^= 1;
    assert!(Format::Bluetooth.decode_replies(&all).is_err());
}
