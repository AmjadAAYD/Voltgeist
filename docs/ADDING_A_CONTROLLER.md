# Adding a New Controller to Voltgeist

This guide explains how Voltgeist handles controllers end to end, including **button remapping, turbo, macros, stick and trigger curves, deadzones, vibration, battery, auto-detection, and the 3D physical-button overlay**.

It is written specifically so a contributor with physical hardware in hand (for example, a **GameSir Nova Lite**, **Nova 2 Lite**, **Super Nova**, **Kaleid**, or any third-party controller) can add full support cleanly and safely.

---

## 1. Two Ways a Controller Works in Voltgeist

Before writing any code, check which tier your controller belongs to. Every controller in Voltgeist uses one of two architectures:

```mermaid
flowchart TD
    HW["Physical Controller (USB / 2.4 GHz / BLE)"] --> DET["1. Detection (usb_pnp.rs + xinput.rs + gamesir_hid.rs)"]
    DET --> CHECK{"Exposes writable hardware config channel? (e.g. GameSir 0xFFF0 HID or BLE GATT)"}
    CHECK -->|Yes: Tier 2 Native| NATIVE["Native Onboard Bank Engine (gamesir.rs / keylinker.rs / d10.rs)"]
    CHECK -->|No: Tier 1 Software| PCMODE["PC Mode Engine (voltgeist-pcmode + ViGEmBus / uinput)"]
    NATIVE --> UI["Voltgeist Studio UI + 3D HUD Overlay"]
    PCMODE --> UI
```

### Tier 1: Software / PC Mode + Full Native Recognition (`native_supported: false`)
Use this if the controller **does not** have an official desktop configuration protocol (or as your first PR while reverse-engineering hardware writes).
- **What still works 100% automatically through `crates/voltgeist-pcmode/`:**
  - Button remapping and multi-button chords
  - Rapid-fire turbo
  - Multi-step macros (`Once`, `Repeat N`, `Hold Loop`, `Toggle Loop`)
  - 10-point monotonic stick and trigger curves (`AnalogStudioChannel`)
  - Inner/outer deadzones, radial and axial anti-deadzone, gate morphing, axis rotation, smoothing
  - Rapid Trigger and Snap Tap (SOCD)
  - Mouse Mode + Keyboard bindings
  - 4-motor neural audio-to-haptics (`crates/voltgeist-haptics/`)
  - Live battery reading (XInput + OS Bluetooth PnP battery)
  - Per-model 3D physical-button HUD overlay and Discord Rich Presence
- **Example (GameSir Nova Lite):** The original **GameSir Nova Lite (T4n Lite)** is a multi-mode controller (XInput 2.4 GHz dongle / Switch / DS4 / BLE) that does **not** support GameSir Connect or GameSir Nexus desktop configuration. Unless your specific firmware exposes a `VID 0x3537` Usage Page `0xFFF0` HID interface, **Tier 1** is the honest, full-featured path for Nova Lite so Buttons, Macros, Curves, Deadzones, Turbo, Battery, and the 3D Overlay all work without faking hardware writes.

### Tier 2: Full Native Onboard Hardware Config (`native_supported: true`)
Use this if the controller exposes a verified hardware configuration channel, such as GameSir's `VID 0x3537` Usage Page `0xFFF0` HID channel (`Report ID 0x0F / 0x10 / 0x12`), EasySMX KeyLinker BLE GATT, KRLY BLE, or WinUSB.
- Writes button remaps, turbo, paddle macros, stick/trigger curves, deadzones, polling rate, motors, gyro, and RGB **directly into the controller's onboard flash memory banks**, in addition to supporting PC Mode.

---

## 2. Step 0: Inspect Your Controller Safely First

Never guess VIDs, PIDs, or register offsets. Gather the exact USB/HID/BLE metadata from your physical pad first:

