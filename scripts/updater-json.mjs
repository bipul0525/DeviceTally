// Finishes a release after all app builds have uploaded: gives the installers clear names, writes
// the in-app updater's latest.json, then removes the .sig files (latest.json carries their contents).
// One writer, so parallel builds can't overwrite each other's entries (seen in v0.8.2).
// Usage (CI): node scripts/updater-json.mjs <tag>   (needs GH_TOKEN; uses the gh CLI)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { cask } from './cask.mjs'

const tag = process.argv[2]
const repo = process.env.GITHUB_REPOSITORY || 'bipul0525/devicetally'
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' })
const version = tag.replace(/^v/, '')
const list = () => JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`)).assets
// Names people can pick from without knowing CPU codenames. The Linux files and the Mac
// .app.tar.gz keep their names: installers and servers already deployed download them by name.
const clear = {
  [`DeviceTally_${version}_aarch64.dmg`]: `DeviceTally_${version}_mac-apple-silicon.dmg`,
  [`DeviceTally_${version}_x64.dmg`]: `DeviceTally_${version}_mac-intel.dmg`,
  [`DeviceTally_${version}_x64-setup.exe`]: `DeviceTally_${version}_windows-setup.exe`,
  [`DeviceTally_${version}_x64-setup.exe.sig`]: `DeviceTally_${version}_windows-setup.exe.sig`,
  [`DeviceTally_${version}_arm64-setup.exe`]: `DeviceTally_${version}_windows-arm64-setup.exe`,
  [`DeviceTally_${version}_arm64-setup.exe.sig`]: `DeviceTally_${version}_windows-arm64-setup.exe.sig`,
}
for (const a of list()) if (clear[a.name]) gh('api', '-X', 'PATCH', `repos/${repo}/releases/assets/${a.id}`, '-f', `name=${clear[a.name]}`)
const assets = list().map((a) => a.name)
const want = {
  'darwin-aarch64': (n) => n === 'DeviceTally_aarch64.app.tar.gz',
  'darwin-x86_64': (n) => n === 'DeviceTally_x64.app.tar.gz',
  'windows-x86_64': (n) => n.endsWith('_windows-setup.exe'),
  // Linux: the updater asks for the file matching how DeviceTally was installed (a .deb install
  // can't take an AppImage: "invalid updater binary format"); the plain key is for older apps.
  'linux-x86_64': (n) => n.endsWith('_amd64.AppImage'),
  'linux-x86_64-appimage': (n) => n.endsWith('_amd64.AppImage'),
  'linux-x86_64-deb': (n) => n.endsWith('_amd64.deb'),
}
// Added in 1.10: ARM builds and .rpm. Optional, so a first build that fails on one of them can't
// stop updates for everyone else (it's reported, and the release goes on without it).
const optional = {
  'windows-aarch64': (n) => n.endsWith('_windows-arm64-setup.exe'),
  'linux-aarch64': (n) => n.endsWith('_aarch64.AppImage'),
  'linux-aarch64-appimage': (n) => n.endsWith('_aarch64.AppImage'),
  'linux-aarch64-deb': (n) => n.endsWith('_arm64.deb'),
  'linux-x86_64-rpm': (n) => n.endsWith('.x86_64.rpm'),
  'linux-aarch64-rpm': (n) => n.endsWith('.aarch64.rpm'),
}
// The Mac app must carry DeviceTally's certificate (scripts/mac-cert.sh) when this repository
// has one (MAC_SIGNED, set by the workflow): macOS keeps its permission answers only for an app
// signed like the one before it. A build that fell back to ad-hoc signing stops here, before the
// update file is written, and the release stays a pre-release. The certificate is inside the
// signature of every program in the archive, its name in plain bytes.
const signedWith = (archive, name = 'DeviceTally Self-Signed') => gunzipSync(archive).includes(Buffer.from(name))
if (process.env.MAC_SIGNED === 'true') {
  for (const file of ['DeviceTally_aarch64.app.tar.gz', 'DeviceTally_x64.app.tar.gz']) {
    const archive = execFileSync('curl', ['-fsSL', `https://github.com/${repo}/releases/download/${tag}/${file}`], { maxBuffer: 1 << 30 })
    if (!signedWith(archive)) throw new Error(`${tag}: ${file} is not signed with DeviceTally's certificate`)
    console.log(`${file}: signed with DeviceTally's certificate`)
  }
}
const platforms = {}
for (const [platform, match] of Object.entries({ ...want, ...optional })) {
  const file = assets.find(match)
  if (!file || !assets.includes(`${file}.sig`)) {
    if (platform in optional) { console.warn(`${tag}: no ${platform} package or signature; left out`); continue }
    throw new Error(`${tag}: missing ${platform} package or signature`)
  }
  const signature = execFileSync('curl', ['-fsSL', `https://github.com/${repo}/releases/download/${tag}/${file}.sig`], { encoding: 'utf8' }).trim()
  platforms[platform] = { signature, url: `https://github.com/${repo}/releases/download/${tag}/${file}` }
}
writeFileSync('latest.json', JSON.stringify({ version, notes: `DeviceTally ${version}`, pub_date: new Date().toISOString(), platforms }, null, 2))
gh('release', 'upload', tag, 'latest.json', '--clobber', '--repo', repo)
console.log(`latest.json for ${tag}: ${Object.keys(platforms).join(', ')}`)
// The app's .sig files were only needed for latest.json (the agent's checksums.txt.sig stays).
for (const a of list()) if (a.name.startsWith('DeviceTally') && a.name.endsWith('.sig')) gh('api', '-X', 'DELETE', `repos/${repo}/releases/assets/${a.id}`)

// What the installers check their download against: the sha256 of every app file, one list
// (the tracker's own files are in checksums.txt, from its build). The workflow signs it.
// Then the Homebrew cask for this version, with the checksum of each Mac archive (the workflow
// puts it on main). A failure here is reported and leaves the release as it is.
try {
  mkdirSync('app-assets', { recursive: true })
  gh('release', 'download', tag, '--repo', repo, '--dir', 'app-assets', '--pattern', 'DeviceTally*', '--clobber')
  const sums = Object.fromEntries(readdirSync('app-assets').filter((f) => !f.endsWith('.sig')).sort().map((f) => [f, createHash('sha256').update(readFileSync(`app-assets/${f}`)).digest('hex')]))
  writeFileSync('app-checksums.txt', Object.entries(sums).map(([f, h]) => `${h}  ${f}\n`).join(''))
  gh('release', 'upload', tag, 'app-checksums.txt', '--clobber', '--repo', repo)
  console.log(`app-checksums.txt: ${Object.keys(sums).length} files`)
  const [arm, intel] = [sums['DeviceTally_aarch64.app.tar.gz'], sums['DeviceTally_x64.app.tar.gz']]
  if (arm && intel) writeFileSync('cask.rb', cask(version, arm, intel))
  else console.warn(`${tag}: a Mac archive is missing; the cask stays on the version before`)
} catch (e) {
  console.warn(`${tag}: no app-checksums.txt or cask: ${e.message}`)
}
