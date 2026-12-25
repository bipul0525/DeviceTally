// Says what is wrong with the signing of a Mac app update file, if anything:
//   node scripts/mac-signed.mjs DeviceTally_aarch64.app.tar.gz ...   (exit 1 when one is wrong)
// Run by the release (scripts/updater-json.mjs) where the certificate is required (MAC_SIGNED in
// .github/workflows/app.yml: always in DeviceTally's own repository, in a fork when it has a
// certificate of its own, scripts/mac-cert.sh): an app that fell back to ad-hoc signing, or one
// whose tracker the trackers on Macs would refuse, must not become the release everybody is
// updated to.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// What a tracker that updates itself accepts the app's tracker by.
const signedBy = readFileSync(new URL('../agent/internal/update/update.go', import.meta.url), 'utf8').match(/^const SignedBy = `(.*)`$/m)?.[1]

export function notSigned(archive) {
  const app = gunzipSync(archive)
  // The certificate is inside the signature of every program in the archive, its name in plain bytes.
  if (!app.includes('DeviceTally Self-Signed')) return "is not signed with DeviceTally's certificate"
  // The app's seal (Contents/_CodeSignature/CodeResources) holds the requirement of each program
  // inside it, in words. Looked for with its <string>: a tracker carries the bare words itself.
  if (!signedBy) return 'cannot be checked: no SignedBy in agent/internal/update/update.go'
  if (!app.includes(`<string>${signedBy}</string>`)) return 'holds a tracker that trackers updating themselves would refuse (SignedBy in agent/internal/update/update.go)'
  return ''
}

if (process.argv[1]?.endsWith('mac-signed.mjs')) {
  for (const file of process.argv.slice(2)) {
    const wrong = notSigned(readFileSync(file))
    console.log(`${file}: ${wrong || "signed with DeviceTally's certificate, the tracker inside too"}`)
    if (wrong) process.exitCode = 1
  }
}
