#!/usr/bin/env bash
# Isolated local release fixture. Only the transport is simulated.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/src" "$tmp/Voltgeist"
cd "$tmp"
cp "$root/Cargo.lock" .
cat >Cargo.toml <<EOF
[package]
name="check_update"
version="0.1.0"
edition="2021"
[dependencies]
voltgeist-protocol={path="$root/crates/voltgeist-protocol"}
EOF
cat >src/main.rs <<'EOF'
use voltgeist_protocol::updater::*;
use std::{path::Path,fs,process::Command};
fn main(){
    let target=Path::new("app");
    fs::write(target,"old").unwrap();
    let offer=check_github_updates(CURRENT_APP_VERSION).available.unwrap();
    assert_eq!(offer.version,"0.099");
    let rejected=download_and_install_update(&offer,target);
    assert!(!rejected.ok && rejected.message.contains("checksum"),"{rejected:?}");
    assert_eq!(fs::read_to_string(target).unwrap(),"old");
    assert!(installed_path().is_none());
    fs::rename("good","sums").unwrap();
    let good=download_and_install_update(&offer,target);
    assert!(good.ok && good.sha256_verified && good.restart_ready,"{good:?}");
    assert_eq!(installed_path(),Some(target));
    assert!(Command::new("./app").status().unwrap().success());
    assert_eq!(fs::read_to_string("app.exe.old").unwrap(),"old");
    println!("PASS invalid hash leaves target intact, verified tar swap, backup and launch");
}
EOF
cargo build --offline
cp /bin/true Voltgeist/voltgeist
name=voltgeist-0.99.0-linux-x86_64.tar.gz
tar czf "$name" Voltgeist
sha256sum "$name" >good
printf '%064d  %s\n' 0 "$name" >sums
base=https://github.com/AmjadAAYD/voltgeist/releases/download/v0.099
cat >release.json <<EOF
[{"tag_name":"v0.099","assets":[
{"name":"$name","size":$(stat -c %s "$name"),"browser_download_url":"$base/$name"},
{"name":"SHA256SUMS-V0.099.txt","browser_download_url":"$base/SHA256SUMS-V0.099.txt"}]}]
EOF
cat >curl <<'EOF'
#!/bin/bash
case "${!#}" in
  https://api.github.com/*) cat release.json ;;
  */SHA256SUMS-V0.099.txt) cat sums ;;
  */voltgeist-0.99.0-linux-x86_64.tar.gz) cp voltgeist-0.99.0-linux-x86_64.tar.gz "${@: -2:1}" ;;
  *) exit 1 ;;
esac
EOF
chmod +x curl
PATH="$tmp:$PATH" "${CARGO_TARGET_DIR:-$tmp/target}/debug/check_update"
