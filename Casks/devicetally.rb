# Homebrew tap for the DeviceTally app (macOS):
#   brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally
#   brew trust bipul0525/devicetally   (newer Homebrew asks for it)
#   brew install --cask bipul0525/devicetally/devicetally
# Written by the release (scripts/cask.mjs): don't edit the version or the checksums by hand.
# DeviceTally isn't notarized by Apple (that needs a paid developer account), so the
# "downloaded from the internet" mark is removed after installing; otherwise macOS refuses
# to open it. The archive is checked against the checksum below first.
cask "devicetally" do
  arch arm: "aarch64", intel: "x64"

  version "2.7.0"
  sha256 arm:   "673e146a84d38f176fa0467f009265d3d96dd99ad2b700e9eac1196dded4ab8e",
         intel: "f5c299dd579e5498da07a1b8d643ad9f5f10590727de37bf6aa806e80216a236"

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
