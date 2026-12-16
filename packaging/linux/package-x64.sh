#!/usr/bin/env bash
# Package an existing Linux x86-64 release. No privileged steps or driver changes.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)
bin="${CARGO_TARGET_DIR:-target}/release/voltgeist"
[[ -x "$bin" ]] && file "$bin" | grep -q 'ELF 64-bit.*x86-64' || { echo 'Build the Linux x64 binary first.' >&2; exit 1; }
mkdir -p target/packages
base=$(mktemp -d)
trap 'rm -rf -- "$base"' EXIT
dir="$base/deb"
mkdir -p "$dir/DEBIAN"
install -Dm755 packaging/linux/voltgeist-gamescope "$dir/usr/bin/voltgeist-gamescope"
install -Dm755 "$bin" "$dir/usr/bin/voltgeist"
install -Dm644 src-tauri/icons/32x32.png "$dir/usr/share/icons/hicolor/32x32/apps/voltgeist.png"
install -Dm644 src-tauri/icons/128x128.png "$dir/usr/share/icons/hicolor/128x128/apps/voltgeist.png"
install -Dm644 src-tauri/icons/128x128@2x.png "$dir/usr/share/icons/hicolor/256x256/apps/voltgeist.png"
install -Dm644 src-tauri/icons/icon.png "$dir/usr/share/icons/hicolor/512x512/apps/voltgeist.png"
mkdir -p "$dir/usr/share/applications" "$dir/usr/share/doc/voltgeist"
cp LICENSE THIRD_PARTY.md NOTICE docs/LINUX.md "$dir/usr/share/doc/voltgeist/"
cp packaging/linux/70-voltgeist-controllers.rules "$dir/usr/share/doc/voltgeist/"
cat >"$dir/usr/share/applications/voltgeist.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Voltgeist
GenericName=Controller Studio
Comment=Controller Studio, game library, PC Mode and input diagnostics
Exec=voltgeist
Icon=voltgeist
Terminal=false
Categories=Game;Utility;Settings;
Keywords=controller;gamepad;gamesir;easysmx;8bitdo;uinput;voltgeist;
StartupWMClass=voltgeist
DESKTOP
cat >"$dir/DEBIAN/control" <<CONTROL
Package: voltgeist
Version: $version
Section: games
Priority: optional
Architecture: amd64
Maintainer: Voltgeist Contributors
Depends: libc6 (>= 2.39), libgcc-s1, libgtk-3-0t64 | libgtk-3-0, libwebkit2gtk-4.1-0, libayatana-appindicator3-1, libxdo3, curl, ca-certificates, xdg-utils
Recommends: xdotool, pulseaudio-utils, pkexec, kmod, udev
Description: Voltgeist controller Studio and local profiles
 Configure controller input, inspect diagnostics and use Linux PC Mode.
 Virtual controller access is optional and configured separately.
CONTROL
cat >"$dir/DEBIAN/postinst" <<'POSTINST'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
POSTINST
cat >"$dir/DEBIAN/postrm" <<'POSTRM'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
POSTRM
chmod 755 "$dir/DEBIAN/postinst" "$dir/DEBIAN/postrm"
dpkg-deb --root-owner-group -Zxz -z4 --build "$dir" "target/packages/voltgeist_${version}_amd64.deb"
mkdir -p "$base/Voltgeist/icons"
install -m755 "$bin" "$base/Voltgeist/voltgeist"
install -m755 packaging/linux/voltgeist-gamescope packaging/linux/install-linux.sh "$base/Voltgeist/"
install -m644 src-tauri/icons/128x128.png "$base/Voltgeist/voltgeist.png"
install -m644 src-tauri/icons/32x32.png "$base/Voltgeist/icons/32x32.png"
install -m644 src-tauri/icons/128x128.png "$base/Voltgeist/icons/128x128.png"
install -m644 src-tauri/icons/128x128@2x.png "$base/Voltgeist/icons/256x256.png"
install -m644 src-tauri/icons/icon.png "$base/Voltgeist/icons/512x512.png"
cp "$dir"/usr/share/doc/voltgeist/* "$base/Voltgeist/"
tar -C "$base" -czf "target/packages/voltgeist-${version}-linux-x86_64.tar.gz" Voltgeist
