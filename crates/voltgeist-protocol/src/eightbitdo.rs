//! Lossless 8BitDo native HID configuration codecs (V1 Bluetooth / V1 Radio / V2 Ultimate 2).
//! Hard-blocks all firmware-flash, bootloader, and unprompted mode-switch opcodes.
use crate::{ControllerFinish, ControllerModelId as Model};
use serde::{Deserialize, Serialize};

pub const EIGHTBITDO_VID: u16 = 0x2dc8;
pub const ENABLED: u32 = 0x20200911;
/// Older Pro 2 (PID 0x6003) firmware uses 0x20190911 as the slot/section enable flag.
pub const ENABLED_PRO2_LEGACY: u32 = 0x20190911;
pub const CHUNK: usize = 45;

pub const CMD_DEVICE_INFO: u16 = 0x0100;
pub const CMD_WRITE_PROFILE: u16 = 0x0001;
pub const CMD_READ_PROFILE: u16 = 0x0002;
pub const CMD_COMMIT_PROFILE: u16 = 0x0006;
pub const CMD_REPORT_TOGGLE: u16 = 0x0007;
pub const CMD_SET_LED_THEME: u16 = 0x0040;
pub const CMD_GET_LED_THEME: u16 = 0x0041;
pub const COMMIT_SUB_V2: u16 = 0x0123;
pub const COMMIT_SUB_V1: u16 = 0x0015;

/// Internal device PID reported by CMD_INFO (0x0100) for Ultimate 2 Wireless over shared USB PID 0x310B.
pub const ULTIMATE2_WIRELESS_INTERNAL_PID: u16 = 0x6012;

pub fn eightbitdo_device_from_vid_pid(vid: u16, pid: u16) -> Option<Model> {
    if vid != EIGHTBITDO_VID {
        return None;
    }
    use Model::*;
    Some(match pid {
        0x310b | 0x6012 | 0x6013 => EightbitdoUltimate2Wireless,
        0x310a | 0x301b..=0x301d => EightbitdoUltimate2c,
        0x6007 => EightbitdoUltimateBt,
        // 0x3012 = Ultimate 2.4G wired/D-mode, 0x3013 = PID_Ultimate2_4RR (2.4G receiver config mode)
        0x3012 | 0x3013 => EightbitdoUltimate24g,
        // 0x6003 = Pro 2 original, 0x6006 = Pro 2 CY, 0x3010 = Pro 2 Wired
        0x6003 | 0x6006 | 0x3010 => EightbitdoPro2,
        0x200f | 0x202f => EightbitdoUltimate3Mode,
        // 0x3106 is shared XInput across multiple models; 0x3109 is idle receiver with no linked pad.
        _ => return None,
    })
}

/// Returns true if the given 8BitDo PID expects CRC-16/MODBUS (0xA001) in packet headers.
/// Verified from 8BitDoAdvance.dll: PIDs 0x3010, 0x3011, 0x3109, 0x6006, 0x6007 and Ultimate 2
/// use MODBUS packet CRCs; older Pro 2 (0x6003) and Ultimate 2.4G (0x3012/0x3013) use 0.
pub fn eightbitdo_pid_uses_header_crc(pid: u16, format: Format) -> bool {
    match format {
        Format::Ultimate2 => true,
        Format::Radio => false,
        Format::Bluetooth => !matches!(pid, 0x6003 | 0x3012 | 0x3013),
    }
}

/// Returns true for V1 config PIDs whose 0x81/0x02 channel lives inside the Usage Page 0x0001
/// gamepad collection rather than a dedicated 0xFF00..=0xFFFF vendor usage page.
pub fn eightbitdo_pid_uses_gamepad_config_collection(pid: u16) -> bool {
    matches!(pid, 0x6007 | 0x3012 | 0x3013 | 0x6003 | 0x6006 | 0x3010 | 0x3011)
}

pub fn eightbitdo_native_format_for_model(model: Model) -> Option<Format> {
    match model {
        Model::EightbitdoUltimate2Wireless => Some(Format::Ultimate2),
        Model::EightbitdoUltimateBt | Model::EightbitdoPro2 => Some(Format::Bluetooth),
        Model::EightbitdoUltimate24g => Some(Format::Radio),
        _ => None,
    }
}

