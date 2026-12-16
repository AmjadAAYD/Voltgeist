//! Integration checks for a disposable VM. No desktop or host devices allowed.
use super::route::read_one;
use super::*;
use std::thread::{sleep, spawn};
fn node(label: &str) -> PathBuf {
    for e in fs::read_dir("/sys/class/input").unwrap().flatten() {
        if e.file_name().to_string_lossy().starts_with("event")
            && fs::read_to_string(e.path().join("device/name"))
                .unwrap_or_default()
                .trim()
                == label
        {
            return Path::new("/dev/input").join(e.file_name());
        }
    }
    panic!("missing {label}");
}
fn reader(label: &str) -> File {
    OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(node(label))
        .unwrap()
}
fn events(file: &File) -> Vec<(u16, u16, i32)> {
    let mut found = Vec::new();
    while let Some(e) = read_one(file.as_raw_fd()).unwrap() {
        if e.type_ != 0 {
            found.push((e.type_, e.code, e.value));
        }
    }
    found
}
fn guest() {
    assert!(Path::new("/run/voltgeist-test-guest").is_file());
}
#[test]
#[ignore = "Isolated Linux VM only"]
fn isolated_kernel_desktop() {
    guest();
    let mut d = desktop::Desktop::open().unwrap();
    let k = reader("Voltgeist Keyboard");
    let m = reader("Voltgeist Pointer");
    for (keys, down) in [
        ([0xa2, 0x41], true),
        ([0xa2, 0x42], true),
        ([0xa2, 0x41], false),
        ([0xa2, 0x42], false),
    ] {
        assert_eq!(d.combo(&keys, down), 1);
    }
    assert_eq!(
        events(&k),
        vec![
            (1, 29, 1),
            (1, 30, 1),
            (1, 48, 1),
            (1, 30, 0),
            (1, 48, 0),
            (1, 29, 0)
        ]
    );
    d.motion(11, -7, 0, 0);
    for _ in 0..5 {
        d.motion(0, 0, 24, -24);
    }
    d.button(0, true);
    d.button(0, false);
    assert_eq!(
        events(&m),
        vec![
            (2, 0, 11),
            (2, 1, -7),
            (2, 8, 1),
            (2, 6, -1),
            (1, 272, 1),
            (1, 272, 0)
        ]
    );
    assert!(!poll_slot(1).connected);
}
#[test]
#[ignore = "Isolated Linux VM only"]
fn isolated_kernel_six_models() {
    guest();
    use voltgeist_protocol::ControllerModelId::*;
    for (id, model) in [
        (0x310b, EightbitdoUltimate2Wireless),
        (0x310a, EightbitdoUltimate2c),
        (0x6007, EightbitdoUltimateBt),
        (0x3012, EightbitdoUltimate24g),
        (0x6003, EightbitdoPro2),
        (0x200f, EightbitdoUltimate3Mode),
    ] {
        let mut pad = VirtualPad::create_node("Fixture", false, 0x2dc8, id).unwrap();
        sleep(Duration::from_millis(530));
        let info = device_info(1).unwrap();
        assert_eq!(info.model, Some(model));
        assert!(info.triggers && info.paired_axes && !info.rumble);
        let other = reader("Fixture");
        let mut route = GameRoute::open(1, true, true).unwrap();
        let game = reader(NAME);
        assert!(device_info(1).unwrap().isolated);
        assert!(route.current(1, true, true) && !route.current(2, true, true));
        let report = Report {
            buttons: 4096,
            sticks: [1234, -4567, 777, -888],
            triggers: [33, 77],
        };
        pad.send(report).unwrap();
        assert_eq!(poll_buttons_fast(1), Some(4096));
        assert!(events(&other).is_empty());
        route.send(report).unwrap();
        assert!(events(&game).contains(&(1, 304, 1)));
        drop(route);
        assert!(!device_info(1).unwrap().isolated);
        pad.send(Report::default()).unwrap();
        assert!(events(&other).contains(&(1, 304, 0)));
        let shared = GameRoute::open(1, false, false).unwrap();
        assert!(!device_info(1).unwrap().isolated);
        drop(pad);
        assert!(!shared.current(1, false, false));
        assert!(!poll_slot(1).connected);
        println!("{model:?} simulated input, isolation, release and removal passed");
    }
}
#[test]
#[ignore = "Isolated Linux VM only"]
fn isolated_kernel_ff() {
    guest();
    let fixture = VirtualPad::named_with_ff("FF fixture", true).unwrap();
    sleep(Duration::from_millis(540));
    let mut route = GameRoute::open(1, true, true).unwrap();
    assert!(device_info(1).unwrap().forwarding);
    let physical = spawn(move || {
        let fd = fixture.file.as_raw_fd();
        let mut seen = Vec::new();
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(9) {
            let Some(e) = read_one(fd).unwrap() else {
                sleep(Duration::from_millis(1));
                continue;
            };
            unsafe {
                match (e.type_, e.code) {
                    (0x101, 1) => {
                        let mut req: libc::uinput_ff_upload = std::mem::zeroed();
                        req.request_id = e.value as u32;
                        check(ioctl(
                            fd,
                            libc::_IOWR::<libc::uinput_ff_upload>(UI, 200),
                            &mut req,
                        ))
                        .unwrap();
                        assert_eq!(req.effect.type_, 0x50);
                        assert_eq!(req.effect.replay.length, 320);
                        assert_eq!(*req.effect.u.as_ptr().cast::<[u16; 2]>(), [65535, 32767]);
                        req.retval = 0;
                        check(ioctl(fd, _IOW::<libc::uinput_ff_upload>(UI, 201), &req)).unwrap();
                        seen.push(2);
                    }
                    (0x101, 2) => {
                        let mut req: libc::uinput_ff_erase = std::mem::zeroed();
                        req.request_id = e.value as u32;
                        check(ioctl(
                            fd,
                            libc::_IOWR::<libc::uinput_ff_erase>(UI, 202),
                            &mut req,
                        ))
                        .unwrap();
                        req.retval = 0;
                        check(ioctl(fd, _IOW::<libc::uinput_ff_erase>(UI, 203), &req)).unwrap();
                        seen.push(3);
                        return (fixture, seen);
                    }
                    (21, _) => seen.push(e.value),
                    _ => {}
                }
            }
        }
        panic!("missing FF requests {seen:?}")
    });
    let game = spawn(|| {
        let file = reader(NAME);
        let fd = file.as_raw_fd();
        let mut fx = effect(-1, 100, 50, 320);
        unsafe {
            check(ioctl(fd, _IOW::<libc::ff_effect>(INPUT, 0x80), &mut fx)).unwrap();
        }
        write_events(
            &file,
            &[event(21, fx.id as u16, 1), event(21, fx.id as u16, 0)],
        )
        .unwrap();
        unsafe {
            check(ioctl(fd, _IOW::<i32>(INPUT, 0x81), i32::from(fx.id))).unwrap();
        }
    });
    let start = Instant::now();
    while !game.is_finished() && start.elapsed() < Duration::from_secs(10) {
        route.send(Report::default()).unwrap();
        sleep(Duration::from_millis(1));
    }
    game.join().unwrap();
    let (fixture, seen) = physical.join().unwrap();
    assert!(
        seen.starts_with(&[2, 1, 0]) && seen.ends_with(&[3]),
        "{seen:?}"
    );
    drop(route);
    drop(fixture);
    assert!(!poll_slot(1).connected);
}