1. Plug in the controller (test **USB wired**, **2.4 GHz dongle**, and **Bluetooth** separately, because each mode often uses a different PID).
2. Inside Voltgeist, open **Settings -> Feedback & Support -> Controller Scan** to capture a sanitized hardware snapshot (VID, PID, HID interfaces, PnP IDs, XInput slot, OS Bluetooth battery).
3. On Windows, you can also verify HID Usage Pages with PowerShell or `hidapitester --list-detail`:
   - Look for `VID_3537` (GameSir) and check whether any interface exposes **Usage Page `0xFFF0`** (64-byte reports, Report IDs `0x0F`, `0x10`, `0x12`).
   - Record the exact hex `PID` for **every mode**:
     - Wired USB mode PID
     - 2.4 GHz Dongle (connected) PID
     - 2.4 GHz Dongle (idle / controller asleep) PID
     - Bluetooth XInput / DS4 / Switch PID (if applicable)

> [!CAUTION]
> **Hard Safety Rules (Non-Negotiable)**
> - Never add or send firmware update / OTA / bootloader commands.
> - Never copy register byte offsets blindly from another GameSir model. For example, Cyclone 2 (680-byte bank), G7 Pro 8K (`0x0430`-byte bank), Tarantula Pro 8K (`0x0780`-byte bank), and G7 Pro / G7 SE all use **different addresses** for sticks, triggers, paddles, and macros. Writing wrong offsets can corrupt an onboard bank.
> - Never upload proprietary manufacturer DLLs, APKs, or unredacted captures containing serial numbers or MAC addresses to issues or PRs.

---

## 3. Exact Files to Touch (Complete Integration Checklist)

Adding a new controller cleanly touches these exact locations across Rust, TypeScript, and assets:

| # | File | What to Add |
|---|---|---|
| 1 | `crates/voltgeist-protocol/src/models.rs` | Add variant to `ControllerModelId`, update `is_gamesir()` (if GameSir), add `ControllerCatalogEntry` in `controller_catalog()` with real finishes, motor count, polling rate, and `macro_slots`. |
| 2 | `crates/voltgeist-protocol/src/gamesir.rs` | *(GameSir models)* Add VID/PID entries in `gamesir_device_from_vid_pid()`, battery support flag in `gamesir_model_has_battery()`, profile bank size in `gamesir_model_profile_size()`, and (for Tier 2) register compiler + decoder hooks. |
| 3 | `crates/voltgeist-transport/src/usb_pnp.rs` | Ensure USB / 2.4 GHz / Bluetooth PnP instance strings map cleanly to your model (and never misclassify as EasySMX X20 or generic XInput). |
| 4 | `crates/voltgeist-transport/src/gamesir_hid.rs` | *(Tier 2 GameSir only)* Verify `probe_gamesir_hid()`, `poll_gamesir_telemetry_fast()`, and `apply_gamesir_full_hid()` route cleanly for your model. |
| 5 | `src-tauri/src/lib.rs` | Check slot auto-detection (`refresh_live_hardware`) and model-specific apply routing (`apply_studio_config` / `apply_gamesir_full_config`). Note: if a GameSir pad is **Tier 1** (`native_supported: false`), do **not** route its Studio Apply into `apply_gamesir_full_hid`; route it to PC Mode instead! |
| 6 | `src/bridge.ts` | Add the exact snake_case ID to `ControllerModelId` union and add matching `PREVIEW_CATALOG` entry. |
| 7 | `src/lib/gamesirModels.ts` | *(GameSir models)* Add a `GameSirModelSpec` entry describing poll rates, deadzone step (`0.1` vs `1`), curve points (`3` vs `5`), macro slots, gyro style, lighting style, and battery flag. |
| 8 | `src/components/Controller3DMini.tsx` | Add pixel-calibrated normalized coordinates (`ls`, `rs`, `dpad`, `a`, `b`, `x`, `y`, `view`, `menu`, `home`, `stickRadius`, `dpadRadius`, `faceRadius`) in `GEOMETRY_BY_MODEL` so the 3D overlay animates the actual physical buttons and thumbsticks. |
| 9 | UI Pickers & Helpers | Add model ID to `src/components/PhysicalControllerOverlay.tsx`, `src/views/ps5/PS5AccessoryPicker.tsx`, `src/components/FeedbackSupportPanel.tsx`, and `src/views/studio/SetupsCommunityMousePages.tsx`. |
| 10 | `public/controllers/<model_id>/` | Add clean transparent official renders: `front-full.webp`, `rear-full.webp`, `wallpaper.webp`, and optional `finishes/<finish_id>/{front-full,rear-full}.webp` (1024x768 `4:3` for GameSir, 1024x683 `3:2` for EasySMX/Xbox). Never use fake tint masks. |