pub fn eightbitdo_native_format_for_pid(pid: u16) -> Option<Format> {
    if pid==0x6012 { return None; } // passive DInput only
    eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, pid)
        .and_then(eightbitdo_native_format_for_model)
}
pub fn finishes(folder: &str) -> Vec<ControllerFinish> {
    type Art = std::collections::HashMap<String,Vec<ControllerFinish>>;
    static ART:std::sync::OnceLock<Art>=std::sync::OnceLock::new();
    ART.get_or_init(||serde_json::from_str(include_str!("eightbitdo-art.json")).expect("valid finish registry"))
        .get(folder).cloned().unwrap_or_default()
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Format {
    Bluetooth,
    Radio,
    Ultimate2,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EightBitDoVersionInfo {
    pub firmware: String,
    pub firmware_x100: u16,
    pub beta: u8,
    pub color_code: u8,
    pub pid: Option<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EightBitDoDongleBattery {
    pub battery_pct: u8,
    pub controller_firmware: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct Tuning {
    pub name: Option<String>,
    pub features: Option<u32>,
    pub dynamic: Option<[u32;2]>,
    pub hotwheel: Option<[u32;3]>,
    // Output, activation button, mode, sensitivity and dead compensation.
    pub motion: Option<[u32;5]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EightBitDoSlotSummary {
    pub slot_index: usize,
    pub enabled: bool,
    pub stick_range: [u8; 4],
    pub trigger_range: [u8; 4],
    pub rumble: [f32; 2],
    pub tuning: Tuning,
    pub remaps: Vec<u32>,
    pub palette_rgb: Option<Vec<u32>>,
    pub macro_count: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct EightBitDoProfileSummary {
    pub format: Format,
    pub record_size: usize,
    pub active_slot: u16,
    pub slots: Vec<EightBitDoSlotSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EightBitDoProfilePatch {
    pub active_slot: Option<usize>,
    pub slot_index: usize,
    pub stick_range: Option<[u8; 4]>,
    pub trigger_range: Option<[u8; 4]>,
    pub rumble: Option<[f32; 2]>,
    pub tuning: Option<Tuning>,
    pub remaps: Option<Vec<(usize, u32)>>,
    pub palette_rgb: Option<Vec<u32>>,
    pub macro_v1: Option<EightBitDoMacroV1Write>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EightBitDoMacroV1Write {
    pub bank: usize,
    pub trigger: u32,
    pub steps: Vec<(u16, u16, u8)>,
}

impl Format {
    pub fn size(self) -> usize {
        if self == Self::Ultimate2 {
            1592
        } else {
            1652
        }
    }

    pub fn checksum_for_payload(self, payload: &[u8]) -> u16 {
        match self {
            // Verified against 8BitDoAdvance.dll and physical Ultimate 2 + Ultimate BT captures:
            // packet header CRC uses CRC-16/MODBUS (0xA001), never 0x8408.
            Self::Ultimate2 | Self::Bluetooth => crc16(payload),
            Self::Radio => 0,
        }
    }

    pub fn commit_sub(self) -> u16 {
        if self == Self::Ultimate2 {
            COMMIT_SUB_V2
        } else {
            COMMIT_SUB_V1
        }
    }

    pub fn needs_report_pause(self) -> bool {
        matches!(self, Self::Ultimate2 | Self::Bluetooth)
    }

    /// V1 controllers (Ultimate BT, Ultimate 2.4G, Pro 2) expect full 1652-byte writes.
    pub fn prefers_whole_write(self) -> bool {
        !matches!(self, Self::Ultimate2)
    }

    pub fn read_requests(self) -> impl Iterator<Item = [u8; 64]> {
        self.read_requests_with_crc(self != Self::Radio)
    }

    pub fn read_requests_for_pid(self, pid: u16) -> impl Iterator<Item = [u8; 64]> {
        self.read_requests_with_crc(eightbitdo_pid_uses_header_crc(pid, self))
    }

    pub fn read_requests_with_crc(self, with_crc: bool) -> impl Iterator<Item = [u8; 64]> {
        (0..self.size()).step_by(CHUNK).map(move |offset| {
            let mut packet = [0; 64];
            let n = CHUNK.min(self.size() - offset);
            packet[0] = 0x81;
            let i = if self == Self::Ultimate2 {
                1
            } else {
                packet[1] = (17 + n) as u8;
                2
            };
            packet[i] = 4;
            packet[i + 1] = 2;
            packet[i + 5] = n as u8;
            if with_crc {
                packet[i + 7..i + 9].copy_from_slice(&crc16(&[0; CHUNK][..n]).to_le_bytes());
            }
            packet[i + 9..i + 13].copy_from_slice(&(self.size() as u32).to_le_bytes());
            packet[i + 13..i + 17].copy_from_slice(&(offset as u32).to_le_bytes());
            packet
        })
    }

    /// Reads the 20-byte config header at offset 0 (used to refresh cur_slot on Ultimate 2.4G).
    pub fn header_read_request(self, pid: u16) -> [u8; 64] {
        let mut packet = [0u8; 64];
        let n = 20usize;
        packet[0] = 0x81;
        let i = if self == Self::Ultimate2 {
            1
        } else {
            packet[1] = (17 + n) as u8;
            2
        };
        packet[i] = 4;
        packet[i + 1] = 2;
        packet[i + 5] = n as u8;
        if eightbitdo_pid_uses_header_crc(pid, self) {
            packet[i + 7..i + 9].copy_from_slice(&crc16(&[0; 20]).to_le_bytes());
        }
        packet[i + 9..i + 13].copy_from_slice(&(n as u32).to_le_bytes());
        packet
    }

    /// Encodes minimal dirty-chunk write requests (`cmd = 1, sub = 0`) for the given offset/data pairs.
    pub fn write_requests(self, diff: &[(usize, Vec<u8>)]) -> Result<Vec<[u8; 64]>, &'static str> {
        self.write_requests_with_crc(diff, self != Self::Radio)
    }

    pub fn write_requests_for_pid(
        self,
        pid: u16,
        diff: &[(usize, Vec<u8>)],
    ) -> Result<Vec<[u8; 64]>, &'static str> {
        self.write_requests_with_crc(diff, eightbitdo_pid_uses_header_crc(pid, self))
    }

    pub fn write_requests_with_crc(
        self,
        diff: &[(usize, Vec<u8>)],
        with_crc: bool,
    ) -> Result<Vec<[u8; 64]>, &'static str> {
        let mut out = Vec::with_capacity(diff.len());
        for (offset, chunk) in diff {
            if chunk.is_empty() || chunk.len() > CHUNK || offset + chunk.len() > self.size() {
                return Err("invalid write chunk bounds");
            }
            let mut packet = [0u8; 64];
            let n = chunk.len();
            packet[0] = 0x81;
            let i = if self == Self::Ultimate2 {
                1
            } else {
                packet[1] = (17 + n) as u8;
                2
            };
            packet[i] = 4;
            packet[i + 1..i + 3].copy_from_slice(&CMD_WRITE_PROFILE.to_le_bytes());
            packet[i + 5..i + 7].copy_from_slice(&(n as u16).to_le_bytes());
            let crc = if with_crc { crc16(chunk) } else { 0 };
            packet[i + 7..i + 9].copy_from_slice(&crc.to_le_bytes());
            packet[i + 9..i + 13].copy_from_slice(&(self.size() as u32).to_le_bytes());
            packet[i + 13..i + 17].copy_from_slice(&(*offset as u32).to_le_bytes());
            packet[i + 17..i + 17 + n].copy_from_slice(chunk);
            validate_safe_eightbitdo_packet(&packet)?;
            out.push(packet);
        }
        Ok(out)
    }

    /// Flash-commit packet (`cmd = 6`, `sub = 0x0123` for V2, `sub = 0x0015` for V1).
    /// Prefixed V1 frames carry full header length `0x11` (17 = 1 type byte + 16-byte header).
    pub fn commit_request(self) -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0] = 0x81;
        let i = if self == Self::Ultimate2 {
            1
        } else {
            packet[1] = 17;
            2
        };
        packet[i] = 4;
        packet[i + 1..i + 3].copy_from_slice(&CMD_COMMIT_PROFILE.to_le_bytes());
        packet[i + 3..i + 5].copy_from_slice(&self.commit_sub().to_le_bytes());
        packet
    }

    /// Pause (`enable = false`) or resume (`enable = true`) live input reports during config sessions.
    pub fn report_toggle_request(self, enable: bool) -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0] = 0x81;
        let i = if self == Self::Ultimate2 {
            1
        } else {
            packet[1] = 17;
            2
        };
        packet[i] = 4;
        packet[i + 1..i + 3].copy_from_slice(&CMD_REPORT_TOGGLE.to_le_bytes());
        packet[i + 3] = u8::from(enable);
        packet
    }

    /// Device info query (`cmd = 0x0100`, Ultimate 2 / shared PID 0x310B identification).
    pub fn device_info_request() -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0] = 0x81;
        packet[1] = 4;
        packet[2..4].copy_from_slice(&CMD_DEVICE_INFO.to_le_bytes());
        packet[8..10].copy_from_slice(&0xFFFFu16.to_le_bytes());
        packet
    }

    /// Queries active LED theme (`cmd = 0x41`, Ultimate 2 only).
    pub fn get_led_theme_request() -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0] = 0x81;
        packet[1] = 4;
        packet[2..4].copy_from_slice(&CMD_GET_LED_THEME.to_le_bytes());
        packet[8..10].copy_from_slice(&0xFFFFu16.to_le_bytes());
        packet
    }

    /// Sets active LED theme on Ultimate 2 (`2` Dynamic, `3` Hotwheel, `4` Custom Fire Ring, `5` Off).
    pub fn set_led_theme_request(theme: u8) -> Result<[u8; 64], &'static str> {
        if !(2..=5).contains(&theme) {
            return Err("unsupported 8BitDo LED theme (expected 2..=5)");
        }
        let mut packet = [0u8; 64];
        packet[0] = 0x81;
        packet[1] = 4;
        packet[2..4].copy_from_slice(&CMD_SET_LED_THEME.to_le_bytes());
        packet[4] = theme;
        packet[8..10].copy_from_slice(&0xFFFFu16.to_le_bytes());
        Ok(packet)
    }

    /// Short firmware version & colorway query (`81 05 00 21 01`).
    pub fn version_query_request() -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0..5].copy_from_slice(&[0x81, 0x05, 0x00, 0x21, 0x01]);
        packet
    }

    /// Live 2.4G dongle battery & paired controller firmware query (`81 04 21 01 00 00 06`).
    pub fn dongle_battery_request() -> [u8; 64] {
        let mut packet = [0u8; 64];
        packet[0..7].copy_from_slice(&[0x81, 0x04, 0x21, 0x01, 0x00, 0x00, 0x06]);
        packet
    }

    /// Parses short version reply (`02 22 <fw_le:u16> <beta:u8> ... <color:u8>`).
    pub fn parse_version_reply(reply: &[u8]) -> Option<EightBitDoVersionInfo> {
        if reply.len() >= 7 && reply[0] == 0x02 && reply[1] == 0x22 {
            let fw_x100 = word(reply, 2);
            if fw_x100 == 0 || fw_x100 > 9999 {
                return None;
            }
            let beta = reply[4];
            let color_code = reply[6];
            let firmware = if beta > 0 {
                format!("v{}.{:02}-beta{}", fw_x100 / 100, fw_x100 % 100, beta)
            } else {
                format!("v{}.{:02}", fw_x100 / 100, fw_x100 % 100)
            };
            return Some(EightBitDoVersionInfo {
                firmware,
                firmware_x100: fw_x100,
                beta,
                color_code,
                pid: None,
            });
        }
        // CMD_INFO (0x0100) reply: 02 04 04 00 00 01 | len | crc | total | offset | fw_lo fw_hi beta _ pid_lo pid_hi
        if reply.len() >= 24 && reply[..6] == [2, 4, 4, 0, 0, 1] {
            let fw_x100 = word(reply, 18);
            if fw_x100 == 0 || fw_x100 > 9999 {
                return None;
            }
            let beta = reply[20];
            let pid = word(reply, 22);
            let firmware = if beta > 0 {
                format!("v{}.{:02}-beta{}", fw_x100 / 100, fw_x100 % 100, beta)
            } else {
                format!("v{}.{:02}", fw_x100 / 100, fw_x100 % 100)
            };
            return Some(EightBitDoVersionInfo {
                firmware,
                firmware_x100: fw_x100,
                beta,
                color_code: 0,
                pid: (pid != 0).then_some(pid),
            });
        }
        None
    }

    /// Parses CMD_GET_LED_THEME (0x41) reply: data[0] sits at byte offset 18 after the 18-byte header.
    pub fn parse_led_theme_reply(reply: &[u8]) -> Option<u8> {
        if reply.len() >= 19
            && reply[0] == 0x02
            && reply[1] == 0x04
            && word(reply, 2) == 4
            && word(reply, 4) == CMD_GET_LED_THEME
            && word(reply, 6) >= 1
            && (2..=5).contains(&reply[18])
        {
            return Some(reply[18]);
        }
        None
    }

    /// Parses 2.4G dongle live battery reply (`02 04 04 00 21 01 ...`, byte 18 = battery %, bytes 19..21 = fw).
    pub fn parse_dongle_battery_reply(reply: &[u8]) -> Option<EightBitDoDongleBattery> {
        if reply.len() < 21 || reply[..6] != [0x02, 0x04, 0x04, 0x00, 0x21, 0x01] {
            return None;
        }
        let pct = reply[18];
        if pct == 0 || pct > 100 {
            return None;
        }
        let fw_x100 = word(reply, 19);
        let controller_firmware = if (10..=9999).contains(&fw_x100) {
            Some(format!("v{}.{:02}", fw_x100 / 100, fw_x100 % 100))
        } else {
            None
        };
        Some(EightBitDoDongleBattery {
            battery_pct: pct,
            controller_firmware,
        })
    }

    pub fn decode_replies(self, replies: &[Vec<u8>]) -> Result<Profile, &'static str> {
        let mut data = Vec::with_capacity(self.size());
        for r in replies {
            if r.len() != 64 || r[..6] != [2, 4, 4, 0, 2, 0] || data.len() >= self.size() {
                return Err("unexpected reply");
            }
            let n = word(r, 6) as usize;
            if n != CHUNK.min(self.size() - data.len())
                || dword(r, 10) as usize != self.size()
                || dword(r, 14) as usize != data.len()
            {
                return Err("invalid chunk order, size or offset");
            }
            let payload = &r[18..18 + n];
            let expected = word(r, 8);
            let valid = match self {
                Self::Ultimate2 => expected == crc16(payload),
                Self::Radio => expected == 0,
                // V1 Bluetooth (0x6007/0x6006/0x3010) uses CRC-16/MODBUS (0xA001); older Pro 2 (0x6003) uses 0.
                Self::Bluetooth => expected == 0 || expected == crc16(payload),
            };
            if !valid {
                return Err("bad packet checksum");
            }
            data.extend_from_slice(payload);
        }
        Profile::decode(self, &data)
    }
}

