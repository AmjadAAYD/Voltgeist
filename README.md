<p align="center"><a href="https://voltgeist.app/"><img src="assets/readme/summit.webp" width="100%" align="top" alt="Voltgeist • GameSir G7 Pro 8K Champion Edition above the lake. Visit voltgeist.app"></a><a href="https://voltgeist.app/#download"><img src="assets/readme/get.webp" width="36.8055%" align="top" alt="Download for Windows or Linux"></a><a href="https://voltgeist.app/"><img src="assets/readme/website.webp" width="27.2222%" align="top" alt="Visit voltgeist.app"></a><a href="https://workshop.voltgeist.app/"><img src="assets/readme/workshop.webp" width="35.9722%" align="top" alt="Open the community Workshop"></a></p>

<p align="center"><strong><a href="https://voltgeist.app/">voltgeist.app</a>　·　<a href="https://voltgeist.app/#studio">Interactive tour</a>　·　<a href="https://voltgeist.app/#controllers">Find your pad</a>　·　<a href="https://faq.voltgeist.app/">FAQ</a>　·　<a href="https://github.com/AmjadAAYD/voltgeist/releases">Releases</a>　·　<a href="README.plain.md">Full manual</a></strong></p>
<p align="center"><a href="https://github.com/AmjadAAYD/voltgeist/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/AmjadAAYD/voltgeist?style=flat-square&amp;color=6240db&amp;label=release"></a> <a href="https://github.com/AmjadAAYD/voltgeist/releases"><img alt="Release file downloads" src="https://img.shields.io/github/downloads/AmjadAAYD/voltgeist/total?style=flat-square&amp;label=downloads&amp;color=6240db"></a> <a href="https://github.com/AmjadAAYD/voltgeist/actions/workflows/tests.yml"><img alt="Windows and Linux verification" src="https://github.com/AmjadAAYD/voltgeist/actions/workflows/tests.yml/badge.svg"></a> <a href="LICENSE"><img alt="GPL 3.0" src="https://img.shields.io/badge/license-GPL%203.0-6240db?style=flat-square"></a></p>

**Voltgeist** is a free, open-source controller studio for Windows and Linux. Give a racing game a gentler steering curve, put jump on a rear paddle, or turn a tiny controller screen into a looping animation. Save separate profiles for the games you play.

<p align="center"><a href="docs/screenshots/studio-rgb.webp"><img src="assets/readme/studio.webp" width="100%" align="top" alt="Inside Studio • GameSir Cyclone 2 four-zone lighting editor. Open the original screenshot"></a><a href="docs/screenshots/studio-curves.webp"><img src="assets/readme/stick.webp" width="50%" align="top" alt="Edit stick response"></a><a href="docs/screenshots/studio-buttons.webp"><img src="assets/readme/assign.webp" width="50%" align="top" alt="Assign buttons and paddles"></a><a href="docs/screenshots/studio-rumble.webp"><img src="assets/readme/rumble.webp" width="50%" align="top" alt="Tune audio haptics"></a><a href="docs/screenshots/studio-wave.webp"><img src="assets/readme/screen.webp" width="50%" align="top" alt="Animate the X20 Pro screen"></a><a href="https://voltgeist.app/#curves"><img src="assets/readme/response.svg" width="100%" align="top" alt="Try a curve that turns half stick travel into a quarter of the output"></a></p>

