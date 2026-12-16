#!/usr/bin/env bash
set -euo pipefail

# Voltgeist Linux Installer
# Supports archive binary, AppImage, or local build + optional PC Mode (uinput + udev rules).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_NAME="Voltgeist"
BIN_NAME="voltgeist"
INSTALL_DIR="${HOME}/.local/bin"
DESKTOP_DIR="${HOME}/.local/share/applications"
ICON_BASE="${HOME}/.local/share/icons/hicolor"
INSTALL_PC_MODE=""
REMOVE_PC_MODE="no"
UNINSTALL="no"
SOURCE_BIN=""

usage() {
  cat <<EOF
Voltgeist Linux Setup

Usage:
  ./install-linux.sh [options]

Options:
  --binary <path>     Path to voltgeist binary or AppImage to install
  --with-pc-mode      Install Linux PC Mode (uinput kernel module + udev controller rules)
  --no-pc-mode        Skip PC Mode udev/uinput installation
  --uninstall         Remove user-local Voltgeist binary, launcher, and icons
  --remove-pc-mode    Remove /etc/udev/rules.d/70-voltgeist-controllers.rules and uinput config
  -h, --help          Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --binary)
      SOURCE_BIN="${2:-}"
      shift 2
      ;;
    --with-pc-mode)
      INSTALL_PC_MODE="yes"
      shift
      ;;
    --no-pc-mode)
      INSTALL_PC_MODE="no"
      shift
      ;;
    --uninstall)
      UNINSTALL="yes"
      shift
      ;;
    --remove-pc-mode)
      REMOVE_PC_MODE="yes"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 1
      ;;
  esac
done

refresh_desktop_caches() {
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database -q "${DESKTOP_DIR}" 2>/dev/null || true
  fi
  if command -v gtk-update-icon-cache >/dev/null 2>&1; then
    gtk-update-icon-cache -q -t -f "${ICON_BASE}" 2>/dev/null || true
  fi
}

if [[ "${UNINSTALL}" == "yes" || "${REMOVE_PC_MODE}" == "yes" ]]; then
  echo "=================================================="
  echo "  Voltgeist Linux Removal"
  echo "=================================================="
  if [[ "${UNINSTALL}" == "yes" ]]; then
    rm -f "${INSTALL_DIR}/voltgeist-gamescope" "${INSTALL_DIR}/${BIN_NAME}" "${DESKTOP_DIR}/voltgeist.desktop"
    for sz in 32x32 128x128 256x256 512x512; do
      rm -f "${ICON_BASE}/${sz}/apps/voltgeist.png"
    done
    refresh_desktop_caches
    echo "[OK] Removed user-local Voltgeist launcher, icons, and binary."
  fi
  if [[ "${REMOVE_PC_MODE}" == "yes" ]]; then
    sudo rm -f /etc/udev/rules.d/70-voltgeist-controllers.rules /etc/modules-load.d/voltgeist-uinput.conf
    sudo udevadm control --reload-rules
    sudo udevadm trigger --subsystem-match=misc --sysname-match=uinput
    sudo udevadm settle
    echo "[OK] Removed Voltgeist Linux udev rules and uinput boot module entry."
  fi
  exit 0
fi

echo "=================================================="
echo "  Voltgeist Linux Setup"
echo "=================================================="