/// Hard safety gate run on EVERY outbound 64-byte 8BitDo HID report before transport write.
/// Strictly allows ONLY verified profile/telemetry/LED opcodes and blocks all bootloader/OTA/mode-switch commands.
pub fn validate_safe_eightbitdo_packet(packet: &[u8; 64]) -> Result<(), &'static str> {
    if packet[0] != 0x81 {
        return Err("invalid 8BitDo HID report ID");
    }
    if packet[..7]==[0x81,17,4,3,0,0x15,0] && packet[7..].iter().all(|b| *b==0) {return Ok(());}
    if packet[..7]==[0x81,17,4,8,0,0xe8,3] && packet[9..].iter().all(|b| *b==0){return Ok(());}
    if (packet[..5]==[0x81,2,0,0x36,0] || packet[..5]==[0x81,3,0,0x38,1] || packet[..5]==[0x81,5,0,0x51,2]) && packet[5..].iter().all(|b| *b==0){return Ok(());}
    // Short version query (81 05 00 21 01)
    if packet[1..5] == [0x05, 0x00, 0x21, 0x01] {
        return Ok(());
    }
    // Short dongle battery query (81 04 21 01 00 00 06)
    if packet[1..7] == [0x04, 0x21, 0x01, 0x00, 0x00, 0x06] {
        return Ok(());
    }
    // Framed command: either V2 (packet[1] == 4) or V1 (packet[2] == 4 with length at packet[1])
    let i = if packet[1] == 4 {
        1
    } else if packet[2] == 4 && packet[1] >= 5 && packet[1] <= 62 {
        2
    } else {
        return Err("blocked non-configuration 8BitDo HID frame");
    };
    let cmd = word(packet, i + 1);
    let sub = word(packet, i + 3);
    match cmd {
        CMD_DEVICE_INFO => {
            if sub == 0 {
                Ok(())
            } else {
                Err("blocked unexpected subcommand on device info query")
            }
        }
        CMD_WRITE_PROFILE | CMD_READ_PROFILE => {
            if sub == 0 {
                Ok(())
            } else {
                Err("blocked unexpected subcommand on read/write")
            }
        }
        CMD_COMMIT_PROFILE => {
            if sub == COMMIT_SUB_V2 || sub == COMMIT_SUB_V1 {
                Ok(())
            } else {
                Err("blocked unverified commit subcommand")
            }
        }
        CMD_REPORT_TOGGLE => {
            if sub <= 1 {
                Ok(())
            } else {
                Err("blocked invalid report toggle subcommand")
            }
        }
        CMD_SET_LED_THEME => {
            if (2..=5).contains(&sub) {
                Ok(())
            } else {
                Err("blocked unsupported LED theme")
            }
        }
        CMD_GET_LED_THEME => {
            if sub == 0 {
                Ok(())
            } else {
                Err("blocked unexpected LED query subcommand")
            }
        }
        _ => Err("blocked disallowed 8BitDo opcode (firmware/bootloader writes are disabled)"),
    }
}
fn word(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn dword(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(b[i..i + 4].try_into().unwrap())
}
fn checksum(bytes: &[u8], poly: u16) -> u16 {
    let mut crc = 0xffff;
    for &x in bytes {
        crc ^= x as u16;
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 != 0 { poly } else { 0 };
        }
    }
    crc
}
pub fn crc16(bytes: &[u8]) -> u16 {
    checksum(bytes, 0xa001)
}

