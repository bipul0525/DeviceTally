#!/bin/zsh
# Does DeviceTally come back from an update when macOS started it at login?
# A developer's check, run on a build before it is released: nobody needs it to use DeviceTally.
#
#   app/scripts/update-check.sh <DeviceTally.app>     an app older than the newest release
#
# Opened at login, the app is a launchd job, and when a job exits launchd ends what it leaves
# behind. Up to 2.6 that was the new version, at every update, and nothing noticed: an app opened
# by hand is no such job and comes back. This runs a copy of the given app the way a login does,
# in a home folder of its own (your settings and data are not touched), asks it to update to the
# newest release and says whether a DeviceTally is running afterwards. About a minute.
#
# Quit your own DeviceTally first: only one can run. It is not changed, and not opened again
# afterwards: open it yourself.
# To check your working folder, build it under an older version number (in app/):
#   npm run prepare-bundle
#   npx tauri build --bundles app --config '{"version":"0.0.1","bundle":{"createUpdaterArtifacts":false}}'
#   scripts/update-check.sh src-tauri/target/release/bundle/macos/DeviceTally.app
# A released one to compare with: DeviceTally_aarch64.app.tar.gz of an older release (2.4.1 fails).
set -eu
src=${1:?usage: update-check.sh <DeviceTally.app>}
[[ -d $src/Contents/MacOS ]] || { print "Not an app: $src"; exit 1 }
[[ -e $src/Contents/Resources/local-build.txt ]] && { print "That is a ./try build, and those never update themselves. Build one as the top of this file says."; exit 1 }
pgrep -U $UID -x devicetally-app >/dev/null && { print "Quit DeviceTally first (only one can run)."; exit 1 }

# Its real path (:A): the updater refuses to run below a link, and /var and /tmp are links on macOS.
W=$(mktemp -d ${${TMPDIR:-/tmp}:A}/dt-update-check.XXXXXX)
app=$W/DeviceTally.app
cp -R $src $app
mkdir -p $W/home/.devicetally
# "" for the moment the update swaps the app
version() { /usr/bin/defaults read $app/Contents/Info CFBundleShortVersionString 2>/dev/null || true }
# The process ids of this copy that run (not of another DeviceTally that was started meanwhile).
copies() {
  for p in $(pgrep -U $UID -x devicetally-app || true); do
    [[ $(ps -o command= -p $p 2>/dev/null || true) == $app/* ]] && print $p
  done
  return 0
}
from=$(version)

# A stand-in server that asks this computer to update now: joined to a server the app opens no
# window, and an update that was asked for does not wait for a quiet moment.
node -e '
const asked = Date.now()
require("http").createServer((q, r) => {
  r.setHeader("content-type", "application/json")
  r.end(JSON.stringify(q.url.startsWith("/api/v1/config")
    ? { device_id: "d1", accounts: [], settings: [{ scope: "device", scope_id: "d1", json: { update_now: asked } }] }
    : { ok: true }))
}).listen(0, "127.0.0.1", function () { console.log(this.address().port) })' > $W/port &
server=$!
finish() {
  launchctl bootout gui/$UID/dev.devicetally.update-check 2>/dev/null || true
  kill $server 2>/dev/null || true
  for p in $(copies); do kill $p 2>/dev/null || true; done
  print "If you quit your own DeviceTally for this, open it again (./try back does that)."
  return 0
}
trap finish EXIT
trap 'exit 130' INT TERM # zsh runs the line above on Ctrl-C only when the signal ends in an exit
for i in {1..50}; do [[ -s $W/port ]] && break; sleep 0.1; done
[[ -s $W/port ]] || { print "The stand-in server did not start (it needs node)."; exit 1 }
print -r -- "{\"server\":\"http://127.0.0.1:$(<$W/port)\",\"device_id\":\"d1\",\"device_key\":\"update-check\"}" > $W/home/.devicetally/state.json

# DEVICETALLY_NO_SCHEDULE: the copy's tracker must not put its 5-minute job in place of yours.
cat > $W/job.plist <<E
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.devicetally.update-check</string>
  <key>ProgramArguments</key><array><string>$app/Contents/MacOS/devicetally-app</string></array>
  <key>RunAtLoad</key><true/>
  <key>EnvironmentVariables</key><dict>
    <key>HOME</key><string>$W/home</string>
    <key>DEVICETALLY_HOME</key><string>$W/home/.devicetally</string>
    <key>DEVICETALLY_NO_SCHEDULE</key><string>1</string>
  </dict>
</dict></plist>
E

print "DeviceTally $from, started as a login item. It looks for an update after 20 seconds…"
launchctl bootstrap gui/$UID $W/job.plist
first="" to=$from
for i in {1..400}; do # a look that fails is repeated after 5 minutes
  sleep 1
  [[ -z $first ]] && first=$(copies | head -1)
  now=$(version)
  [[ -n $now && $now != $from ]] && { to=$now; break }
done
[[ $to == $from ]] && { print "No update in 7 minutes: is $from older than the newest release? (Its folder: $W)"; exit 1 }
sleep 10 # the old version has left; the new one is up, or it never will be
new="" old=""
for p in $(copies); do [[ $p == $first ]] && old=$p || new=$p; done
if [[ -n $new ]]; then
  print -P "%F{green}✓%f Updated $from → $to and DeviceTally is running (pid $new)."
elif [[ -n $old ]]; then
  print -P "%F{red}✗%f Updated $from → $to, and the old version is still running (pid $old): it did not restart."
  exit 1
else
  print -P "%F{red}✗%f Updated $from → $to, and no DeviceTally is running: the update closed it."
  exit 1
fi