---

## 4. Deep Dive: GameSir `VID 0x3537` HID Protocol (Buttons, Macros, Curves, Deadzones)

If your controller **does** expose GameSir's `VID 0x3537` Usage Page `0xFFF0` interface (Tier 2), here is the exact wire protocol already implemented in `crates/voltgeist-protocol/src/gamesir.rs` and `crates/voltgeist-transport/src/gamesir_hid.rs`.

### 4.1 HID Framing & Transport Rules
- **Windows:** Opens the `0xFFF0` HID collection non-exclusively (`FILE_SHARE_READ | FILE_SHARE_WRITE`, `FILE_FLAG_OVERLAPPED`). Zero Zadig or WinUSB driver replacement needed.
- **Linux:** Uses `/dev/hidraw*` with `packaging/linux/70-voltgeist-controllers.rules`.
- **Report IDs (64-byte packets, 58 bytes payload per chunk):**
  - `0x0F` (`GAMESIR_OUTPUT_REPORT_ID`): Host -> Controller command packet.
  - `0x10` (`GAMESIR_RESPONSE_REPORT_ID`): Controller -> Host ACK / bank read data.
  - `0x12` (`GAMESIR_STATE_REPORT_ID`): Controller -> Host live telemetry (sticks, triggers, L4/R4/M, gyro, accel, battery level, charge state, live LEDs).
- **Packet Format (`build_gamesir_packet`):**
  ```text
  Byte 0:      0x0F (Report ID)
  Byte 1:      command byte
  Byte 2..63:  command arguments (zero-padded to 64 bytes)
  ```
- **Core Command IDs (`gamesir_cmd`):**
  - `0x03` (`WRITE_PROFILE`): Write chunked bytes `[bank, addr_hi, addr_lo, len, payload...]` (max 58 bytes per packet).
  - `0x04` (`READ_PROFILE`): Read chunked bytes `[bank, addr_hi, addr_lo, len]` -> replies on `0x10` with `0x05` (`READ_PROFILE_ACK`).
  - `0x07` (`SWITCH_PROFILE`): Switch active onboard bank (`1..=4`, or `1..=3` on G7 SE).
  - `0x09` (`READ_FW_VERSION`): Read controller + dongle firmware versions (`0x0A` reply).
  - `0x0B` (`READ_CURRENT_PROFILE`): Read active bank number (`0x0C` reply).
  - `0x20` (`VIBRATE`): Rumble test `[0x66, 0x55, left_0_100, right_0_100]`.
  - `0xF2` (`HEARTBEAT`): Keep-alive / test mode flag.
- **Memory Banks (`gamesir_bank`):**
  - Banks `1..=4`: Onboard game profiles `P1..P4` (G7 SE uses `1..=3`).
  - Bank `5`: Shift Layer (`SHIFT`).
  - Bank `32` (`0x20`): Lighting, Home Ring, and Charging Dock power settings.
- **Read-Modify-Diff-Write Pattern:** Voltgeist reads the current bank first (`gamesir_read_profile_packets`), compiles only the model-verified register writes (`compile_gamesir_register_writes`), or computes minimal changed byte ranges (`gamesir_diff_range`), so unknown firmware bytes are never clobbered.

### 4.2 Buttons & 3-Key Chords (`remap_slot_addr` + `gamesir_keycode_from_label`)
All currently supported GameSir `0xFFF0` models share the standard 16 button slots starting at `0x0042` (7-byte stride per button):

| Slot | Bank Offset | Slot | Bank Offset |
|---|---|---|---|
| D-Pad Up | `0x0042` | A | `0x007A` |
| D-Pad Down | `0x0049` | B | `0x0081` |
| D-Pad Left | `0x0050` | X | `0x0088` |
| D-Pad Right | `0x0057` | Y | `0x008F` |
| LB | `0x005E` | View / Back | `0x009D` |
| RB | `0x0065` | Menu / Start | `0x00A4` |
| L3 / LS | `0x006C` | Capture / Share | `0x00AB` |
| R3 / RS | `0x0073` | L4 / R4 / L5 / R5 | Model-specific (see `remap_slot_addr`) |