/// 8BitDoAdvance.dll `ANSI_CRC_16_Ultimate2_4`: reflected 0x8408, init 0xFFFF, result byte-swapped.
pub fn crc16_24g(bytes: &[u8]) -> u16 {
    checksum(bytes, 0x8408).swap_bytes()
}

fn is_enabled_flag(flag: u32) -> bool {
    flag == ENABLED || flag == ENABLED_PRO2_LEGACY
}

#[derive(Debug, Clone)]
pub struct Profile {
    format: Format,
    data: Vec<u8>,
}
type Checked<T> = Result<T, &'static str>;
impl Profile {
    pub fn decode(format: Format, bytes: &[u8]) -> Checked<Self> {
        // Active slot: 0..=2 for custom profile; 3 (Ultimate 2), 4 (Ultimate 2.4G), or 6 (Ultimate BT)
        // when the controller's profile LED is off / default profile is active.
        if bytes.len() != format.size() || word(bytes, 18) > 6 {
            return Err("invalid record size or profile");
        }
        Ok(Self {
            format,
            data: bytes.to_vec(),
        })
    }
    pub fn encode(&self) -> Vec<u8> {
        self.data.clone()
    }
    pub fn active(&self) -> u16 {
        word(&self.data, 18)
    }
    fn enable_flag(&self) -> u32 {
        if self.format != Format::Ultimate2
            && (0..3).any(|s| dword(&self.data, s * 4) == ENABLED_PRO2_LEGACY)
        {
            ENABLED_PRO2_LEGACY
        } else {
            ENABLED
        }
    }
    pub fn set_active_raw(&mut self, slot_raw: u16) {
        self.data[18..20].copy_from_slice(&slot_raw.to_le_bytes());
    }
    pub fn select(&mut self, slot: usize) -> Checked<()> {
        if slot >= 3 || !is_enabled_flag(dword(&self.data, slot * 4)) {
            return Err("inactive slot");
        }
        self.data[18..20].copy_from_slice(&(slot as u16).to_le_bytes());
        Ok(())
    }
    fn section(&mut self, slot: usize, start: usize, size: usize) -> Checked<&mut [u8]> {
        if slot >= 3 {
            return Err("profile index");
        }
        let flag = self.enable_flag();
        let i = start + slot * size;
        let b = &mut self.data[i..i + size];
        b[..4].copy_from_slice(&flag.to_le_bytes());
        Ok(&mut b[4..])
    }
    pub fn range(&mut self, slot: usize, triggers: bool, limits: [u8; 4]) -> Checked<()> {
        if limits[0] >= limits[1]
            || limits[2] >= limits[3]
            || (!triggers && limits.iter().any(|&v| v > 128))
        {
            return Err("invalid range");
        }
        self.section(slot, if triggers { 176 } else { 152 }, 8)?
            .copy_from_slice(&limits);
        Ok(())
    }
    pub fn rumble(&mut self, slot: usize, motors: [f32; 2]) -> Checked<()> {
        if motors.iter().any(|m| !(0.0..=1.0).contains(m)) {
            return Err("invalid motor level");
        }
        let b = self.section(slot, 116, 12)?;
        for (i, m) in motors.iter().enumerate() {
            b[i * 4..i * 4 + 4].copy_from_slice(&m.to_le_bytes());
        }
        Ok(())
    }
    pub fn remap(&mut self, slot: usize, key: usize, code: u32) -> Checked<()> {
        let count = if self.format == Format::Ultimate2 {
            22
        } else {
            20
        };
        if key >= count {
            return Err("invalid key");
        }
        self.section(slot, 224, 4 + 4 * count)?[key * 4..key * 4 + 4]
            .copy_from_slice(&code.to_le_bytes());
        Ok(())
    }
    pub fn macro_v1(
        &mut self,
        slot: usize,
        bank: usize,
        trigger: u32,
        steps: &[(u16, u16, u8)],
    ) -> Checked<()> {
        if self.format == Format::Ultimate2 || bank >= 4 || steps.len() > 18 || steps.is_empty() {
            return Err("invalid V1 macro");
        }
        let section = self.section(slot, 476, 392)?;
        section[0] = section[0].max(bank as u8 + 1);
        let b = &mut section[4 + 96 * bank..][..96];
        // Clear stale macro steps before writing so shortening a macro never leaves leftover steps.
        b.fill(0);
        b[..4].copy_from_slice(&trigger.to_le_bytes());
        for (i, (delay, key, kind)) in steps.iter().enumerate() {
            b[4 + i * 2..6 + i * 2].copy_from_slice(&delay.to_le_bytes());
            b[40 + i * 2..42 + i * 2].copy_from_slice(&key.to_le_bytes());
            b[76 + i] = *kind;
        }
        b[94] = steps.len() as u8;
        Ok(())
    }
    pub fn palette_v2(&mut self, slot: usize, colors: [u32; 24]) -> Checked<()> {
        if self.format != Format::Ultimate2 || colors.iter().any(|&x| x > 0xffffff) {
            return Err("invalid V2 palette");
        }
        let b = self.section(slot, 1292, 100)?;
        for (i, color) in colors.iter().enumerate() {
            b[4 * i..4 * i + 4].copy_from_slice(&color.to_le_bytes());
        }
        Ok(())
    }
    pub fn gyro_v2(&self, slot: usize) -> Checked<&[u8]> {
        if self.format != Format::Ultimate2 || slot >= 3 {
            return Err("invalid V2 gyro");
        }
        Ok(&self.data[1172 + slot * 12..1184 + slot * 12])
    }
    pub fn format(&self) -> Format {
        self.format
    }
    pub fn summary(&self) -> EightBitDoProfileSummary {
        let mut slots = Vec::with_capacity(3);
        let key_count = if self.format == Format::Ultimate2 { 22 } else { 20 };
        for slot in 0..3 {
            let enabled = is_enabled_flag(dword(&self.data, slot * 4));
            let stick_off = 152 + slot * 8 + 4;
            let trig_off = 176 + slot * 8 + 4;
            let rumble_off = 116 + slot * 12 + 4;
            let remap_off = 224 + slot * (4 + 4 * key_count) + 4;

            let stick_range = [
                self.data[stick_off],
                self.data[stick_off + 1],
                self.data[stick_off + 2],
                self.data[stick_off + 3],
            ];
            let trigger_range = [
                self.data[trig_off],
                self.data[trig_off + 1],
                self.data[trig_off + 2],
                self.data[trig_off + 3],
            ];
            let left_m = f32::from_le_bytes(self.data[rumble_off..rumble_off + 4].try_into().unwrap());
            let right_m = f32::from_le_bytes(self.data[rumble_off + 4..rumble_off + 8].try_into().unwrap());
            let rumble = [
                if left_m.is_finite() { left_m.clamp(0.0, 1.0) } else { 1.0 },
                if right_m.is_finite() { right_m.clamp(0.0, 1.0) } else { 1.0 },
            ];
            let remaps: Vec<u32> = (0..key_count)
                .map(|k| dword(&self.data, remap_off + k * 4))
                .collect();
            let palette_rgb = if self.format == Format::Ultimate2 {
                let pal_off = 1292 + slot * 100 + 4;
                Some(
                    (0..24)
                        .map(|i| dword(&self.data, pal_off + i * 4) & 0x00ff_ffff)
                        .collect(),
                )
            } else {
                None
            };
            let macro_count = if self.format != Format::Ultimate2 {
                self.data[476 + slot * 392 + 4]
            } else {
                0
            };
            slots.push(EightBitDoSlotSummary {
                slot_index: slot,
                enabled,
                stick_range,
                trigger_range,
                rumble,
                tuning: self.tuning(slot),
                remaps,
                palette_rgb,
                macro_count,
            });
        }
        EightBitDoProfileSummary {
            format: self.format,
            record_size: self.data.len(),
            active_slot: self.active(),
            slots,
        }
    }
    /// Initializes untouched sections of a previously disabled/erased slot with safe identity
    /// defaults matching 8BitDo Ultimate Software before activating the slot.
    fn initialize_disabled_slot_defaults(&mut self, slot: usize) {
        let flag = self.enable_flag();
        let mode = word(&self.data, 16);
        let key_count = if self.format == Format::Ultimate2 { 22 } else { 20 };
        let map_off = 224 + slot * (4 + 4 * key_count);
        if !is_enabled_flag(dword(&self.data, map_off)) {
            let switch_layout = mode == 0
                || (self.format == Format::Bluetooth && mode == 3);
            let face: [u32; 4] = if switch_layout {
                [0x1000, 0x2000, 0x0020, 0x0010] // B, A, Y, X
            } else {
                [0x2000, 0x1000, 0x0010, 0x0020] // A, B, X, Y
            };
            let star: u32 = if mode == 0 { 0x0040_0000 } else { 0x0001_0000 };
            let mut defaults = [0u32; 22];
            defaults[0..4].copy_from_slice(&face);
            defaults[4] = 0x0400; // LB
            defaults[5] = 0x0800; // RB
            defaults[6] = 0x4000; // LT
            defaults[7] = 0x8000; // RT
            defaults[8] = 0x0002; // L3
            defaults[9] = 0x0004; // R3
            defaults[10] = 0x0008; // Select
            defaults[11] = 0x0001; // Start
            defaults[12] = star;
            defaults[13] = 0x0002_0000; // Home
            defaults[14] = 0x0200; // Up
            defaults[15] = 0x0100; // Down
            defaults[16] = 0x0080; // Left
            defaults[17] = 0x0040; // Right
            // P1..P4 default to None (0)
            self.data[map_off..map_off + 4].copy_from_slice(&flag.to_le_bytes());
            for (k, code) in defaults.iter().take(key_count).enumerate() {
                let o = map_off + 4 + k * 4;
                self.data[o..o + 4].copy_from_slice(&code.to_le_bytes());
            }
        }
        let rumble_off = 116 + slot * 12;
        if !is_enabled_flag(dword(&self.data, rumble_off)) {
            self.data[rumble_off..rumble_off + 4].copy_from_slice(&flag.to_le_bytes());
            self.data[rumble_off + 4..rumble_off + 8].copy_from_slice(&1.0f32.to_le_bytes());
            self.data[rumble_off + 8..rumble_off + 12].copy_from_slice(&1.0f32.to_le_bytes());
        }
        let stick_off = 152 + slot * 8;
        if !is_enabled_flag(dword(&self.data, stick_off)) {
            self.data[stick_off..stick_off + 4].copy_from_slice(&flag.to_le_bytes());
            self.data[stick_off + 4..stick_off + 8].copy_from_slice(&[0, 128, 0, 128]);
        }
        let trig_off = 176 + slot * 8;
        if !is_enabled_flag(dword(&self.data, trig_off)) {
            let start = if mode == 0 { 77 } else { 0 };
            self.data[trig_off..trig_off + 4].copy_from_slice(&flag.to_le_bytes());
            self.data[trig_off + 4..trig_off + 8].copy_from_slice(&[start, 255, start, 255]);
        }
        let spec_off = 200 + slot * 8;
        if !is_enabled_flag(dword(&self.data, spec_off)) {
            self.data[spec_off..spec_off + 4].copy_from_slice(&flag.to_le_bytes());
            self.data[spec_off + 4..spec_off + 8].copy_from_slice(&0u32.to_le_bytes());
        }
    }

