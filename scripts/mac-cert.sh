#!/bin/bash
# The Mac app's signature in the release builds (app.yml, mac-again.yml).
#
#   scripts/mac-cert.sh import        puts DeviceTally's certificate where codesign finds it
#   scripts/mac-cert.sh check <app>   says how an app is signed; fails if a certificate was
#                                     imported and the app, or the tracker inside it, is not
#                                     signed with it
#
# The certificate is DeviceTally's own, made for free (not an Apple Developer ID: Gatekeeper's
# first-open step stays, and the installers still take the download mark off). What it buys:
# macOS knows a signed app by its certificate instead of by each build's own hash, so the answers
# to its permission questions (the Desktop folder for "Go", …) are kept when the app updates.
# Before 2.5 every update was a new app to macOS and it asked again.
#
# The key is the repository secret MAC_CERT_P12 (the .p12, base64) with MAC_CERT_PASSWORD; the
# maintainer keeps a copy (~/.tauri/devicetally-codesign). Losing it means a new certificate, and
# one more round of permission questions for everyone. Without the secrets (a fork, a pull
# request) the app is ad-hoc signed, as before.
#
# The tracker knows the certificate too (SignedBy in agent/internal/update/update.go): on a Mac it
# updates itself with the signed tracker from inside the release's app. A new certificate goes in
# there as well. `check` says when the two differ, but it runs after the build has uploaded its
# files: what keeps such a build from becoming the release is scripts/mac-signed.mjs, in the
# release's last job.
set -euo pipefail
NAME="DeviceTally Self-Signed"

case "${1:-}" in
import)
  if [ -z "${MAC_CERT_P12:-}" ]; then
    echo "No certificate here: the app will be ad-hoc signed."
    exit 0
  fi
  tmp="${RUNNER_TEMP:-$(mktemp -d)}"
  keychain="$tmp/devicetally-sign.keychain-db"
  pass="$(uuidgen)"
  echo "$MAC_CERT_P12" | base64 --decode > "$tmp/cert.p12"
  security create-keychain -p "$pass" "$keychain"
  security set-keychain-settings "$keychain" # no lock after a while
  security unlock-keychain -p "$pass" "$keychain"
  security import "$tmp/cert.p12" -k "$keychain" -P "$MAC_CERT_PASSWORD" -T /usr/bin/codesign >/dev/null
  rm "$tmp/cert.p12"
  # codesign may use the key without a question on the screen.
  security set-key-partition-list -S apple-tool:,apple: -s -k "$pass" "$keychain" >/dev/null
  # Searched first, beside the keychains that are already there.
  # shellcheck disable=SC2046
  security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
  # It signs: a copy of a small program, before the long build.
  cp /bin/ls "$tmp/sign-test"
  codesign --force -s "$NAME" "$tmp/sign-test"
  signed="$(codesign -dvv "$tmp/sign-test" 2>&1)"
  [[ "$signed" == *"Authority=$NAME"* ]] || { echo "The certificate was imported but does not sign."; exit 1; }
  rm "$tmp/sign-test"
  echo "Signing with: $NAME"
  # Tauri signs with this identity (it stands in for bundle.macOS.signingIdentity, which is "-").
  [ -z "${GITHUB_ENV:-}" ] || echo "APPLE_SIGNING_IDENTITY=$NAME" >> "$GITHUB_ENV"
  ;;
check)
  app="${2:?usage: mac-cert.sh check <path to the .app>}"
  codesign --verify --deep --strict "$app"
  signed="$(codesign -dvv "$app" 2>&1)"
  grep -E "^(Identifier|Authority|Signature|TeamIdentifier)=" <<< "$signed" || true
  codesign -d -r- "$app" 2>&1 | tail -1
  if [ -n "${APPLE_SIGNING_IDENTITY:-}" ] && [[ "$signed" != *"Authority=$NAME"* ]]; then
    echo "The certificate was imported, but this app is not signed with it."
    exit 1
  fi
  # The tracker inside is the one trackers on Macs take when they update themselves, and they
  # accept it by this requirement (SignedBy in agent/internal/update). With another certificate
  # they would be left with the plain download, and macOS would ask about folders again.
  if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
    req="$(sed -n 's/^const SignedBy = `\(.*\)`$/\1/p' "$(dirname "$0")/../agent/internal/update/update.go")"
    [ -n "$req" ] || { echo "No SignedBy in agent/internal/update/update.go."; exit 1; }
    codesign --verify --strict -R="$req" "$app/Contents/MacOS/devicetally" || { echo "The tracker in the app does not meet what trackers check: $req"; exit 1; }
    echo "The tracker inside meets: $req"
  fi
  ;;
*)
  echo "usage: scripts/mac-cert.sh import | check <app>" >&2
  exit 2
  ;;
esac