Select a Studio screenshot to open the full-size capture. You can also [tour the desktop app](https://voltgeist.app/#studio), [try a response curve](https://voltgeist.app/#curves) or [make a 160 × 80 GIF](https://voltgeist.app/#display) in your browser.

## Try it on [voltgeist.app](https://voltgeist.app/)

[![The live website showing a sunset moving from the display editor to the X20 Pro](docs/screenshots/web-display.webp)](https://voltgeist.app/#display)

Type a name, pick a scene and save the result as a GIF or PNG. The browser creates the file locally. To put it on the controller, open **Front Display Director** in the desktop app and import your file.

[Explore the interactive site](https://voltgeist.app/) · [View the homepage screenshot](docs/screenshots/web-site.webp) · [Open the display editor](https://voltgeist.app/#display)

## Get playing

[**Choose Windows or Linux on voltgeist.app ↗**](https://voltgeist.app/#download)　·　[Release notes and checksums](https://github.com/AmjadAAYD/voltgeist/releases/latest)　·　[Coming from X20CTL?](UPGRADING.md)

| Platform | What to download |
| --- | --- |
| Windows 10 or 11, x64 | Pick **Setup** for a regular install, **portable EXE** to run directly, or **MSI** for Windows Installer. |
| Linux, x86-64 | Pick **AppImage** for a standalone app, **DEB** for Debian or Ubuntu, or the **setup archive** for the launcher and install script. |

Builds through v0.028 still have **X20CTL** in their filenames. Check the SHA-256 hash against the matching release. Keep the same package type when upgrading and back up your profiles first.

1. Open **Studio** and connect a controller. If you’re exploring without hardware, choose **Add Controller → Assign Offline**.
2. Save a copy of your current setup. Change one setting, such as the inner deadzone, and test how small movements register.
3. Apply it to a supported memory bank or save a PC profile. For game-specific tuning, assign the profile to the game in your library.

<p align="center"><a href="https://voltgeist.app/#controllers"><img src="assets/readme/lineup.webp" width="100%" align="top" alt="EasySMX, GameSir and Xbox • explore the lineup and see front and rear views"></a></p>

## What works on my controller?

| Controller | Where to start |
| --- | --- |
| EasySMX X20 Pro and X20 | Remap rear controls, edit lighting and adjust vibration. The X20 Pro adds the color screen and six rear controls. |
| EasySMX X10 and D10 | X10 supports BLE remaps and motor tests. D10 offers USB motion telemetry and PC Mode. |
| EasySMX X15, X05 Pro and Dune 8K | Start with live inputs and software profiles for curves, keyboard shortcuts and macros. |
| GameSir G7 Pro 8K, G7 Pro and G7 SE | Explore onboard profiles, stick response and trigger settings. Available lighting, motors and controls vary by model. |
| GameSir Cyclone 2 and Tarantula Pro 8K | Try the Cyclone’s four lighting zones or assign extra inputs on the Tarantula. |
| Xbox Wireless, Elite Series 2 and other gamepads | Check inputs and battery where exposed by the OS. Use PC Mode for software mapping and response curves. |

**Connection matters.** A controller can send button presses over one connection and need a different connection for settings. Check [model and transport details](README.plain.md#supported-hardware) or [troubleshoot detection](IF-YOUR-CONTROLLER-ISNT-WORKING.md) before changing drivers.

## More inside Studio

- **Profiles and games** — [Inspect memory banks](docs/screenshots/studio-overview.webp), save per-game layouts and bring up the controller and battery overlay while playing.
- **PC Mode** — Map controls to keyboard chords or mouse movement through an optional virtual controller. Windows uses ViGEmBus and Linux uses uinput. See [installation and permissions](README.plain.md#installation).
- **Lighting and feel** — Edit RGB keyframes and tune how game audio drives vibration. Trigger motors and lighting zones depend on hardware.
- **Connection problems** — Use Smart Diagnosis and Disconnect Watchdog to investigate drift, USB power settings and intermittent disconnects.
- **Languages and performance** — Choose English, French, German, Spanish, Japanese or Arabic. Appearance settings include a lighter mode for integrated graphics.

<p align="center"><a href="https://workshop.voltgeist.app/"><img src="assets/readme/share.webp" width="100%" align="top" alt="Browse community setups, curves, lighting and screen artwork in the Voltgeist Workshop"></a></p>

You can tune locally without an account. To share, claim a handle in the desktop app, publish a setup and equip a badge in your profile. [Meet the community](https://voltgeist.app/#community) · [See the gallery in Studio](docs/screenshots/studio-community.webp) · [Join discussions](https://github.com/AmjadAAYD/voltgeist/discussions)

## Help and development

[Search the FAQ](https://faq.voltgeist.app/) · [Report a bug](https://github.com/AmjadAAYD/voltgeist/issues/new/choose) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

The desktop app uses **Rust, Tauri 2, React and TypeScript**. After installing the [build prerequisites](README.plain.md#building-from-source), run these commands from the repository root.

```sh
npm ci
npm run build
cargo test --workspace
npm run tauri dev
```

[Contributing](CONTRIBUTING.md) · [Build verification](https://github.com/AmjadAAYD/voltgeist/actions/workflows/tests.yml) · [GPL license](LICENSE) · [Archived .NET source](https://github.com/AmjadAAYD/voltgeist/tree/legacy/v0.027-dotnet)

<p align="center"><a href="https://voltgeist.app/#about"><img src="assets/readme/close.webp" width="100%" align="top" alt="Built after hours by Amjad AAYD. Read the project story"></a></p>

I’m [Amjad AAYD](https://github.com/AmjadAAYD), an independent data scientist. I started this as an EasySMX customer who wanted to change how my own controller felt. The first interface was rough. Seeing people in [r/EasySMX](https://www.reddit.com/r/EasySMX/) and [r/GameSir](https://www.reddit.com/r/GameSir/) compare notes gave me reasons to keep going.

Thanks to [Monratis](https://github.com/Monratis), [SalimKr](https://github.com/SalimKr), [SpookyyQ](https://github.com/SpookyyQ), Kiin and Team EasySMX, the protocol researchers and everyone who tested a build on real hardware. [Project credits](https://voltgeist.app/#credits) · [All contributors](https://github.com/AmjadAAYD/voltgeist/graphs/contributors) · [Third-party acknowledgments](THIRD_PARTY.md)

If it helps you, **star Voltgeist** so another controller owner can find it. You can also [buy me a coffee](https://ko-fi.com/x20ctl), [follow updates on X](https://x.com/AmjadCTL) or [shop EasySMX](https://www.easysmx.com/?ref=X20CTL). I may earn a commission on qualifying EasySMX purchases.

Voltgeist is an independent project with no official affiliation with EasySMX, GameSir or Microsoft.

<details>
<summary>V0.028 release highlights and build verification</summary>


- **Always-On-Top Transparent 3D Controller &amp; Battery HUD Overlay:** Dedicated transparent desktop and in-game widget (`overlay.html`) with a frosted console glass pill bar, inline scale controls (`65%`-`150%`), saved per-game screen placement, Bottom Dock **HUD Overlay** toggle, and a zoomed-in real-time 3D rendering of your exact chosen controller and color edition.
- **Full Color Editions, Rear Paddles &amp; Official Brand Selector:** Smooth crossfade brand picker with an official-style Xbox Sphere emblem and complete front/rear color editions across EasySMX, GameSir (`G7 Pro 8K`, `G7 Pro`, `G7 SE`, `Cyclone 2`, `Tarantula Pro 8K`), and Xbox Series X|S (`Carbon Black`, `Robot White`, `Pulse Red`, `Shock Blue`, `Electric Volt`, `Velocity Green`, `Astral Purple`, `Elite Series 2` with 4 rear paddles `P1`-`P4`).
- **Community Profile, Live Badge Equip &amp; `#easysmx` Channel:** Pure-Rust NIST P-256 (`secp256r1`) ECDSA registration with SHA-256 proof-of-work so every new member appears live in Cloudflare D1 Members, plus a **My Profile &amp; Badges** modal for viewing owned badges, equipping/unequipping badges live, and chatting in `#easysmx` and `#gamesir`.
- **Multi-Source Game Metadata, Game-File Discovery &amp; Native Launching:** Scans games directly by game files and manifests across **LaunchBox GamesDB** (`100,000+` local sync), **Steam**, **SteamGridDB**, **TheGamesDB**, **IGDB**, and **EmuMovies**, launching titles natively via Win32 `ShellExecuteW` (with UAC, Riot, Roblox, Epic, and Steam support) and Linux `xdg-open`.
- **Upgraded Controller Battery Telemetry:** Accurate multi-endpoint GameSir HID (`0x12` + G7 Pro `0x10`/`0xA2`/`0xE0`), non-RGB-safe EasySMX KeyLinker (`0x1D`) and X10 KRLY (`0x31`) polling, Bluetooth SIG GATT Battery Service (`0x180F`/`0x2A19`), and native OS Bluetooth battery (`DEVPKEY_Bluetooth_Battery` on Windows, `/sys/class/power_supply` on Linux).
- **Verify &amp; Build From Source:** `cargo test --workspace` and `npm ci && npm run build` (`tsc && vite build`). Full source instructions in [`README.plain.md`](README.plain.md) and [`CHANGELOG.md`](CHANGELOG.md).

</details>