    pub fn recompute_record_crc(&mut self) {
        match self.format {
            Format::Ultimate2 => {
                self.data[12..16].fill(0);
                let c = u32::from(crc16(&self.data));
                self.data[12..16].copy_from_slice(&c.to_le_bytes());
            }
            Format::Radio => {
                self.data[12..16].fill(0);
                let c = u32::from(crc16_24g(&self.data));
                self.data[12..16].copy_from_slice(&c.to_le_bytes());
            }
            Format::Bluetooth => {
                // Ultimate BT firmware ignores crc_value on ordinary edits; leave untouched if populated.
                if dword(&self.data, 12) == 0 {
                    let c = u32::from(crc16_24g(&self.data));
                    self.data[12..16].copy_from_slice(&c.to_le_bytes());
                }
            }
        }
    }

    fn tuning(&self, slot: usize) -> Tuning {
        let d=&self.data;
        let i=20+32*slot;
        let units=d[i..i+32].chunks_exact(2).map(|b| if self.format==Format::Radio {
            u16::from_le_bytes([b[0],b[1]])
        } else {u16::from_be_bytes([b[0],b[1]])}).take_while(|x| *x!=0).collect::<Vec<_>>();
        let mut t=Tuning { name:Some(String::from_utf16_lossy(&units)),
            features:if is_enabled_flag(dword(d,200+slot*8)){Some(dword(d,204+slot*8)&0xa19f)}else{None}, ..Default::default() };
        if self.format==Format::Ultimate2 {
            let a=1208+12*slot;
            let b=1244+16*slot;
            let g=1172+12*slot;
            if is_enabled_flag(dword(d,a)){t.dynamic=Some([dword(d,a+4),dword(d,a+8)]);}
            if is_enabled_flag(dword(d,b)){t.hotwheel=Some([dword(d,b+4),dword(d,b+8),d[b+12] as u32]);}
            if is_enabled_flag(dword(d,g)){t.motion=Some([d[g+11] as u32,dword(d,g+4),d[g+8] as u32,d[g+9] as u32,d[g+10] as u32]);}
        }
        t
    }

