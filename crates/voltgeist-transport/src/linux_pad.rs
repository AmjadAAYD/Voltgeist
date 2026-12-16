//! Linux input ABI. Use physical gamepad event nodes only. Temporary isolation belongs to an active GameRoute.
#[path = "linux_route.rs"]
mod route;
pub use route::GameRoute;
#[path = "linux_desktop.rs"]
pub mod desktop;
use crate::xinput::{decode_button_mask, XInputSnapshot};
use libc::{input_absinfo, input_event, ioctl, _IO, _IOR, _IOW};
use std::{
    fs::{self, File, OpenOptions},
    io,
    os::{fd::AsRawFd, unix::fs::OpenOptionsExt},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
const INPUT: u32 = b'E' as u32;
const UI: u32 = b'U' as u32;
const NAME: &str = "Voltgeist Virtual Gamepad";
const BUTTONS: [(u16, u16); 11] = [
    (304, 4096),
    (305, 8192),
    (307, 16384),
    (308, 32768),
    (310, 256),
    (311, 512),
    (314, 32),
    (315, 16),
    (316, 1024),
    (317, 64),
    (318, 128),
];
const AXES: [u16; 8] = [0, 1, 2, 3, 4, 5, 16, 17];

fn check(n: i32) -> io::Result<()> {
    if n < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}
fn event(t: u16, c: u16, v: i32) -> input_event {
    // Kernel ignores the timestamp for writes. Zero also initializes both time fields.
    let mut e: input_event = unsafe { std::mem::zeroed() };
    e.type_ = t;
    e.code = c;
    e.value = v;
    e
}
fn write_events(file: &File, events: &[input_event]) -> io::Result<()> {
    let bytes = std::mem::size_of_val(events);
    // The slice contains complete native Linux input_event records.
    let result = unsafe { libc::write(file.as_raw_fd(), events.as_ptr().cast(), bytes) };
    if result < 0 {
        return Err(io::Error::last_os_error());
    }
    if result as usize != bytes {
        return Err(io::ErrorKind::WriteZero.into());
    }
    Ok(())
}

#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
pub struct Report {
    pub buttons: u16,
    pub triggers: [u8; 2],
    pub sticks: [i16; 4],
}
impl Report {
    fn events(self) -> [input_event; 20] {
        let mut out = [event(0, 0, 0); 20];
        for (e, (code, mask)) in out.iter_mut().zip(BUTTONS) {
            *e = event(1, code, i32::from(self.buttons & mask != 0))
        }
        let [x, y, rx, ry] = self.sticks.map(i32::from);
        let bit = |n: u16| i32::from(self.buttons & n != 0);
        let vals = [
            x,
            -y,
            self.triggers[0] as i32,
            rx,
            -ry,
            self.triggers[1] as i32,
            bit(8) - bit(4),
            bit(2) - bit(1),
        ];
        for ((e, code), v) in out[11..].iter_mut().zip(AXES).zip(vals) {
            *e = event(3, code, v)
        }
        // Last record is SYN_REPORT.
        out
    }
}
pub struct VirtualPad {
    file: File,
    previous: Option<Report>,
}
impl VirtualPad {
    pub fn create() -> io::Result<Self> {
        Self::named(NAME)
    }
    fn named(name: &str) -> io::Result<Self> {
        Self::named_with_ff(name, false)
    }
    fn named_with_ff(name: &str, ff: bool) -> io::Result<Self> {
        Self::create_node(name, ff, 0, 1)
    }
    fn create_node(name: &str, ff: bool, vendor: u16, product: u16) -> io::Result<Self> {
        let file = OpenOptions::new()
            .read(ff)
            .write(true)
            .custom_flags(libc::O_NONBLOCK)
            .open("/dev/uinput")?;
        let fd = file.as_raw_fd();
        // All ioctl request sizes and arguments follow linux/uinput.h.
        unsafe {
            for kind in [1, 3] {
                check(ioctl(fd, _IOW::<i32>(UI, 100), kind))?
            }
            for (code, _) in BUTTONS {
                check(ioctl(fd, _IOW::<i32>(UI, 101), i32::from(code)))?
            }
            for code in AXES {
                check(ioctl(fd, _IOW::<i32>(UI, 103), i32::from(code)))?;
                let mut axis: libc::uinput_abs_setup = std::mem::zeroed();
                axis.code = code;
                (axis.absinfo.minimum, axis.absinfo.maximum) = match code {
                    2 | 5 => (0, 255),
                    16 | 17 => (-1, 1),
                    1 | 4 => (-32767, 32768),
                    _ => (-32768, 32767),
                };
                check(ioctl(fd, _IOW::<libc::uinput_abs_setup>(UI, 4), &axis))?;
            }
            let mut setup: libc::uinput_setup = std::mem::zeroed();
            if ff {
                check(ioctl(fd, _IOW::<i32>(UI, 100), 21))?;
                check(ioctl(fd, _IOW::<i32>(UI, 107), 0x50))?;
                setup.ff_effects_max = 16;
            }
            setup.id = libc::input_id {
                bustype: 6,
                vendor,
                product,
                version: 1,
            };
            for (c, b) in setup.name.iter_mut().zip(name.bytes()) {
                *c = b as _
            }
            check(ioctl(fd, _IOW::<libc::uinput_setup>(UI, 3), &setup))?;
            check(ioctl(fd, _IO(UI, 1)))?;
        }
        Ok(Self {
            file,
            previous: None,
        })
    }
    pub fn send(&mut self, r: Report) -> io::Result<()> {
        if self.previous != Some(r) {
            write_events(&self.file, &r.events())?;
            self.previous = Some(r)
        }
        Ok(())
    }
}
impl Drop for VirtualPad {
    fn drop(&mut self) {
        let _ = self.send(Report::default());
        unsafe {
            ioctl(self.file.as_raw_fd(), _IO(UI, 2));
        }
    }
}

fn pressed(bits: &[u8], code: u16) -> bool {
    bits[code as usize / 8] & (1 << (code % 8)) != 0
}
fn axis(a: &input_absinfo, trigger: bool) -> f32 {
    if a.maximum <= a.minimum {
        return 0.;
    }
    let (v, lo, hi) = (a.value as f32, a.minimum as f32, a.maximum as f32);
    if trigger {
        return ((v - lo) / (hi - lo)).clamp(0., 1.);
    }
    let center = if lo < 0. && hi > 0. {
        0.
    } else {
        ((hi + lo) * 0.5).round()
    };
    let extent = if v < center { center - lo } else { hi - center };
    ((v - center) / extent.max(1.)).clamp(-1., 1.)
}
#[derive(Default, Clone, serde::Serialize)]
pub struct DeviceInfo {
    pub session: u64,
    pub label: String,
    pub bus: u16,
    pub vendor: u16,
    pub product: u16,
    pub model: Option<voltgeist_protocol::ControllerModelId>,
    pub rumble: bool,
    pub eligible: bool,
    pub isolated: bool,
    pub forwarding: bool,
    pub paired_axes: bool,
    pub triggers: bool,
}
pub fn device_info(slot: u8) -> Option<DeviceInfo> {
    with_pad(slot, |p| p.info.clone())
}
// Some D-input devices expose the right stick on Z/RZ and triggers as keys or BRAKE/GAS.
fn layout(abs: &[u8], keys: &[u8]) -> [u16; 8] {
    let has = |x| pressed(abs, x);
    if has(2)
        && has(5)
        && !has(3)
        && !has(4)
        && ((pressed(keys, 312) && pressed(keys, 313)) || (has(9) && has(10)))
    {
        [0, 1, 10, 2, 5, 9, 16, 17]
    } else if has(3) && has(4) && !has(2) && !has(5) && has(9) && has(10) {
        [0, 1, 10, 3, 4, 9, 16, 17]
    } else {
        AXES
    }
}
struct Pad {
    node: PathBuf,
    file: File,
    writable: bool,
    info: DeviceInfo,
    axis_codes: [u16; 8],
    effect: i16,
    axes: [input_absinfo; 8],
    keys: [u8; 96],
    guide: bool,
    packet: u32,
}
impl Pad {
    fn open(node: PathBuf) -> io::Result<Self> {
        let open = |write| {
            OpenOptions::new()
                .read(true)
                .write(write)
                .custom_flags(libc::O_NONBLOCK)
                .open(&node)
        };
        let (file, writable) = match open(true) {
            Ok(f) => (f, true),
            Err(_) => (open(false)?, false),
        };
        let mut caps = [0u8; 96];
        let mut name = [0u8; 128];
        // EVIOCGBIT(EV_KEY) and EVIOCGNAME, with kernel writes limited to each buffer.
        unsafe {
            check(ioctl(
                file.as_raw_fd(),
                _IOR::<[u8; 96]>(INPUT, 0x21),
                caps.as_mut_ptr(),
            ))?;
            check(ioctl(
                file.as_raw_fd(),
                _IOR::<[u8; 128]>(INPUT, 6),
                name.as_mut_ptr(),
            ))?;
        }
        if !pressed(&caps, 304) || name.starts_with(NAME.as_bytes()) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        static SESSION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        let mut id: libc::input_id = unsafe { std::mem::zeroed() };
        let mut ff = [0u8; 16];
        let mut abs = [0u8; 8];
        unsafe {
            let fd = file.as_raw_fd();
            check(ioctl(fd, _IOR::<libc::input_id>(INPUT, 2), &mut id))?;
            check(ioctl(fd, _IOR::<[u8; 8]>(INPUT, 0x23), abs.as_mut_ptr()))?;
            ioctl(fd, _IOR::<[u8; 16]>(INPUT, 0x35), ff.as_mut_ptr());
        }
        let label = String::from_utf8_lossy(&name)
            .trim_end_matches(char::from(0))
            .to_string();
        let axis_codes = layout(&abs, &caps);
        let info = DeviceInfo {
            session: SESSION.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
            bus: id.bustype,
            vendor: id.vendor,
            product: id.product,
            model: voltgeist_protocol::eightbitdo::eightbitdo_device_from_vid_pid(
                id.vendor, id.product,
            ),
            rumble: writable && pressed(&ff, 0x50),
            eligible: !(1..=83).any(|c| pressed(&caps, c))
                && !pressed(&caps, 272)
                && !label.to_ascii_lowercase().contains("steam virtual"),
            paired_axes: pressed(&abs, axis_codes[3]) && pressed(&abs, axis_codes[4]),
            triggers: (pressed(&abs, axis_codes[2]) || pressed(&caps, 312))
                && (pressed(&abs, axis_codes[5]) || pressed(&caps, 313)),
            label,
            ..Default::default()
        };
        let mut p = Self {
            info,
            axis_codes,
            node,
            file,
            writable,
            effect: -1,
            axes: unsafe { std::mem::zeroed() },
            keys: [0; 96],
            guide: pressed(&caps, 316),
            packet: 0,
        };
        p.refresh()?;
        Ok(p)
    }
    fn refresh(&mut self) -> io::Result<()> {
        let fd = self.file.as_raw_fd();
        // EVIOCGKEY and EVIOCGABS seed held controls and resync after SYN_DROPPED.
        unsafe {
            check(ioctl(
                fd,
                _IOR::<[u8; 96]>(INPUT, 0x18),
                self.keys.as_mut_ptr(),
            ))?;
            for (a, code) in self.axes.iter_mut().zip(self.axis_codes) {
                let rc = ioctl(fd, _IOR::<input_absinfo>(INPUT, 0x40 + u32::from(code)), a);
                if code < 2 {
                    check(rc)?
                }
            }
        }
        Ok(())
    }
    fn drain(&mut self) -> io::Result<()> {
        let mut buf = [event(0, 0, 0); 64];
        for _ in 0..8 {
            let len = unsafe {
                libc::read(
                    self.file.as_raw_fd(),
                    buf.as_mut_ptr().cast(),
                    std::mem::size_of_val(&buf),
                )
            };
            if len < 0 {
                let err = io::Error::last_os_error();
                match err.kind() {
                    io::ErrorKind::WouldBlock => break,
                    io::ErrorKind::Interrupted => continue,
                    _ => return Err(err),
                }
            }
            if len == 0 {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            for e in &buf[..len as usize / std::mem::size_of::<input_event>()] {
                match (e.type_, e.code) {
                    (0, 0) => self.packet = self.packet.wrapping_add(1),
                    (0, 3) => return self.refresh(),
                    (1, c @ 0..=767) => {
                        let b = &mut self.keys[c as usize / 8];
                        let bit = 1 << (c % 8);
                        if e.value != 0 {
                            *b |= bit
                        } else {
                            *b &= !bit
                        }
                    }
                    (3, c) => {
                        if let Some(i) = self.axis_codes.iter().position(|&v| v == c) {
                            self.axes[i].value = e.value
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(())
    }
    fn mask(&self) -> u16 {
        let mut m = 0;
        for (c, v) in BUTTONS {
            if pressed(&self.keys, c) {
                m |= v
            }
        }
        let (x, y) = (self.axes[6].value, self.axes[7].value);
        for (i, on) in [y < 0, y > 0, x < 0, x > 0].into_iter().enumerate() {
            if on || pressed(&self.keys, 544 + i as u16) {
                m |= 1 << i
            }
        }
        m
    }
    fn snapshot(&self, slot: u8) -> XInputSnapshot {
        let a = &self.axes;
        let trigger = |i: usize, c| {
            if pressed(&self.keys, c) {
                1.
            } else {
                axis(&a[i], true)
            }
        };
        XInputSnapshot {
            slot_index: slot,
            connected: true,
            packet_number: self.packet,
            left_stick_x: axis(&a[0], false),
            left_stick_y: -axis(&a[1], false),
            right_stick_x: axis(&a[3], false),
            right_stick_y: -axis(&a[4], false),
            left_trigger: trigger(2, 312),
            right_trigger: trigger(5, 313),
            pressed_buttons: decode_button_mask(self.mask()),
            battery_pct: None,
            battery_kind: "Linux evdev".into(),
            guide_supported: self.guide,
        }
    }
    fn rumble(&mut self, left: u8, right: u8, ms: u16) -> io::Result<()> {
        if !self.writable {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if left == 0 && right == 0 {
            if self.effect >= 0 {
                write_events(&self.file, &[event(21, self.effect as u16, 0)])?
            }
            return Ok(());
        }
        let mut fx = effect(self.effect, left, right, ms);
        // EVIOCSFF returns the allocated effect ID in the same structure. The file owns it.
        unsafe {
            check(ioctl(
                self.file.as_raw_fd(),
                _IOW::<libc::ff_effect>(INPUT, 0x80),
                &mut fx,
            ))?
        }
        self.effect = fx.id;
        write_events(&self.file, &[event(21, fx.id as u16, 1)])
    }
}
fn effect(id: i16, left: u8, right: u8, ms: u16) -> libc::ff_effect {
    let mut fx: libc::ff_effect = unsafe { std::mem::zeroed() };
    fx.type_ = 0x50;
    fx.id = id;
    fx.replay.length = ms;
    let magnitude = |p: u8| (u32::from(p.min(100)) * 65535 / 100) as u16;
    // libc represents ff_effect.u as aligned storage for the native union.
    unsafe {
        std::ptr::write(
            fx.u.as_mut_ptr().cast::<[u16; 2]>(),
            [magnitude(left), magnitude(right)],
        )
    }
    fx
}
#[derive(Default)]
struct Players {
    pads: [Option<Pad>; 4],
    last_scan: Option<Instant>,
}
fn gamepad_candidate(path: &Path) -> bool {
    let Ok(label) = fs::read_to_string(path.join("name")) else {
        return false;
    };
    if label.trim() == NAME {
        return false;
    }
    // sysfs bitmaps are printed in space-separated machine words, high word first.
    let Ok(keys) = fs::read_to_string(path.join("capabilities/key")) else {
        return false;
    };
    let width = usize::BITS as usize;
    keys.split_whitespace()
        .rev()
        .nth(304 / width)
        .and_then(|s| usize::from_str_radix(s, 16).ok())
        .is_some_and(|w| w & (1usize << (304 % width)) != 0)
}
impl Players {
    fn scan(&mut self) {
        if self
            .last_scan
            .is_some_and(|t| t.elapsed() < Duration::from_millis(500))
        {
            return;
        }
        self.last_scan = Some(Instant::now());
        let Ok(entries) = fs::read_dir("/sys/class/input") else {
            return;
        };
        let mut events = entries
            .flatten()
            .filter_map(|e| {
                let n = e
                    .file_name()
                    .to_str()?
                    .strip_prefix("event")?
                    .parse::<u32>()
                    .ok()?;
                Some((n, e))
            })
            .collect::<Vec<_>>();
        events.sort_by_key(|e| e.0);
        for (_, entry) in events {
            let Some(i) = self.pads.iter().position(Option::is_none) else {
                break;
            };
            let node = Path::new("/dev/input").join(entry.file_name());
            if self.pads.iter().flatten().any(|p| p.node == node)
                || !gamepad_candidate(&entry.path().join("device"))
            {
                continue;
            }
            if let Ok(p) = Pad::open(node) {
                self.pads[i] = Some(p)
            }
        }
    }
}
fn with_pad<T>(slot: u8, run: impl FnOnce(&mut Pad) -> T) -> Option<T> {
    static PADS: OnceLock<Mutex<Players>> = OnceLock::new();
    let i = usize::from(slot.checked_sub(1)?);
    let mut all = PADS.get_or_init(Default::default).lock().ok()?;
    if all.pads.get(i)?.is_none() {
        all.scan()
    }
    let pad = all.pads[i].as_mut()?;
    if pad.drain().is_err() {
        all.pads[i] = None;
        // A replacement can arrive before the periodic scan interval expires.
        all.last_scan = None;
        return None;
    }
    Some(run(pad))
}
pub fn poll_slot(slot: u8) -> XInputSnapshot {
    with_pad(slot, |p| p.snapshot(slot)).unwrap_or_else(|| XInputSnapshot::disconnected(slot))
}
pub fn poll_buttons_fast(slot: u8) -> Option<u16> {
    with_pad(slot, |p| p.mask())
}
fn rumble(slot: u8, l: u8, r: u8, ms: u16) -> Result<u8, String> {
    with_pad(slot, |p| p.rumble(l, r, ms))
        .ok_or_else(|| format!("P{slot} is disconnected"))?
        .map_err(|e| format!("P{slot} evdev force feedback unavailable ({e})"))?;
    Ok(slot)
}
pub fn set_rumble_continuous(slot: u8, l: u8, r: u8) -> Result<u8, String> {
    rumble(slot, l, r, 1000)
}
pub fn pulse_rumble(slot: u8, l: u8, r: u8, duration: u16) -> Result<String, String> {
    let ms = duration.clamp(50, 1200);
    rumble(slot, l, r, ms)?;
    Ok(format!("P{slot} · evdev rumble · {ms} ms"))
}

#[cfg(test)]
#[path = "linux_guest.rs"]
mod guest;
#[cfg(test)]
mod tests {
    #[test]
    fn alternate_layout_requires_trigger_evidence() {
        let mut keys = [0; 96];
        let abs = [0x27, 0, 0, 0, 0, 0, 0, 0];
        assert_eq!(super::layout(&abs, &keys), super::AXES);
        keys[39] = 3;
        assert_eq!(super::layout(&abs, &keys), [0, 1, 10, 2, 5, 9, 16, 17]);
    }
    use super::*;
    use std::os::fd::OwnedFd;
    use std::os::unix::net::UnixStream;
    #[test]
    #[ignore = "Requires an isolated Linux guest with /dev/uinput and no physical controllers"]
    fn isolated_kernel_roundtrip() {
        assert!(Path::new("/run/voltgeist-test-guest").is_file());
        let mut output = VirtualPad::create().unwrap();
        output
            .send(Report {
                buttons: 0x8000,
                ..Default::default()
            })
            .unwrap();
        let mut pads: Vec<_> = (1..=4)
            .map(|i| VirtualPad::named(&format!("Fixture {i}")).unwrap())
            .collect();
        for (i, pad) in pads.iter_mut().enumerate() {
            pad.send(Report {
                buttons: 0x1000 << i,
                sticks: [16384, 0, -32768, 0],
                triggers: [12, 242],
            })
            .unwrap();
        }
        std::thread::sleep(Duration::from_millis(550));
        for slot in 1..=4 {
            let input = poll_slot(slot);
            assert!(input.connected, "P{slot} missing");
            assert_eq!(
                input.pressed_buttons,
                decode_button_mask(0x1000 << (slot - 1))
            );
            assert!((input.left_stick_x - 0.5).abs() < 0.001);
            assert_eq!(input.right_stick_x, -1.);
            assert_eq!(input.left_trigger, 12. / 255.);
            assert_eq!(input.right_trigger, 242. / 255.);
        }
        pads[0]
            .send(Report {
                buttons: 9,
                triggers: [0, 255],
                sticks: [0, 32767, 0, -32768],
            })
            .unwrap();
        let s = poll_slot(1);
        assert_eq!(s.pressed_buttons, ["D-pad Up", "D-pad Right"]);
        assert_eq!((s.left_stick_y, s.right_stick_y), (1., -1.));
        pads[0].send(Report::default()).unwrap();
        assert_eq!(poll_buttons_fast(1), Some(0));
        assert!(
            pulse_rumble(1, 50, 0, 150).is_err(),
            "fixture has no force feedback"
        );
        drop(pads.remove(1));
        assert!(!poll_slot(2).connected);
        assert_eq!(poll_buttons_fast(3), Some(0x4000));
        assert_eq!(poll_buttons_fast(4), Some(0x8000));
        drop(pads);
        drop(output);
        assert!((1..=4).all(|i| !poll_slot(i).connected));
    }

    fn stream() -> (Pad, File) {
        let (rx, tx) = UnixStream::pair().unwrap();
        rx.set_nonblocking(true).unwrap();
        let mut axes: [input_absinfo; 8] = unsafe { std::mem::zeroed() };
        for (axis, code) in axes.iter_mut().zip(AXES) {
            (axis.minimum, axis.maximum) = match code {
                2 | 5 => (0, 255),
                16 | 17 => (-1, 1),
                _ => (-32768, 32767),
            };
        }
        (
            Pad {
                node: PathBuf::new(),
                file: File::from(OwnedFd::from(rx)),
                writable: true,
                info: Default::default(),
                axis_codes: AXES,
                effect: -1,
                axes,
                keys: [0; 96],
                guide: true,
                packet: 0,
            },
            File::from(OwnedFd::from(tx)),
        )
    }
    #[test]
    fn native_events_roundtrip_all_standard_buttons_and_release() {
        let (mut pad, tx) = stream();
        for mask in BUTTONS.map(|(_, m)| m).into_iter().chain([1, 2, 4, 8, 0]) {
            let report = Report {
                buttons: mask,
                ..Default::default()
            };
            write_events(&tx, &report.events()).unwrap();
            pad.drain().unwrap();
            assert_eq!(pad.mask(), mask);
        }
        assert_eq!(pad.packet, 16);
        drop(tx);
        assert!(pad.drain().is_err());
    }
    #[test]
    fn axis_orientation_endpoints_and_digital_triggers() {
        let (mut pad, tx) = stream();
        let report = Report {
            sticks: [i16::MIN, i16::MAX, i16::MAX, i16::MIN],
            triggers: [0, 255],
            buttons: 1 | 8,
        };
        write_events(&tx, &report.events()).unwrap();
        pad.drain().unwrap();
        let s = pad.snapshot(3);
        assert_eq!((s.left_stick_x, s.right_stick_x), (-1., 1.));
        assert!(s.left_stick_y > 0.999 && s.right_stick_y < -0.999);
        assert_eq!((s.left_trigger, s.right_trigger), (0., 1.));
        assert_eq!(s.pressed_buttons, ["D-pad Up", "D-pad Right"]);
        write_events(&tx, &[event(1, 312, 1), event(1, 546, 1), event(0, 0, 0)]).unwrap();
        pad.drain().unwrap();
        assert_eq!(pad.snapshot(3).left_trigger, 1.);
        assert_ne!(pad.mask() & 4, 0);
    }
    #[test]
    fn unsigned_sticks_and_absent_triggers_have_neutral_center() {
        let mut a: input_absinfo = unsafe { std::mem::zeroed() };
        assert_eq!(axis(&a, true), 0.);
        a.maximum = 255;
        a.value = 128;
        assert_eq!(axis(&a, false), 0.);
        a.value = 255;
        assert_eq!(axis(&a, false), 1.);
        a.value = 0;
        assert_eq!(axis(&a, false), -1.);
    }
    #[test]
    fn rumble_errors_are_not_reported_as_success() {
        let fx = effect(-1, 150, 0, 160);
        assert_eq!(fx.id, -1);
        assert_eq!(fx.replay.length, 160);
        assert_eq!(unsafe { *fx.u.as_ptr().cast::<[u16; 2]>() }, [65535, 0]);
        let (mut p, _) = stream();
        assert!(p.rumble(100, 45, 300).is_err());
        p.writable = false;
        assert_eq!(
            p.rumble(100, 45, 300).unwrap_err().kind(),
            io::ErrorKind::PermissionDenied
        );
        assert!(pulse_rumble(0, 10, 10, 100).is_err());
    }
    #[test]
    fn virtual_pad_and_non_gamepad_nodes_do_not_receive_player_slots() {
        let root = std::env::temp_dir().join(format!("vg-fixture-{}", std::process::id()));
        fs::create_dir_all(root.join("capabilities")).unwrap();
        fs::write(root.join("name"), "Test controller").unwrap();
        fs::write(root.join("capabilities/key"), "2").unwrap();
        assert!(!gamepad_candidate(&root));
        fs::write(
            root.join("capabilities/key"),
            format!(
                "{:x}{}",
                1usize << (304 % usize::BITS),
                " 0".repeat(304 / usize::BITS as usize)
            ),
        )
        .unwrap();
        assert!(gamepad_candidate(&root));
        fs::write(root.join("name"), NAME).unwrap();
        assert!(!gamepad_candidate(&root));
        fs::remove_dir_all(root).unwrap();
    }
}
