#!/usr/bin/env bash
# Run from a Linux x86-64 build machine with Rust, QEMU, static BusyBox, cpio
# and an x86-64 kernel with evdev, devtmpfs and uinput built in. No host device access.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
kernel="$(realpath "${1:?Pass the path to a Linux bzImage or vmlinuz}")"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cd "$root"
cargo test --locked -p voltgeist-transport --lib --no-run --message-format=json > "$tmp"/bin.json
prog=$(python3 -c 'import sys,json;print([a["executable"] for a in map(json.loads,sys.stdin) if a.get("executable")][-1])' <"$tmp"/bin.json)
mkdir -p "$tmp"/guest/{bin,sys,dev,proc,run,tmp}
cp "$prog" "$tmp"/guest/test

# Compile a second, throwaway application to drive the unmodified PC Mode runtime.
# Only the fixture producer has a constructor that can name a synthetic gamepad.
mkdir -p "$tmp"/routecheck/src
cd "$tmp"/routecheck
cat > Cargo.toml <<END
[package]
name="routecheck"
version="0.1.0"
edition="2021"
[dependencies]
serde={version="1",features=["derive"]}
libc="0.2"
voltgeist-protocol={path="$root/crates/voltgeist-protocol"}
voltgeist-pcmode={path="$root/crates/voltgeist-pcmode"}
voltgeist-transport={path="$root/crates/voltgeist-transport"}
END
cp "$root"/Cargo.lock .
cp "$root"/crates/voltgeist-transport/src/linux_*.rs src/
echo 'pub fn fixture()->VirtualPad {VirtualPad::named("Fixture P1").unwrap()}' >> src/linux_pad.rs
cat >src/main.rs <<'END'
use voltgeist_transport::{xinput,linux_pad::device_info};
use voltgeist_pcmode::{pipeline::PcModeConfig,runtime::PcModeRuntime};
use std::{thread::sleep,time::Duration};
mod linux_pad;
fn expect(value:bool){
 for _ in 0..150 {
    if device_info(1).is_some_and(|p|p.isolated==value){return;}
    sleep(Duration::from_millis(15));
 }
 panic!("expected isolation {value}");
}
fn main(){
 assert!(std::path::Path::new("/run/voltgeist-test-guest").is_file());
 let mut fixture=linux_pad::fixture();
 let mut rt=PcModeRuntime::new();
 let mut cfg=PcModeConfig::default();
 cfg.enabled=true;
 cfg.hide_physical_pad=true;
 rt.start(1,cfg.clone());
 expect(true);
 println!("PASS start");
 let chord=linux_pad::Report{buttons:48,..Default::default()};
 fixture.send(chord).unwrap();expect(false);
 println!("PASS pause");
 fixture.send(Default::default()).unwrap();sleep(Duration::from_millis(120));
 fixture.send(chord).unwrap();expect(true);
 println!("PASS resume");
 fixture.send(Default::default()).unwrap();
 cfg.hide_physical_pad=false;
 rt.update_config(cfg.clone()); expect(false);
 cfg.hide_physical_pad=true;
 rt.update_config(cfg.clone());expect(true);
 println!("PASS live changes");
 drop(fixture);
 sleep(Duration::from_millis(160));
 assert!(device_info(1).is_none());
 let _next=linux_pad::fixture();expect(true);
 println!("PASS unplug / reconnect");
 rt.stop();expect(false);
 println!("PASS stop");
}
END
cargo build --offline
cp target/debug/routecheck "$tmp"/guest/
cd "$tmp"/guest
cp "$(command -v busybox)" bin/
ln -sf busybox bin/sh
ldd test routecheck | awk '/=> \//{print $3} /^\s*\//{print $1}' | sort -u | xargs -r cp --parents -t .
cp --parents /lib64/ld-linux-x86-64.so.2 .
cat >init <<'END'
#!/bin/sh
/bin/busybox --install -s /bin
mount -t devtmpfs devtmpfs /dev
mount -t proc proc /proc
mount -t sysfs sysfs /sys
touch /run/voltgeist-test-guest
uname -a
ls -l /dev/uinput
/test --ignored isolated_kernel --test-threads=1 --nocapture && echo PASS-KERNEL
/routecheck && echo PASS-RUNTIME
poweroff -f
END
chmod +x init
find . |cpio --quiet -o -H newc >"$tmp"/guest.cpio
timeout 65 qemu-system-x86_64 -machine accel=tcg -cpu max -smp 2 -m 480M -nographic -no-reboot -nic none -kernel "$kernel" -initrd "$tmp"/guest.cpio -append 'console=ttyS0 quiet panic=1' | tee "$tmp/serial"
grep -q PASS-KERNEL "$tmp/serial"
grep -q PASS-RUNTIME "$tmp/serial"
