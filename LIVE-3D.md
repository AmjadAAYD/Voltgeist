# Voltgeist V0.029 Windows live 3D preview

Keep ControllerPacks beside Voltgeist.exe. Studio remembers your choice of 2D or 3D across tabs and launches. The dashboard and picker have separate preferences. Lighting uses 3D and Screen shows the 2D artwork alongside the controller. Scroll to zoom up to 6×, left-drag to rotate, right-drag to pan and double-click to reset. Mapping diagrams keep their anchors fixed. Charging previews use the connection and battery status. A wireless charging report on a dock-capable model is interpreted as docked. Voltgeist cannot read back the LCD pixels already on the device.

Profiles uses four slots. Choose a slot, rename it and open Profile management to link a game. The comparison is against factory app defaults. GameSir uses its separate game profiles.

Windows packages are unsigned. Close any running copy first and back up profiles and identity data as recommended in docs/TESTING-0.029.md. The preview uses the original app data locations. Check offline previews profile changes without sending them. Device actions can write persistent settings. Read the profile before editing and keep a backup. Nova vibration and Windows Bluetooth profile writes require matching hardware. Physical writes have not been verified in this build.

## Rebuild from source

Run npm ci and npm run build. To rebuild the embedded viewer after source edits run npx esbuild live-src/production.js --bundle --minify --outfile=public/live/studio.js before npm run build. Run node tools/external-live.mjs after Vite, then cargo build --release --locked -p voltgeist --bin voltgeist --features tauri/custom-protocol. Distribute target/release/voltgeist.exe with target/release/ControllerPacks. For a reduced set run node tools/select-live.mjs x20_pro/white before external-live, using an empty staging folder. The installer templates do not install these external assets. Installers fetch individual packs on demand and verify them against live-src/pack-hashes.json.

## Full detail
The 47 runtime packs retain the evaluated triangles, corner normals, UV seams and lettering geometry from the Inspection scenes. Float32 positions, normals, RGB and UVs replace compact attributes. Packed images keep their original bytes. Blender nodes and studio lights are approximated by the live shader. Inline previews follow display density up to 2x and a 1.8 megapixel budget. Keep this executable and its packs together. Older viewers cannot decode these packs.

The comparison uses recorded XInput data in GPU Chromium. A replay does not certify live hardware, physical lighting, dock or display behavior.

