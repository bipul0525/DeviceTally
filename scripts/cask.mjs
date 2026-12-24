// Writes the Homebrew cask for a release: node scripts/cask.mjs <version> <sha256 arm64> <sha256 x64> [file]
// Run by the release (scripts/updater-json.mjs) once the Mac app archives are up, so the cask
// always names one version and the checksum of each archive: Homebrew then refuses a download
// that isn't that file.
import { writeFileSync } from 'node:fs'

export const cask = (version, arm, intel) => `# Homebrew tap for the DeviceTally app (macOS):
#   brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally
#   brew trust bipul0525/devicetally   (newer Homebrew asks for it)
#   brew install --cask bipul0525/devicetally/devicetally
# Written by the release (scripts/cask.mjs): don't edit the version or the checksums by hand.
# DeviceTally isn't notarized by Apple (that needs a paid developer account), so the
# "downloaded from the internet" mark is removed after installing; otherwise macOS refuses
# to open it. The archive is checked against the checksum below first.
cask "devicetally" do
  arch arm: "aarch64", intel: "x64"

  version "${version}"
  sha256 arm:   "${arm}",
         intel: "${intel}"

  url "https://github.com/bipul0525/devicetally/releases/download/v#{version}/DeviceTally_#{arch}.app.tar.gz"
  name "DeviceTally"
  desc "Shows what coding agents did: tests after the last edit, stuck agents, usage"
  homepage "https://bipul0525.github.io/DeviceTally/"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on :macos

  app "DeviceTally.app"

  postflight_steps do
    if_path_exists "{{appdir}}/DeviceTally.app" do
      run "/usr/bin/xattr",
          args: ["-dr", "com.apple.quarantine", "{{appdir}}/DeviceTally.app"]
    end
  end

  uninstall quit: "dev.devicetally.app"

  zap trash: [
    "~/Library/Application Support/dev.devicetally.app",
    "~/Library/Caches/dev.devicetally.app",
    "~/Library/WebKit/dev.devicetally.app",
  ]

  caveats <<~EOS
    DeviceTally's tracker and its local data live in ~/.devicetally.
    To remove them and its Claude Code hooks: devicetally uninstall
  EOS
end
`

if (process.argv[1]?.endsWith('cask.mjs')) {
  const [version, arm, intel, file = 'Casks/devicetally.rb'] = process.argv.slice(2)
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !/^[0-9a-f]{64}$/.test(arm ?? '') || !/^[0-9a-f]{64}$/.test(intel ?? '')) {
    console.error('usage: node scripts/cask.mjs <version> <sha256 arm64> <sha256 x64> [file]')
    process.exit(1)
  }
  writeFileSync(file, cask(version, arm, intel))
  console.log(`${file}: ${version}`)
}
