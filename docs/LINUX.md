# Voltgeist V0.029 for Linux

The preview targets Ubuntu 24.04 on x86-64. The installer does not change controller permissions or load modules. Run the application as your normal desktop user.

## Install

From the directory containing the download, run

```sh
sudo apt install ./voltgeist_0.29.0_amd64.deb
voltgeist
```

For the archive version, extract it and start Voltgeist directly.

```sh
tar -xzf voltgeist-0.29.0-linux-x86_64.tar.gz
cd Voltgeist
./voltgeist
```

The archive uses the host's shared libraries. It needs glibc 2.39 or later, WebKitGTK 4.1, GTK 3, libxdo3 and Ayatana AppIndicator. For a user-local launcher, run `./install-linux.sh --no-pc-mode` inside the extracted directory. Choose one installation method. Install future releases using the Linux package. The Windows executable updater is disabled on Linux.

## Connect and test

1. Connect a controller in PC or XInput mode. In Studio, assign the correct model and player for shared USB IDs. Linux uses evdev gamepad devices. Switch, DInput and vendor modes may expose different controls.
2. Open **Studio → PC Mode → Input check**. Move both sticks, squeeze both triggers and press the standard controls. Try the Device tab for drift and session calibration.
3. For software remaps and curves, select **Set up uinput** if needed. The optional system prompt installs `/etc/udev/rules.d/70-voltgeist-controllers.rules` and `/etc/modules-load.d/voltgeist-uinput.conf`, then triggers `uinput`, `hidraw`, `input`, and `usb` udev rules. You can also click **Reload udev & BlueZ** anytime from the same card, or run `./install-linux.sh --with-pc-mode`. Only enable this on a trusted system. Reconnect the controller if permissions do not refresh immediately.
4. Enable PC Mode, then open the game. Select **Voltgeist Virtual Gamepad**. Keep **Prevent double input** enabled to isolate the selected gamepad while PC Mode runs. Check for **Isolated** in the routing card. If a second controller still sends input, disable Steam Input for that game only. Some games need to restart to discover a new gamepad.

The virtual pad carries stick curves, deadzones, remaps, turbo, SOCD and rapid triggers. The G7 Pro 8K limit affects the virtual axes after processing. A 12-bit setting gives 4,096 possible output levels. Firmware behavior and actual sensor resolution are separate.

## Compatibility

- **8BitDo Native HID (V1 and V2):** Ultimate 2 Wireless, Ultimate Bluetooth, Ultimate 2.4G, and Pro 2 now support native `/dev/hidraw*` profile readback, dirty-chunk writes, per-format flash commits with mandatory full readback byte comparison, live 2.4G dongle battery telemetry, Fire Ring 24-LED palettes, and V1 macros while automatically keeping the sibling `/dev/input/eventN` node open so `xpad` stays polled. Firmware-flashing and bootloader opcodes remain hard-blocked. Ultimate 2C and Ultimate 3-Mode continue to use PC Mode profiles and live input diagnostics.
- **Ambient Screen RGB and X20 Pro Serial Screen Upload:** Ambient Screen Sync samples left/right display edges via `grim` on Wayland or `import` on X11 when installed, falling back cleanly otherwise. EasySMX X20 Pro White Flash Mode (`VID_EEEF&PID_268A`) supports direct `/dev/ttyACM*` still and animation uploads with CRC32 verification.
- **Discord Rich Presence:** Connects automatically to native Discord, Flatpak Discord, Snap Discord, Vesktop, Equibop, and ArmCord local IPC sockets.
- **Floating HUD Overlay and Disconnect Watchdog:** Overlay windows set native `skip_taskbar` and `always_on_top`, Quick Tray Popover queries X11 `_NET_WORKAREA` when available, and Disconnect Watchdog inspects both `journalctl -k` and `dmesg` for USB, xHCI, `hid-generic`, `xpad`, and Bluetooth resets plus `VID 2DC8` autosuspend flags.
- The X01 uses standard Linux gamepad controls. Independent M and M1 through M4 signals use the Windows XUSB reader. Stock firmware may not expose them. No firmware changes are included.
- **Forward game rumble** relays game FF_RUMBLE effects to the selected writable evdev controller. It needs a compatible driver and Eco Saver off. If you use audio haptics, try one vibration source at a time. Wheel and spring effects are outside this release.
- Mouse and keyboard bindings create two uinput devices while needed on Wayland and X11. The X11 fallback uses xdotool when uinput is unavailable. Desktop shortcuts follow your compositor and keyboard layout. Without DISPLAY, the X11 HUD hotkey is unavailable. Audio capture needs parec from pulseaudio-utils and a compatible PulseAudio or PipeWire session.
- The Linux test guest verified kernel input handling using simulated controllers. Real controllers, proprietary hardware commands, in-game behavior and Bluetooth pairing remain unverified.

