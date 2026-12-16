# Voltgeist V0.029 · Windows x64 test build

12 December 2026 · Package version 0.29.0 · Based on Voltgeist main at 07a6977

## Try it

Close any running copy of Voltgeist first. Back up existing profiles and your identity vault before upgrading. For a first look, run **Voltgeist-V0.029-x64.exe** directly. It uses the existing app data locations by default. You can use Assign Offline to explore without a controller. For installation, use either the per-user setup EXE or the MSI, matching the package type you previously installed. The PC Mode driver offered by Setup is optional. This build is unsigned and has not been published to GitHub. The checksums help verify file integrity.

## What changed

The build keeps the Horizon and classic layouts. It reworks parts of the existing Rust, Tauri and React implementation. The upgrade identifier, backup formats, legacy migration keys, service identifiers and existing support links remain compatible.

- **First run** - Choose a language and a controller, then pause, skip or complete the guided tour. Replay it from Settings under Appearance. Seven new language packs bring the selector to 13 languages. Some advanced settings and messages still use English.
- **Controller picker** - Brand and model changes fade between artwork. Reduced motion is supported. Pair controls fit the minimum window size. The selected finish is saved after the slot is assigned.
- **HUD** - Ctrl + Alt + O toggles the floating HUD. Settings lets you turn off the shortcut, enable startup in the tray, change the overlay layout and show the configured rate and nominal interval. The floating pad remains front-only. Rear inspection stays on the controller page. Battery notifications cover 20%, 10% and a transition to full charge on supported devices. There is no vibration alert.
- **Studio → Curves** - Rest both sticks for five seconds to measure peak drift. Review suggested left and right deadzones before applying. Move the sticks during the timing test to measure observed input changes. Neither timing readout measures end-to-end latency.
- **Games** - Right-click a game and use Play with a Profile to link a bank. Runtime profile switching is designed to restore the prior configuration on exit. GameSir uses its own saved game profiles.
- **Community** - Browse as a guest, open your own profile, manage badges or start a draft from Studio → Setups → Share my setup. A title is suggested, and publishing remains a separate action. The client waits for server confirmation on claims and reports rejected requests. GameSir chat works, but GameSir setup uploads remain outside the live server's model list. Keep those setups locally.
- **Administration** - Open Settings → Support → Workshop administration to sign in through [Cloudflare Access](https://workshop.voltgeist.app/admin). The updated app uses the current Workshop news API. The production Worker now routes #gamesir and #easysmx independently. Existing posts remain in their original channels. The source archive contains the deployment record in docs/WORKSHOP-0.029.md.
- **Updates** - The updater rejects downloads with missing checksums.

## Verification

| Check | Result |
| --- | --- |
| TypeScript and Vite production build | Passed. Vite reported a large bundle warning. |
| Rust workspace | 154 tests passed, zero failed. |
| Windows packages | Both builders completed. EXE metadata and MSI product, version and upgrade code checked. |
| Windows process | Isolated tray launch with overlay enabled showed the HUD window and kept the main window hidden. |
| Chromium onboarding | Keyboard language selection, controller assignment, tour, completion and reload passed. |
| Chromium Studio | All 13 model entries loaded. Pair controls were accessible for all three brands at 960 × 580 and 1366 × 768. Frost White assignment, sharing draft, HUD controls, language changes and admin entry passed. |
| Simulated input | Disconnect warning passed. Simulated 2% and 4% movement produced 3% and 5% suggestions. An independent HUD test rendered the white X20 Pro, battery and nominal rate, changed layouts and switched models. |
| Workshop | Read-only live requests confirmed separate channel IDs, news HTTP 200 and the anonymous admin redirect to Access. Simulated handler tests checked all six public channels and posting restrictions. |

The video shows the built UI in Chromium with offline data. Physical controllers, live input over a game, battery notifications, sign-in startup, OS shortcut delivery, game-specific hardware writes, signed-in owner actions, live posts, upgrade installation and Linux packages remain unverified. No production posts or moderation actions were made. No driver was installed.

## Reproduce from the source archive

Use the build prerequisites in README.plain.md and run these commands from the extracted Voltgeist folder. The optional Chromium tests save screenshots in the operating system's temporary folder. The Studio test needs the public Workshop feed and blocks write requests.

```sh
npm ci
npm run build
cargo test --workspace --locked
npm run tauri -- build --bundles nsis,msi
npm install --no-save --package-lock=false playwright sharp
npx playwright install chromium
node tools/qa/welcome.cjs
node tools/qa/studio.cjs
node tools/qa/hud.cjs
```