- **7-byte Cyclone / 8K button slot encoding:**
  - `+0`: `map_enabled` (`0x00` = default, `0x01` = remapped)
  - `+1..+3`: up to 3 simultaneous target keycodes `[code1, code2, code3]`
  - `+4`: `turbo_enabled` (`0x00` / `0x01`)
  - `+5`: `turbo_speed` (`0..=30` Hz)
  - `+6`: `toggle` (`0x00` / `0x01`)
- **Nexus family (G7 Pro / G7 SE) remap encoding:** 2 bytes `[enable, single_keycode]`.
- **Verified Keycodes (`gamesir_keycode_from_label`):**
  - `0` = Default, `255` = Disabled
  - `1..4` = D-Pad Up / Down / Left / Right
  - `5` = LB, `6` = RB, `7` = L3, `8` = R3
  - `9` = A, `10` = B, `11` = X, `12` = Y
  - `13` = Home, `14` = View, `15` = Menu, `16` = Capture
  - `17` = L4, `18` = R4, `19` = LT, `20` = RT
  - `21..24` = LS Up/Down/Left/Right, `25..28` = RS Up/Down/Left/Right
  - `200..202` = Mouse Left/Middle/Right, `205..206` = Scroll Up/Down
  - `230` = Mute, `231` = Shift Layer

### 4.3 Hardware Macros (`paddle_macro_block_addr`)
Each programmable back/extra button block starts with its 5-byte remap header (`base + 0..4`), followed immediately at `base + 5` by the hardware macro record:

```text
base + 0x05 : macro_enabled    (0 = off, 1 = on)
base + 0x06 : flags            (bit 0 = hold_to_trigger, bit 1 = loop_enabled)
base + 0x07 : loop_interval    (loop_ms / 100, clamped 0..255)
base + 0x08 : step_count       (max 30 on Cyclone 2, 31 on G7 Pro 8K, 32 on Tarantula 8K)
base + 0x09 : steps[]          (5 bytes per step):
              [0]     keycode      (see section 4.2)
              [1..2]  hold_ms      (u16 big-endian, 10..10000 ms)
              [3..4]  delay_ms     (u16 big-endian, 0..10000 ms)
```

- **Paddle block spacing varies by model:**
  - Cyclone 2: `L4 @ 0x00B2`, `R4 @ 0x0151` (`0x9F` bytes each, 30 steps max)
  - G7 Pro 8K: `L4 @ 0x00B2`, `R4 @ 0x015B`, `L5 @ 0x0204`, `R5 @ 0x02AD` (`0xA9` bytes each, 31 steps max)
  - Tarantula Pro 8K: 9 blocks (`L4, R4, C1..C4, T1..T3`) at `0x00B2 + i * 0xA9` (32 steps max), shifting all subsequent analog and gyro registers by `+5 * 0xA9` (`+0x34D`).

### 4.4 Stick & Trigger Curves, Deadzones, and Hair Triggers
Every model uses one of two analog formats in `compile_gamesir_register_writes`:

1. **8-bit Deadzones + 3-Point Curves** (Cyclone 2, G7 Pro, G7 SE):
   - Deadzone block (4 bytes): `[dz_min_pct, dz_max_pct, adz_min_pct, adz_max_pct]` (`0..=100`).
   - Curve block (10 bytes, `encode_curve_block(pts, 3)`):
     `[mode (0x00 linear / 0x03 custom), 0x64, 0x00, 0x00, x1, y1, x2, y2, x3, y3]` where `(x, y)` are in `0..=255`.
2. **16-bit Big-Endian `x10` (0.1% step) Deadzones + 5-Point Stick Curves** (G7 Pro 8K, Tarantula Pro 8K):
   - Deadzone block (8 bytes): `[dz_min_be16, dz_max_be16, adz_min_be16, adz_max_be16]` where `1000 = 100.0%` and `25 = 2.5%`.
   - Stick curve block (12 bytes, `encode_curve_block(pts, 5)`):
     `[mode (0x00 linear / 0x03 custom), 0x64, x1, y1, x2, y2, x3, y3, x4, y4, x5, y5]`.
   - Trigger curves remain 3-point (10 bytes).
