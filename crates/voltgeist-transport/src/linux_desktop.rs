//! Native desktop output via two seat devices. No physical keyboard or mouse is opened.
use super::*;
use std::collections::BTreeMap;

fn key(v: u16) -> Option<u16> {
    Some(match v {
        0x41..=0x5a => [
            30, 48, 46, 32, 18, 33, 34, 35, 23, 36, 37, 38, 50, 49, 24, 25, 16, 19, 31, 20, 22, 47,
            17, 45, 21, 44,
        ][usize::from(v - 0x41)],
        0x30 => 11,
        0x31..=0x39 => v - 0x31 + 2,
        0x70..=0x79 => v - 0x70 + 59,
        0x7a => 87,
        0x7b => 88,
        8 => 14,
        9 => 15,
        13 => 28,
        0x10 | 0xa0 => 42,
        0xa1 => 54,
        0x11 | 0xa2 => 29,
        0xa3 => 97,
        0x12 | 0xa4 => 56,
        0xa5 => 100,
        0x14 => 58,
        0x1b => 1,
        0x20 => 57,
        0x21 => 104,
        0x22 => 109,
        0x23 => 107,
        0x24 => 102,
        0x25 => 105,
        0x26 => 103,
        0x27 => 106,
        0x28 => 108,
        0x2c => 99,
        0x2d => 110,
        0x2e => 111,
        0x5b => 125,
        0xad => 113,
        0xae => 114,
        0xaf => 115,
        0xb0 => 163,
        0xb1 => 165,
        0xb3 => 164,
        0xba => 39,
        0xbb => 13,
        0xbc => 51,
        0xbd => 12,
        0xbe => 52,
        0xbf => 53,
        0xc0 => 41,
        0xdb => 26,
        0xdd => 27,
        0xde => 40,
        _ => return None,
    })
}
fn create(mouse: bool) -> io::Result<File> {
    let f = OpenOptions::new()
        .write(true)
        .custom_flags(libc::O_NONBLOCK)
        .open("/dev/uinput")?;
    let fd = f.as_raw_fd();
    let bit = |n: u32, v: i32| unsafe { check(ioctl(fd, _IOW::<i32>(UI, n), v)) };
    bit(100, 1)?;
    if mouse {
        bit(100, 2)?;
        for axis in [0, 1, 6, 8] {
            bit(102, axis)?;
        }
        for button in 272..=276 {
            bit(101, button)?;
        }
    } else {
        for k in (0..256).filter_map(key) {
            bit(101, i32::from(k))?;
        }
    }
    let mut setup: libc::uinput_setup = unsafe { std::mem::zeroed() };
    setup.id = libc::input_id {
        bustype: 6,
        vendor: 0,
        product: if mouse { 2 } else { 3 },
        version: 1,
    };
    let name = if mouse {
        "Voltgeist Pointer"
    } else {
        "Voltgeist Keyboard"
    };
    for (c, b) in setup.name.iter_mut().zip(name.bytes()) {
        *c = b as _;
    }
    unsafe {
        check(ioctl(fd, _IOW::<libc::uinput_setup>(UI, 3), &setup))?;
        check(ioctl(fd, _IO(UI, 1)))?;
    }
    Ok(f)
}
pub struct Desktop {
    keyboard: File,
    mouse: File,
    held: BTreeMap<u16, u32>,
    wheel: [i32; 2],
}
impl Desktop {
    pub fn open() -> io::Result<Self> {
        Ok(Self {
            keyboard: create(false)?,
            mouse: create(true)?,
            held: Default::default(),
            wheel: [0; 2],
        })
    }
    fn press(&mut self, codes: &[u16], down: bool, mouse: bool) -> u32 {
        let mut held = self.held.clone();
        let mut buf = Vec::new();
        for &c in codes {
            let n = held.entry(c).or_default();
            if down {
                *n += 1;
                if *n == 1 {
                    buf.push(event(1, c, 1));
                }
            } else if *n > 0 {
                *n -= 1;
                if *n == 0 {
                    buf.push(event(1, c, 0));
                }
            }
        }
        if !buf.is_empty() {
            buf.push(event(0, 0, 0));
            if write_events(if mouse { &self.mouse } else { &self.keyboard }, &buf).is_err() {
                return 0;
            }
        }
        self.held = held;
        1
    }
    pub fn combo(&mut self, vks: &[u16], down: bool) -> u32 {
        let Some(mut codes) = vks.iter().copied().map(key).collect::<Option<Vec<_>>>() else {
            return 0;
        };
        if !down {
            codes.reverse();
        }
        self.press(&codes, down, false)
    }
    pub fn button(&mut self, index: u16, down: bool) -> u32 {
        self.press(&[272 + index], down, true)
    }
    pub fn motion(&mut self, x: i32, y: i32, v: i32, h: i32) -> u32 {
        let mut buf = Vec::with_capacity(5);
        if x != 0 {
            buf.push(event(2, 0, x));
        }
        if y != 0 {
            buf.push(event(2, 1, y));
        }
        for ((n, d), c) in self.wheel.iter_mut().zip([v, h]).zip([8, 6]) {
            *n = n.saturating_add(d);
            if *n / 120 != 0 {
                buf.push(event(2, c, *n / 120));
                *n %= 120;
            }
        }
        if buf.is_empty() {
            return 0;
        }
        buf.push(event(0, 0, 0));
        u32::from(write_events(&self.mouse, &buf).is_ok())
    }
}
impl Drop for Desktop {
    fn drop(&mut self) {
        for (&c, &count) in &self.held {
            if count > 0 {
                let _ = write_events(
                    if c >= 272 {
                        &self.mouse
                    } else {
                        &self.keyboard
                    },
                    &[event(1, c, 0), event(0, 0, 0)],
                );
            }
        }
        for f in [&self.keyboard, &self.mouse] {
            unsafe {
                ioctl(f.as_raw_fd(), _IO(UI, 2));
            }
        }
    }
}
