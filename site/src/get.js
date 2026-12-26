// /get/<file>: the newest release's installer, straight away. Its name has the version in it, so
// the page can't link to it itself.
const REPO = 'https://github.com/bipul0525/DeviceTally/releases'
const FILES = {
  'mac-apple-silicon': (v) => `DeviceTally_${v}_mac-apple-silicon.dmg`,
  'mac-intel': (v) => `DeviceTally_${v}_mac-intel.dmg`,
  windows: (v) => `DeviceTally_${v}_windows-setup.exe`,
  'windows-arm': (v) => `DeviceTally_${v}_windows-arm64-setup.exe`,
  appimage: (v) => `DeviceTally_${v}_amd64.AppImage`,
  'appimage-arm': (v) => `DeviceTally_${v}_aarch64.AppImage`,
  deb: (v) => `DeviceTally_${v}_amd64.deb`,
  rpm: (v) => `DeviceTally-${v}-1.x86_64.rpm`,
}
const to = (url) => new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })

export default {
  async fetch(req, env) {
    const file = FILES[new URL(req.url).pathname.replace(/^\/get\//, '')]
    if (!file) return env.ASSETS.fetch(req)
    try {
      const r = await fetch(`${REPO}/latest/download/latest.json`, { cf: { cacheTtl: 300, cacheEverything: true } })
      const { version } = await r.json()
      if (/^\d+\.\d+\.\d+$/.test(version)) return to(`${REPO}/download/v${version}/${file(version)}`)
    } catch {}
    return to(`${REPO}/latest`) // GitHub didn't answer: the list of files is better than an error
  },
}