    fn update_tuning(&mut self, slot:usize,t:&Tuning)->Checked<()> {
        if let Some(name)=&t.name {
            if name.encode_utf16().count()>16 || name.chars().any(char::is_control){return Err("invalid profile name");}
            let i=20+32*slot;
            self.data[i..i+32].fill(0);
            for (j,c) in name.encode_utf16().enumerate(){
                let pair=if self.format==Format::Radio {c.to_le_bytes()}else{c.to_be_bytes()};
                self.data[i+j*2..i+j*2+2].copy_from_slice(&pair);
            }
        }
        if let Some(f)=t.features {
            if f & !0xa19f != 0 {return Err("unsupported feature");}
            let old=if is_enabled_flag(dword(&self.data,200+8*slot)){dword(&self.data,204+8*slot)}else{0};
            self.section(slot,200,8)?.copy_from_slice(&((old & !0xa19f)|f).to_le_bytes());
        }
        if self.format!=Format::Ultimate2 && (t.motion.is_some()||t.dynamic.is_some()||t.hotwheel.is_some()){return Err("Ultimate 2 only");}
        if let Some([target,key,mode,sens,dead])=t.motion {
            if target>2 || !matches!(key,2|4|1024|2048|16384|32768) || !(1..=2).contains(&mode) || !(1..=10).contains(&sens) || dead>100 {return Err("invalid motion settings");}
            let b=self.section(slot,1172,12)?;
            b[..4].copy_from_slice(&key.to_le_bytes());
            b[4..].copy_from_slice(&[mode as u8,sens as u8,dead as u8,target as u8]);
            if target==0 {let i=1172+12*slot;self.data[i..i+4].copy_from_slice(&0x20190000u32.to_le_bytes());}
        }
        if let Some([_,_,speed])=t.hotwheel {
            if !(1..=15).contains(&speed){return Err("invalid ring speed");}
        }
        for (offset,size,pair) in [(1208,12,t.dynamic),(1244,16,t.hotwheel.map(|[a,b,_]|[a,b]))] {
            if let Some([a,b])=pair {
                if a.max(b)>0xffffff{return Err("invalid ring colour");}
                let block=self.section(slot,offset,size)?;
                block[..4].copy_from_slice(&a.to_le_bytes());
                block[4..8].copy_from_slice(&b.to_le_bytes());
                if size==16 {block[8]=t.hotwheel.unwrap()[2] as u8;}
            }
        }
        Ok(())
    }

    pub fn apply_patch(&mut self, patch: &EightBitDoProfilePatch) -> Checked<()> {
        let slot = patch.slot_index;
        if slot >= 3 {
            return Err("profile index");
        }
        let flag = self.enable_flag();
        let was_enabled = is_enabled_flag(dword(&self.data, slot * 4));
        if !was_enabled {
            self.initialize_disabled_slot_defaults(slot);
        }
        self.data[slot * 4..slot * 4 + 4].copy_from_slice(&flag.to_le_bytes());
        if let Some(active) = patch.active_slot {
            self.select(active)?;
        }
        if let Some(stick) = patch.stick_range {
            self.range(slot, false, stick)?;
        }
        if let Some(trig) = patch.trigger_range {
            self.range(slot, true, trig)?;
        }
        if let Some(rumble) = patch.rumble {
            self.rumble(slot, rumble)?;
        }
        if let Some(t)=&patch.tuning {self.update_tuning(slot,t)?;}
        if let Some(ref remaps) = patch.remaps {
            for &(key, code) in remaps {
                self.remap(slot, key, code)?;
            }
        }
        if let Some(ref pal) = patch.palette_rgb {
            if pal.len() != 24 {
                return Err("invalid V2 palette length");
            }
            let mut arr = [0u32; 24];
            arr.copy_from_slice(pal);
            self.palette_v2(slot, arr)?;
        }
        if let Some(ref m) = patch.macro_v1 {
            self.macro_v1(slot, m.bank, m.trigger, &m.steps)?;
        }
        self.recompute_record_crc();
        Ok(())
    }

    /// Splits the entire record into sequential <=45-byte chunks (required for V1 whole-record writes).
    pub fn full_chunks(&self) -> Vec<(usize, Vec<u8>)> {
        self.data
            .chunks(CHUNK)
            .enumerate()
            .map(|(i, c)| (i * CHUNK, c.to_vec()))
            .collect()
    }

