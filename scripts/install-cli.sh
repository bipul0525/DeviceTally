#!/bin/sh
# DeviceTally in the terminal, on this computer only (no server, no app), on macOS or Linux:
#   curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-cli.sh | sh
# Downloads the tracker from the latest GitHub release, checks it against the release's checksums,
# and sets it up ("devicetally local"). On a computer already joined to a server it only updates the
# tracker and keeps the connection. Then type: devicetally
set -eu
REPO=bipul0525/devicetally
case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "On Windows, in PowerShell: irm https://raw.githubusercontent.com/$REPO/main/scripts/install-cli.ps1 | iex" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=amd64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "DeviceTally has no build for $(uname -m) yet." >&2; exit 1 ;;
esac
asset="devicetally_${os}_${arch}"
base="https://github.com/$REPO/releases/latest/download"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
echo "Downloading DeviceTally..."
curl -fsSL "$base/$asset" -o "$tmp/devicetally"
curl -fsSL "$base/checksums.txt" -o "$tmp/checksums.txt"
want=$(awk -v a="$asset" '$2 == a { print $1 }' "$tmp/checksums.txt")
if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$tmp/devicetally" | cut -d' ' -f1); else got=$(shasum -a 256 "$tmp/devicetally" | cut -d' ' -f1); fi
if [ -z "$want" ] || [ "$want" != "$got" ]; then echo "The download doesn't match the release's checksum; nothing was installed." >&2; exit 1; fi
chmod +x "$tmp/devicetally"
"$tmp/devicetally" local --keep-connection