# 1. Locate binary or AppImage if not passed explicitly
if [[ -z "${SOURCE_BIN}" ]]; then
  for cand in \
    "${SCRIPT_DIR}/voltgeist" \
    "${SCRIPT_DIR}/../../target/release/voltgeist" \
    "${SCRIPT_DIR}"/*.AppImage; do
    if [[ -f "${cand}" ]]; then
      SOURCE_BIN="${cand}"
      break
    fi
  done
fi

mkdir -p "${INSTALL_DIR}" "${DESKTOP_DIR}"

if [[ -n "${SOURCE_BIN}" && -f "${SOURCE_BIN}" ]]; then
  install -m 755 "${SOURCE_BIN}" "${INSTALL_DIR}/${BIN_NAME}"
  if [[ -f "${SCRIPT_DIR}/voltgeist-gamescope" ]]; then
    install -m 755 "${SCRIPT_DIR}/voltgeist-gamescope" "${INSTALL_DIR}/voltgeist-gamescope"
  fi
  echo "[OK] Installed ${BIN_NAME} to ${INSTALL_DIR}/${BIN_NAME}"
else
  echo "[INFO] No prebuilt Linux binary passed via --binary; pass --binary to install the launcher." >&2
  exit 1
fi

# 2. Install multi-size application icons and .desktop launcher
install_icon_size() {
  local sz="$1"
  local src="$2"
  if [[ -f "${src}" ]]; then
    mkdir -p "${ICON_BASE}/${sz}/apps"
    install -m 644 "${src}" "${ICON_BASE}/${sz}/apps/voltgeist.png"
  fi
}

install_icon_size 32x32 "${SCRIPT_DIR}/icons/32x32.png"
install_icon_size 128x128 "${SCRIPT_DIR}/icons/128x128.png"
install_icon_size 256x256 "${SCRIPT_DIR}/icons/256x256.png"
install_icon_size 512x512 "${SCRIPT_DIR}/icons/512x512.png"

if [[ ! -f "${ICON_BASE}/128x128/apps/voltgeist.png" ]]; then
  ICON_SRC="${SCRIPT_DIR}/../../src-tauri/icons/128x128.png"
  if [[ -f "${SCRIPT_DIR}/voltgeist.png" ]]; then ICON_SRC="${SCRIPT_DIR}/voltgeist.png"; fi
  install_icon_size 128x128 "${ICON_SRC}"
fi

cat > "${DESKTOP_DIR}/voltgeist.desktop" <<EOF
[Desktop Entry]
Name=Voltgeist
GenericName=Controller Studio
Comment=Controller Studio for EasySMX, GameSir, 8BitDo, and Standard Gamepads
Exec=${INSTALL_DIR}/${BIN_NAME}
Icon=voltgeist
Terminal=false
Type=Application
Categories=Game;Utility;Settings;
Keywords=controller;gamepad;gamesir;easysmx;8bitdo;uinput;voltgeist;
StartupWMClass=voltgeist
EOF
refresh_desktop_caches
echo "[OK] Created desktop launcher at ${DESKTOP_DIR}/voltgeist.desktop"

# 3. Optional PC Mode & Hardware Permissions (uinput + udev rules)
if [[ -z "${INSTALL_PC_MODE}" ]]; then
  echo ""
  echo "PC Mode on Linux uses the built-in kernel uinput driver plus udev rules for:"
  echo "  - Native GameSir (VID 0x3537) 0xFFF0 HID banks, RGB, and fast battery reader"
  echo "  - Native EasySMX USB / 2.4 GHz & X20 Pro screen flash serial access"
  echo "  - Virtual PC Mode (custom curves, remaps and virtual gamepad output)"
  read -r -p "Install PC Mode (uinput + udev controller rules) now? [y/N] " REPLY
  if [[ "${REPLY}" =~ ^[Yy]$ ]]; then
    INSTALL_PC_MODE="yes"
  else
    INSTALL_PC_MODE="no"
  fi
fi

if [[ "${INSTALL_PC_MODE}" == "yes" ]]; then
  RULES_SRC="${SCRIPT_DIR}/70-voltgeist-controllers.rules"
  if [[ ! -f "${RULES_SRC}" ]]; then
    echo "[ERROR] Missing ${RULES_SRC}" >&2
    exit 1
  fi
  echo "[INFO] Installing udev rules and enabling kernel uinput (requires sudo)..."
  sudo install -m 644 "${RULES_SRC}" /etc/udev/rules.d/70-voltgeist-controllers.rules
  printf 'uinput\n' | sudo tee /etc/modules-load.d/voltgeist-uinput.conf >/dev/null
  [[ -c /dev/uinput ]] || sudo modprobe uinput
  sudo udevadm control --reload-rules
  sudo udevadm trigger --subsystem-match=misc --sysname-match=uinput
  sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=input --subsystem-match=usb
  sudo udevadm settle
  echo "[OK] Linux PC Mode (uinput + udev rules) installed."
  echo "     Reconnect the controller if permissions do not refresh immediately."
else
  echo "[INFO] Skipped PC Mode udev/uinput setup. You can enable it later in Studio -> PC Mode."
fi

echo ""
echo "Setup complete. Launch Voltgeist from your application menu or run: ${INSTALL_DIR}/${BIN_NAME}"