    /// Compares expected vs readback profile, ignoring firmware-owned fields:
    /// - bytes 12..16 (`crc_value`, overwritten with a save counter by Ultimate 2.4G firmware)
    /// - bytes 18..20 (`cur_slot`, preserved by Ultimate 2.4G firmware across writes)
    pub fn matches_readback(&self, actual: &Self) -> Option<usize> {
        if self.format != actual.format || self.data.len() != actual.data.len() {
            return Some(0);
        }
        for i in 0..self.data.len() {
            if (12..16).contains(&i) {
                continue;
            }
            if self.format == Format::Radio && (18..20).contains(&i) {
                continue;
            }
            if self.data[i] != actual.data[i] {
                return Some(i);
            }
        }
        None
    }
    /// Computes minimal dirty byte spans (<= 45 bytes each) between baseline and edited profiles.
    pub fn changes(&self, edited: &Self) -> Checked<Vec<(usize, Vec<u8>)>> {
        if self.format != edited.format {
            return Err("incompatible record");
        }
        let mut diff = Vec::new();
        let mut i = 0;
        while i < self.data.len() {
            if self.data[i] == edited.data[i] {
                i += 1;
                continue;
            }
            let start = i;
            while i < self.data.len() && i - start < CHUNK && self.data[i] != edited.data[i] {
                i += 1;
            }
            diff.push((start, edited.data[start..i].to_vec()));
        }
        Ok(diff)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn upstream_vectors() {
        assert_eq!(crc16(b"123456789"), 0x4b37);
        assert_eq!(crc16(&[0; 45]), 0xcf30);
        assert_eq!(
            &Format::Ultimate2.read_requests().next().unwrap()[..12],
            &[129, 4, 2, 0, 0, 0, 45, 0, 48, 207, 56, 6]
        );
        assert_eq!(
            &Format::Bluetooth.read_requests().next().unwrap()[..12],
            &[129, 62, 4, 2, 0, 0, 0, 45, 0, 48, 207, 116]
        );
        // Pro 2 original (0x6003) uses CRC = 0 in packet headers
        assert_eq!(
            &Format::Bluetooth.read_requests_for_pid(0x6003).next().unwrap()[..12],
            &[129, 62, 4, 2, 0, 0, 0, 45, 0, 0, 0, 116]
        );
        // Stock Ultimate BT (cur_slot = 6) and Ultimate 2.4G (cur_slot = 4) must decode cleanly
        let mut stock_bt = vec![0u8; 1652];
        stock_bt[18..20].copy_from_slice(&6u16.to_le_bytes());
        assert_eq!(Profile::decode(Format::Bluetooth, &stock_bt).unwrap().active(), 6);
        let mut stock_24g = vec![0u8; 1652];
        stock_24g[18..20].copy_from_slice(&4u16.to_le_bytes());
        assert_eq!(Profile::decode(Format::Radio, &stock_24g).unwrap().active(), 4);
    }
    #[test]
    fn packet_round_trip_and_rejection() {
        for fmt in [Format::Bluetooth, Format::Radio, Format::Ultimate2] {
            let mut data: Vec<u8> = (0..fmt.size()).map(|x| x as u8).collect();
            data[18..20].fill(0);
            assert_eq!(
                fmt.read_requests().count(),
                if fmt == Format::Ultimate2 { 36 } else { 37 }
            );
            let mut replies: Vec<_> = data
                .chunks(45)
                .enumerate()
                .map(|(i, chunk)| {
                    let mut r = vec![0; 64];
                    r[..6].copy_from_slice(&[2, 4, 4, 0, 2, 0]);
                    r[6] = chunk.len() as u8;
                    if fmt == Format::Ultimate2 {
                        r[8..10].copy_from_slice(&crc16(chunk).to_le_bytes());
                    }
                    r[10..14].copy_from_slice(&(data.len() as u32).to_le_bytes());
                    r[14..18].copy_from_slice(&((45 * i) as u32).to_le_bytes());
                    r[18..18 + chunk.len()].copy_from_slice(chunk);
                    r
                })
                .collect();
            assert_eq!(fmt.decode_replies(&replies).unwrap().encode(), data);
            replies[1][8] ^= 1;
            assert!(fmt.decode_replies(&replies).is_err());
            replies[1][8] ^= 1;
            replies.swap(0, 1);
            assert!(fmt.decode_replies(&replies).is_err());
            assert!(Profile::decode(fmt, &data[1..]).is_err());
        }
    }
    #[test]
    fn editor_bounds() {
        let base = Profile::decode(Format::Bluetooth, &[0; 1652]).unwrap();
        let mut a = base.clone();
        a.macro_v1(2, 3, 1, &[(4, 2, 1); 18]).unwrap();
        assert_eq!(a.encode()[1650], 18);
        assert!(a.macro_v1(2, 3, 1, &[(0, 0, 0); 19]).is_err());
        assert!(a.remap(0, 20, 1).is_err());
        assert!(a.rumble(0, [0.0, f32::NAN]).is_err());
        assert!(a.range(0, false, [0, 129, 0, 127]).is_err());
        let mut copy = base.encode();
        for (o, b) in base.changes(&a).unwrap() {
            copy[o..o + b.len()].copy_from_slice(&b);
        }
        assert_eq!(copy, a.encode());
        let mut b = Profile::decode(Format::Ultimate2, &[0; 1592]).unwrap();
        b.palette_v2(2, [0xabcdef; 24]).unwrap();
        assert_eq!(b.encode()[1588..], [239, 205, 171, 0]);
        assert!(b.palette_v2(3, [0; 24]).is_err());
        assert!(b.remap(2, 21, 0).is_ok());
        assert!(b.gyro_v2(3).is_err());
    }
    #[test]
    fn no_cross_brand_or_ambiguous_detection() {
        for pid in [0x3106, 0x3109, 0x201b, 0xffff] {
            assert!(eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, pid).is_none());
        }
        for pid in [
            0x310a, 0x310b, 0x6007, 0x3012, 0x3013, 0x200f, 0x6003, 0x6006, 0x3010, 0x6013,
        ] {
            assert!(eightbitdo_device_from_vid_pid(0x3537, pid).is_none());
            assert!(eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, pid)
                .unwrap()
                .is_eightbitdo());
        }
        assert_eq!(
            eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, 0x3013),
            Some(Model::EightbitdoUltimate24g)
        );
        assert_eq!(
            eightbitdo_device_from_vid_pid(EIGHTBITDO_VID, 0x3010),
            Some(Model::EightbitdoPro2)
        );
        let catalog = crate::models::controller_catalog();
        let devices: Vec<_> = catalog.iter().filter(|d| d.id.is_eightbitdo()).collect();
        assert_eq!(devices.len(), 6);
        assert!(devices.iter().all(|m| !m.keylinker_capable));
        for d in &devices {
            let expected_native = eightbitdo_native_format_for_model(d.id).is_some();
            assert_eq!(d.native_supported, expected_native, "native_supported mismatch for {:?}", d.id);
        }
    }

    #[test]
    fn write_commit_battery_and_safety_guard_vectors() {
        let base = Profile::decode(Format::Ultimate2, &[0; 1592]).unwrap();
        let mut edited = base.clone();
        let patch = EightBitDoProfilePatch {
            slot_index: 0,
            active_slot: Some(0),
            stick_range: Some([6, 122, 6, 122]),
            trigger_range: Some([8, 248, 8, 248]),
            rumble: Some([0.75, 0.5]),
            palette_rgb: Some(vec![0x38bdf8; 24]),
            ..Default::default()
        };
        edited.apply_patch(&patch).unwrap();
        let summary = edited.summary();
        assert_eq!(summary.active_slot, 0);
        assert!(summary.slots[0].enabled);
        assert_eq!(summary.slots[0].stick_range, [6, 122, 6, 122]);
        assert_eq!(summary.slots[0].trigger_range, [8, 248, 8, 248]);
        assert_eq!(summary.slots[0].palette_rgb.as_ref().unwrap()[0], 0x38bdf8);

        let diff = base.changes(&edited).unwrap();
        assert!(!diff.is_empty());
        let writes = Format::Ultimate2.write_requests(&diff).unwrap();
        assert_eq!(writes.len(), diff.len());
        for pkt in &writes {
            assert_eq!(pkt[0], 0x81);
            assert_eq!(pkt[1], 4);
            assert_eq!(word(pkt, 2), CMD_WRITE_PROFILE);
            assert!(validate_safe_eightbitdo_packet(pkt).is_ok());
        }

        // Verify commit subcommands: 0x0123 for V2, 0x0015 for V1 with full 17-byte (0x11) length
        let c_v2 = Format::Ultimate2.commit_request();
        assert_eq!(&c_v2[..6], &[0x81, 4, 6, 0, 0x23, 0x01]);
        assert!(validate_safe_eightbitdo_packet(&c_v2).is_ok());
        let c_v1 = Format::Bluetooth.commit_request();
        assert_eq!(&c_v1[..7], &[0x81, 17, 4, 6, 0, 0x15, 0x00]);
        assert!(validate_safe_eightbitdo_packet(&c_v1).is_ok());
        let r_v1 = Format::Bluetooth.report_toggle_request(false);
        assert_eq!(&r_v1[..7], &[0x81, 17, 4, 7, 0, 0x00, 0x00]);
        assert!(validate_safe_eightbitdo_packet(&r_v1).is_ok());

        // Verify CMD_INFO (0x0100) request and reply parsing (bytes 18..20 fw, 20 beta, 22..24 pid)
        let info_req = Format::device_info_request();
        assert_eq!(&info_req[..4], &[0x81, 4, 0x00, 0x01]);
        assert_eq!(&info_req[8..10], &[0xFF, 0xFF]);
        assert!(validate_safe_eightbitdo_packet(&info_req).is_ok());
        let mut info_reply = [0u8; 64];
        info_reply[..6].copy_from_slice(&[0x02, 0x04, 0x04, 0x00, 0x00, 0x01]);
        info_reply[18..20].copy_from_slice(&110u16.to_le_bytes());
        info_reply[22..24].copy_from_slice(&0x6012u16.to_le_bytes());
        let parsed_info = Format::parse_version_reply(&info_reply).unwrap();
        assert_eq!(parsed_info.firmware, "v1.10");
        assert_eq!(parsed_info.pid, Some(0x6012));

        // Verify LED theme reply reads byte 18 (data[0]), NOT byte 6 (chunk len = 1)
        let mut led_reply = [0u8; 64];
        led_reply[..8].copy_from_slice(&[0x02, 0x04, 0x04, 0x00, 0x41, 0x00, 0x01, 0x00]);
        led_reply[18] = 4;
        assert_eq!(Format::parse_led_theme_reply(&led_reply), Some(4));

        // Verify Ultimate 2.4G readback comparison tolerates firmware-owned crc_value (12..16) and cur_slot (18..20)
        let mut r24_expected = Profile::decode(Format::Radio, &[0; 1652]).unwrap();
        r24_expected.apply_patch(&EightBitDoProfilePatch {
            slot_index: 0,
            rumble: Some([0.6, 0.4]),
            ..Default::default()
        }).unwrap();
        let mut r24_actual_bytes = r24_expected.encode();
        r24_actual_bytes[12..16].copy_from_slice(&7u32.to_le_bytes()); // firmware save counter
        r24_actual_bytes[18..20].copy_from_slice(&4u16.to_le_bytes()); // firmware kept cur_slot
        let r24_actual = Profile::decode(Format::Radio, &r24_actual_bytes).unwrap();
        assert_eq!(r24_expected.matches_readback(&r24_actual), None);

        // Verify safety gate blocks unknown / bootloader / firmware opcodes
        let mut bad_ota = [0u8; 64];
        bad_ota[0..5].copy_from_slice(&[0x81, 4, 0x09, 0x00, 0x01]);
        assert!(validate_safe_eightbitdo_packet(&bad_ota).is_err());
        let mut bad_commit = c_v2;
        bad_commit[4] = 0x99;
        assert!(validate_safe_eightbitdo_packet(&bad_commit).is_err());

        // Verify dongle battery + version parsers
        assert!(validate_safe_eightbitdo_packet(&Format::dongle_battery_request()).is_ok());
        assert!(validate_safe_eightbitdo_packet(&Format::version_query_request()).is_ok());
        let mut bat_reply = [0u8; 64];
        bat_reply[..6].copy_from_slice(&[0x02, 0x04, 0x04, 0x00, 0x21, 0x01]);
        bat_reply[18] = 84;
        bat_reply[19..21].copy_from_slice(&106u16.to_le_bytes());
        let bat = Format::parse_dongle_battery_reply(&bat_reply).unwrap();
        assert_eq!(bat.battery_pct, 84);
        assert_eq!(bat.controller_firmware.as_deref(), Some("v1.06"));

        let mut ver_reply = [0u8; 64];
        ver_reply[..7].copy_from_slice(&[0x02, 0x22, 0x6A, 0x00, 0x00, 0x00, 0x03]);
        let ver = Format::parse_version_reply(&ver_reply).unwrap();
        assert_eq!(ver.firmware, "v1.06");
        assert_eq!(ver.color_code, 3);
    }

    #[test]
    fn enabling_blank_slot_seeds_safe_defaults_and_shortened_v1_macro_zeroes_tail() {
        // 1. Blank Ultimate 2 slot: enabling via a rumble-only patch must seed identity mappings + trigger ranges.
        // Switch mode (gamepad_mode = 0) seeds trigger start 77; XInput mode (gamepad_mode = 3) seeds 0.
        let mut raw_xinput = [0u8; 1592];
        raw_xinput[16..18].copy_from_slice(&3u16.to_le_bytes());
        let mut u2 = Profile::decode(Format::Ultimate2, &raw_xinput).unwrap();
        u2.apply_patch(&EightBitDoProfilePatch {
            slot_index: 0,
            rumble: Some([0.5, 0.5]),
            ..Default::default()
        })
        .unwrap();
        let sum = u2.summary();
        assert!(sum.slots[0].enabled);
        assert_eq!(sum.slots[0].trigger_range, [0, 255, 0, 255]);
        assert_eq!(sum.slots[0].stick_range, [0, 128, 0, 128]);
        assert_ne!(sum.slots[0].remaps[0], 0); // face buttons must not stay dead zeros
        assert_ne!(dword(&u2.encode(), 12), 0); // crc_value recomputed

        let mut u2_switch = Profile::decode(Format::Ultimate2, &[0; 1592]).unwrap();
        u2_switch
            .apply_patch(&EightBitDoProfilePatch {
                slot_index: 0,
                rumble: Some([0.5, 0.5]),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(u2_switch.summary().slots[0].trigger_range, [77, 255, 77, 255]);

        // 2. Legacy Pro 2 (0x20190911) preserves legacy enable flag and zeroes stale macro steps.
        let mut legacy_raw = vec![0u8; 1652];
        legacy_raw[0..4].copy_from_slice(&ENABLED_PRO2_LEGACY.to_le_bytes());
        let mut pro2 = Profile::decode(Format::Bluetooth, &legacy_raw).unwrap();
        pro2.macro_v1(0, 0, 0x0200_0000, &[(50, 0x2000, 1); 10]).unwrap();
        pro2.macro_v1(0, 0, 0x0200_0000, &[(40, 0x1000, 1); 2]).unwrap();
        let bytes = pro2.encode();
        assert_eq!(dword(&bytes, 0), ENABLED_PRO2_LEGACY);
        // Slot 0 macro bank 0 starts at 476 + 8 = 484: steps 2..18 must be cleared to 0.
        assert_eq!(bytes[484 + 94], 2);
        assert!(bytes[484 + 4 + 4..484 + 40].iter().all(|&b| b == 0));
        assert!(bytes[484 + 40 + 4..484 + 76].iter().all(|&b| b == 0));
        assert!(bytes[484 + 76 + 2..484 + 94].iter().all(|&b| b == 0));
    }
}