3. **Hair Triggers (`encode_hair_block`):**
   - `0x00` = Off, `0x81` = Adaptive Hair Trigger, `0x82` = Fixed Hair Trigger.
   - Cyclone 2 and 8K models append 2 threshold bytes `[start_1_95, end_5_100]`; G7 Pro / G7 SE write only the 1-byte mode flag.
4. **Raw Stick Mode:** 1-byte boolean right before the stick deadzone block (`0x00` circular, `0x01` raw/square).

### 4.5 Motors, Polling Rate, Gyro, and Battery
- **Motors (`0x0020`):** `[vib_left, vib_right]` (0..100). Quad-motor pads (G7 Pro, G7 SE) add `[vib_trig_left, vib_trig_right]` at `0x0022..0x0023` (and G7 Pro adds trigger force/sync flags at `0x0024..0x0025`).
- **Polling Rate:** `0 = 250 Hz`, `1 = 500 Hz`, `2 = 1000 Hz`, `3 = 2000 Hz`, `4 = 4000 Hz`, `5 = 8000 Hz` (`0x002E` on Cyclone/8K family, `0x0030` on G7 Pro / G7 SE).
- **Battery:**
  - Wired-only models must return `false` from `gamesir_model_has_battery()` so the UI honestly displays `"Wired"` instead of fake battery percentages.
  - Wireless GameSir pads report battery via Report ID `0x12` (`parse_gamesir_state_report` / `gamesir_decode_battery_and_charging`) or Windows OS Bluetooth PnP battery (`match_os_battery_for_model`).

---

## 5. How to Reverse-Engineer a New Model's Register Map Safely

If your controller **does** have an official desktop app (like GameSir Connect or GameSir Nexus) and exposes `VID 0x3537` Usage Page `0xFFF0`, you do **not** need to decompile anything. You can map every register cleanly with live USB diffing:

1. **Install Wireshark + USBPcap** on Windows.
2. Start a USBPcap capture on the root hub holding your controller.
3. Filter Wireshark to your device's USB address and look for **64-byte Interrupt OUT (`0x0F`)** and **Interrupt IN (`0x10`)** packets.
4. **Find the Bank Size:** Switch profiles or open the official app and watch the `0x04` (`READ_PROFILE`) requests. The last `(addr + len)` read from Bank `1` tells you the exact bank size (`gamesir_model_profile_size`).
5. **Map One Feature at a Time (Clean Diff Method):**
   - Dump Bank 1 (`before.bin`).
   - Change **only one setting** in the official app and click Save:
     1. Set left vibration `100% -> 35%` -> diff gives motor offset.
     2. Set polling rate `500 Hz -> 1000 Hz` -> diff gives report rate offset.
     3. Remap `A -> B` -> diff gives `A` slot offset and confirms 7-byte vs 2-byte record format.
     4. Enable Turbo on `A` at `15 Hz` -> diff gives turbo enable/speed offset.
     5. Set Left Stick inner deadzone `5% -> 25%` -> diff shows whether deadzones are 8-bit (`0x19`) or 16-bit BE `x10` (`0x00 0xFA`).
     6. Move Left Stick curve midpoint -> diff shows curve block address and whether it uses 3 or 5 points.
     7. Add a 2-step macro on `L4` (`A` hold `100 ms`, delay `50 ms`, `B` hold `100 ms`) -> diff gives exact paddle macro block base address.
     8. Adjust LT/RT hair trigger and deadzone -> diff gives trigger block addresses.
     9. Adjust Gyro activation / output -> diff gives Aim + Tilt gyro offsets.
     10. Adjust RGB / Dock LED (Bank `0x20`) -> diff gives lighting offsets.
6. **Check Existing Open-Source Maps First:** Check MIT-licensed community projects referenced in `crates/voltgeist-protocol/src/gamesir.rs` (`iitzrohan/ucon`, `broroeror/gamesir-linux-tools`, `pedrosegato/gamesir-reverse-engineering`) to see if someone has already verified your model's PID and offsets.

---

## 6. How PC Mode Works Automatically for Tier 1 Controllers

When `native_supported: false` (or when the user turns on **PC Mode** for any controller), Voltgeist runs the live pipeline in `crates/voltgeist-pcmode/`:

