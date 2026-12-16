//! A route owns one virtual target and only its own physical effects.
//! The duplicated evdev descriptor shares the reader's queue and grab.
use super::*;
use libc::{uinput_ff_erase as Erase, uinput_ff_upload as Upload, _IOWR};

pub struct GameRoute {
    target: VirtualPad,
    physical: File,
    slot: u8,
    session: u64,
    requested: (bool, bool),
    grabbed: bool,
    ff: bool,
    ids: [i16; 16],
}
fn result_code(r: io::Result<()>) -> i32 {
    r.err()
        .map_or(0, |e| -e.raw_os_error().unwrap_or(libc::EIO))
}
fn grab(file: &File, on: bool) -> io::Result<()> {
    unsafe {
        check(ioctl(
            file.as_raw_fd(),
            _IOW::<i32>(INPUT, 0x90),
            i32::from(on),
        ))
    }
}
impl GameRoute {
    pub fn open(slot: u8, isolate: bool, rumble: bool) -> io::Result<Self> {
        let (file, info) = with_pad(slot, |p| (p.file.try_clone(), p.info.clone()))
            .ok_or(io::ErrorKind::NotConnected)?;
        let physical = file?;
        let mut ff = rumble && info.rumble;
        let mut target = VirtualPad::named_with_ff(NAME, ff).or_else(|e| {
            if !ff {
                return Err(e);
            }
            ff = false;
            VirtualPad::create()
        })?;
        target.send(Report::default())?;
        let mut route = Self {
            target,
            physical,
            slot,
            session: info.session,
            requested: (isolate, rumble),
            grabbed: false,
            ff,
            ids: [-1; 16],
        };
        // Grab only after output is available. Never take keyboard or mouse interfaces.
        with_pad(slot, |p| {
            if p.info.session != info.session {
                return Err(io::Error::from(io::ErrorKind::NotConnected));
            }
            route.grabbed = isolate && info.eligible && grab(&route.physical, true).is_ok();
            p.info.isolated = route.grabbed;
            p.info.forwarding = ff;
            Ok(())
        })
        .ok_or(io::ErrorKind::NotConnected)??;
        Ok(route)
    }
    pub fn current(&self, slot: u8, isolate: bool, rumble: bool) -> bool {
        self.slot == slot
            && self.requested == (isolate, rumble)
            && with_pad(slot, |p| p.info.session) == Some(self.session)
    }
    pub fn description(&self) -> String {
        format!(
            "P{} · uinput · {} · {}",
            self.slot,
            if self.grabbed {
                "isolated"
            } else if self.requested.0 {
                "isolation unavailable, both pads visible"
            } else {
                "shared input"
            },
            if self.ff {
                "rumble forwarding"
            } else {
                "no rumble forwarding"
            }
        )
    }
    pub fn send(&mut self, report: Report) -> io::Result<()> {
        self.target.send(report)?;
        if self.ff {
            self.pump()?;
        }
        Ok(())
    }
    fn upload(&mut self, mut fx: libc::ff_effect) -> io::Result<()> {
        if fx.type_ != 0x50 {
            return Err(io::ErrorKind::Unsupported.into());
        }
        let id = self
            .ids
            .get_mut(fx.id as usize)
            .ok_or(io::ErrorKind::InvalidInput)?;
        fx.id = *id;
        unsafe {
            check(ioctl(
                self.physical.as_raw_fd(),
                _IOW::<libc::ff_effect>(INPUT, 0x80),
                &mut fx,
            ))?;
        }
        *id = fx.id;
        Ok(())
    }
    fn erase(&mut self, index: usize) -> io::Result<()> {
        let id = self.ids.get_mut(index).ok_or(io::ErrorKind::InvalidInput)?;
        if *id >= 0 {
            let _ = write_events(&self.physical, &[event(21, *id as u16, 0)]);
            unsafe {
                check(ioctl(
                    self.physical.as_raw_fd(),
                    _IOW::<i32>(INPUT, 0x81),
                    i32::from(*id),
                ))?;
            }
            *id = -1;
        }
        Ok(())
    }
    fn pump(&mut self) -> io::Result<()> {
        let fd = self.target.file.as_raw_fd();
        for _ in 0..32 {
            let Some(e) = read_one(fd)? else { break };
            // Complete each kernel request even if the physical driver rejects the effect.
            unsafe {
                match (e.type_, e.code) {
                    (0x101, 1) => {
                        let mut req: Upload = std::mem::zeroed();
                        req.request_id = e.value as u32;
                        check(ioctl(fd, _IOWR::<Upload>(UI, 200), &mut req))?;
                        req.retval = result_code(self.upload(req.effect));
                        check(ioctl(fd, _IOW::<Upload>(UI, 201), &req))?;
                    }
                    (0x101, 2) => {
                        let mut req: Erase = std::mem::zeroed();
                        req.request_id = e.value as u32;
                        check(ioctl(fd, _IOWR::<Erase>(UI, 202), &mut req))?;
                        req.retval = result_code(self.erase(req.effect_id as usize));
                        check(ioctl(fd, _IOW::<Erase>(UI, 203), &req))?;
                    }
                    (21, code) => {
                        if let Some(&id) = self.ids.get(code as usize).filter(|id| **id >= 0) {
                            write_events(&self.physical, &[event(21, id as u16, e.value)])?;
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(())
    }
}
pub(super) fn read_one(fd: i32) -> io::Result<Option<input_event>> {
    let mut e = event(0, 0, 0);
    let n = unsafe {
        libc::read(
            fd,
            (&mut e as *mut input_event).cast(),
            std::mem::size_of_val(&e),
        )
    };
    if n < 0 {
        let err = io::Error::last_os_error();
        if matches!(
            err.kind(),
            io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
        ) {
            return Ok(None);
        }
        return Err(err);
    }
    if n as usize != std::mem::size_of_val(&e) {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(Some(e))
}
impl Drop for GameRoute {
    fn drop(&mut self) {
        if self.grabbed {
            let _ = grab(&self.physical, false);
        }
        with_pad(self.slot, |p| {
            if p.info.session == self.session {
                p.info.isolated = false;
                p.info.forwarding = false;
            }
        });
        for i in 0..self.ids.len() {
            let _ = self.erase(i);
        }
    }
}