## Steam Deck and Gamescope

Open Voltgeist in Desktop Mode first. Check the host libraries above and gamepad permissions. The archive can run from your home directory. No root filesystem changes are required to run the app. Use the system package only on a compatible Debian or Ubuntu host.

Add the extracted `voltgeist-gamescope` launcher to Steam as a non-Steam game. In an existing Gaming Mode session, pass `--existing` if your environment does not identify Gamescope. On the desktop, the launcher requests 1280 by 800 fullscreen in Gamescope if installed and opens normally otherwise. Steam Deck detection alone does not force fullscreen in Desktop Mode. Put the virtual pad first in Steam's controller order and leave a separate navigation device available. SteamOS packages, an actual Deck and Gamescope gameplay still need validation.

## Physical and virtual input

Only the selected gamepad event node is grabbed, after virtual output starts. Mixed keyboard or mouse nodes and Steam Virtual devices stay shared. Pause with View + Menu for about one second, disable PC Mode or exit to release the grab. If another application owns the device or reads a separate raw interface, isolation may be incomplete. In that case choose the virtual gamepad in your game and avoid a second remapper. Turning isolation or rumble on or off reconnects the virtual target.

## 8BitDo player check

The Linux picker reads the selected gamepad's vendor and product IDs. The following IDs come from the existing Voltgeist model table. A matching ID gives a candidate. Some controller modes report a generic ID. Manually assign those models and check inputs.

| Profile | Product IDs for vendor 2DC8 |
| --- | --- |
| Ultimate 2 Wireless | 310B, 6013 |
| Ultimate 2C | 310A |
| Ultimate Bluetooth | 6007 |
| Ultimate 2.4G | 3012 |
| Pro 2 | 6003, 6006 |
| Ultimate 3-Mode | 200F |

Shared or recovery IDs 3106, 3109 and 3013 stay unassigned. In **Studio → PC Mode → Input check**, press all 18 controls, sweep both sticks through the eight directions and choose **Test rumble**. Report whether you felt the pulse. **Save input report** records the selected profile, observed controls, missing inputs, directions, reported motor result and available device IDs. It omits serial numbers and device paths. Repeat per connection mode. No report enables firmware writes.

## Troubleshooting and removal

For missing input, check that the controller appears in /proc/bus/input/devices and that your desktop session has access to its gamepad event node. For missing output, check that /dev/uinput exists and is writable by your session. A container may not expose it. Avoid running the app as root.

Remove the Debian package with `sudo apt remove voltgeist`. For archive installs, run `./install-linux.sh --uninstall` (add `--remove-pc-mode` to also remove `/etc/udev/rules.d/70-voltgeist-controllers.rules` and `/etc/modules-load.d/voltgeist-uinput.conf` and reload udev). Existing older 99-voltgeist rules are left untouched.

## Build from source

Install the Tauri 2 Linux build prerequisites and Rust stable. Run `npm ci`, `npm run build`, `cargo test --workspace --locked`, then `cargo build --locked --release -p voltgeist --bin voltgeist --features tauri/custom-protocol`. Run `bash packaging/linux/package-x64.sh` to create both packages under target/packages. The separate isolated kernel test requires a disposable Linux VM with no real devices.