- **Input Capture:** Reads raw physical input from XInput (`crates/voltgeist-transport/src/xinput.rs`) on Windows or `evdev` on Linux.
- **Full Software Processing (`PcModeEngine` in `crates/voltgeist-pcmode/src/pipeline.rs`):**
  - Applies **10-point monotonic curves**, inner/outer deadzones, radial/axial anti-deadzone, gate morphing, rotation, and smoothing on `LS`, `RS`, `LT`, and `RT`.
  - Applies **button remapping**, **turbo**, **Rapid Trigger**, **Snap Tap (SOCD)**, and **64-step macros** (`crates/voltgeist-pcmode/src/macros.rs`).
  - Optionally converts stick/gyro motion to mouse or keyboard events (`crates/voltgeist-pcmode/src/runtime.rs`).
- **Virtual Output:** Emits the transformed controller frame through **ViGEmBus** (Windows) or **`/dev/uinput`** (Linux), while optionally hiding the raw physical controller via HidHide so games never see double input.
- **Zero Per-Model Protocol Code Needed:** As long as your controller enumerates as standard XInput (or is mapped cleanly in `models.rs` + `usb_pnp.rs`), **every single Button, Macro, Curve, Deadzone, Rapid Trigger, Snap Tap, and Audio Haptics control in Studio works out of the box**.

> [!IMPORTANT]
> **Routing Pitfall to Avoid for Tier 1 GameSir Pads (like Nova Lite):**
> In `src-tauri/src/lib.rs` and `src/views/PS5ThemeShell.tsx` / `src/App.tsx`, several places check `model_id.is_gamesir()` / `isGameSirModel(modelId)` to decide whether to talk to GameSir's `0xFFF0` HID bank channel.
> If you add a GameSir model that does **not** have `0xFFF0` HID hardware banks (like Nova Lite), guard native HID bank writes with `slot.native_supported` (or a dedicated `has_gamesir_hid_config()` helper) so Studio Apply routes to **PC Mode** instead of returning a "GameSir 0xFFF0 HID interface not found" error!

---

## 7. Calibrating the 3D Physical-Button HUD Overlay

Voltgeist's overlay (`src/components/Controller3DMini.tsx`) does **not** draw generic dots or brighten the shell. It crops each controller's **actual printed buttons, D-pad, and thumbstick caps** directly from `front-full.webp` and physically depresses/tilts them in 3D.

To add your controller to the overlay:
1. Place clean transparent official renders in `public/controllers/<model_id>/`:
   - `front-full.webp` (straight-on front view, centered, `1024x768` `4:3` for GameSir or `1024x683` `3:2` for EasySMX/Xbox)
   - `rear-full.webp` (straight-on rear view)
   - `wallpaper.webp` (widescreen hero backdrop)
2. Add an entry in `GEOMETRY_BY_MODEL` inside `src/components/Controller3DMini.tsx` with normalized `[0.0 .. 1.0]` centers and radii:
   - `ls`, `rs`, `stickRadius`
   - `dpad`, `dpadRadius`
   - `a`, `b`, `x`, `y`, `faceRadius`
   - `view`, `menu`, `home`
   - `lbX`, `rbX`, `shoulderTopPct`, `accentHex`
3. Verify visually by plotting the circles onto `front-full.webp` and checking that every circle sits dead-center on its physical button/stick.

---

## 8. Required Tests & Pre-PR Verification

Before opening a pull request on `https://github.com/AmjadAAYD/Voltgeist`:

1. **Add Rust unit tests** in `crates/voltgeist-protocol/src/models.rs` (catalog serialization, motor count, paddles, finishes) and in `crates/voltgeist-protocol/src/gamesir.rs` (if Tier 2: PID lookup + register write/decode round-trip tests against your captured bank fixture).
2. **Run all local checks:**
   ```powershell
   # 1. All Rust workspace tests
   cargo test --workspace

   # 2. TypeScript typecheck + Vite frontend bundle
   npm ci
   npm run build

   # 3. Tauri desktop host compile check
   cargo check --manifest-path src-tauri/Cargo.toml
   ```
3. **In your PR description, clearly state:**
   - Exact model name + all tested VID/PIDs (Wired / 2.4 GHz / BLE).
   - Whether it uses **Tier 1 (PC Mode + native detection/battery/3D HUD)** or **Tier 2 (Native onboard HID bank writes)**.
   - Which features were verified on physical hardware vs unit-test fixtures.
