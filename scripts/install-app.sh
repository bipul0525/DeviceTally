#!/bin/sh
# Installs the DeviceTally app from GitHub Releases:
#   curl -fsSL https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.sh | sh
# Downloading with curl (not a browser) means macOS does not mark the app "damaged" (it isn't signed
# with a paid Apple certificate). Linux: x86_64 or ARM64 (AppImage). Windows, in PowerShell:
#   irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.ps1 | iex
set -eu
REPO=bipul0525/devicetally
tag=$(curl -fsSI "https://github.com/$REPO/releases/latest" | tr -d '\r' | sed -n 's#^[Ll]ocation: .*/tag/##p')
[ -n "$tag" ] || { echo "Could not find the latest DeviceTally release." >&2; exit 1; }
base="https://github.com/$REPO/releases/download/$tag"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
echo "Downloading DeviceTally $tag..."
# The download must be the file the release names: its sha256 is compared with the release's list
# (app-checksums.txt, in every release since 2.4.1; signed, see the README). Nothing is installed
# when it differs.
# Only a release from before 2.4.1 may go unchecked. A newer one without its list is still being
# published (the list is written last), and a list that can't be fetched is a reason to stop.
since_241() { # <version>: true from 2.4.1 on
  IFS=. read -r a b c <<EOF_V
${1%%[!0-9.]*}
EOF_V
  [ "${a:-0}" -gt 2 ] || { [ "${a:-0}" -eq 2 ] && { [ "${b:-0}" -gt 4 ] || { [ "${b:-0}" -eq 4 ] && [ "${c:-0}" -ge 1 ]; }; }; }
}
verify() { # <file> <its name in the release>
  code=$(curl -sSL -o "$tmp/sums" -w '%{http_code}' "$base/app-checksums.txt" 2>/dev/null) || code=000
  if [ "$code" = 404 ] && ! since_241 "${tag#v}"; then
    echo "(DeviceTally ${tag#v} has no checksum list: the download was not checked.)"; return 0
  elif [ "$code" = 404 ]; then
    echo "DeviceTally $tag is still being published (its checksum list isn't there yet). Try again in a few minutes; nothing was installed." >&2; exit 1
  elif [ "$code" != 200 ]; then
    echo "Could not get this release's checksum list (HTTP $code); nothing was installed." >&2; exit 1
  fi
  sums=$(cat "$tmp/sums")
  want=$(printf '%s\n' "$sums" | awk -v f="$2" '$2 == f { print $1 }')
  [ -n "$want" ] || { echo "$2 is not in this release's checksum list; nothing was installed." >&2; exit 1; }
  if command -v shasum >/dev/null 2>&1; then got=$(shasum -a 256 "$1" | cut -d' ' -f1); else got=$(sha256sum "$1" | cut -d' ' -f1); fi
  [ "$got" = "$want" ] || { echo "The download does not match the release's checksum; nothing was installed." >&2; exit 1; }
  echo "Checked: the download matches the release's checksum."
}
case "$(uname -s)" in
  Darwin)
    case "$(uname -m)" in arm64) asset=DeviceTally_aarch64.app.tar.gz ;; *) asset=DeviceTally_x64.app.tar.gz ;; esac
    curl -fsSL "$base/$asset" -o "$tmp/app.tgz"
    verify "$tmp/app.tgz" "$asset"
    tar -xzf "$tmp/app.tgz" -C "$tmp"
    pkill -f "DeviceTally.app/Contents/MacOS" 2>/dev/null || true
    dest=/Applications; [ -w "$dest" ] || dest="$HOME/Applications"; mkdir -p "$dest"
    rm -rf "$dest/DeviceTally.app"; mv "$tmp/DeviceTally.app" "$dest/"
    # `open` hands this shell's variables to the app (a coding agent's, a proxy, keys), which would
    # run with them and give them to its trackers and to each next version until the next login.
    # So it gets what a login gives it.
    me=$(id -un)
    env -i HOME="$HOME" USER="$me" LOGNAME="$me" SHELL="${SHELL:-/bin/zsh}" TMPDIR="${TMPDIR:-$(getconf DARWIN_USER_TEMP_DIR)}" \
      ${SSH_AUTH_SOCK:+"SSH_AUTH_SOCK=$SSH_AUTH_SOCK"} ${__CF_USER_TEXT_ENCODING:+"__CF_USER_TEXT_ENCODING=$__CF_USER_TEXT_ENCODING"} \
      PATH=/usr/bin:/bin:/usr/sbin:/sbin /usr/bin/open "$dest/DeviceTally.app"
    echo "✓ DeviceTally is installed in $dest and open." ;;
  Linux)
    case "$(uname -m)" in
      x86_64 | amd64) appimage=amd64 ;;
      aarch64 | arm64) appimage=aarch64 ;;
      *) echo "The Linux app is available for x86_64 and ARM64. For the terminal only: install-cli.sh" >&2; exit 1 ;;
    esac
    mkdir -p "$HOME/.local/bin"
    asset="DeviceTally_${tag#v}_${appimage}.AppImage"
    curl -fsSL "$base/$asset" -o "$tmp/app.AppImage"
    verify "$tmp/app.AppImage" "$asset"
    mv "$tmp/app.AppImage" "$HOME/.local/bin/DeviceTally.AppImage"
    chmod +x "$HOME/.local/bin/DeviceTally.AppImage"
    (nohup "$HOME/.local/bin/DeviceTally.AppImage" >/dev/null 2>&1 &)
    echo "✓ DeviceTally is installed in ~/.local/bin and open." ;;
  *) echo "On Windows, in PowerShell: irm https://raw.githubusercontent.com/$REPO/main/scripts/install-app.ps1 | iex" >&2; exit 1 ;;
esac
