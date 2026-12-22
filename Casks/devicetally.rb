# Homebrew tap for the DeviceTally app (macOS):
#   brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally
#   brew install --cask bipul0525/devicetally/devicetally
# Written by the release (scripts/cask.mjs): don't edit the version or the checksums by hand.
# DeviceTally isn't notarized by Apple (that needs a paid developer account), so the
# "downloaded from the internet" mark is removed after installing; otherwise macOS refuses
# to open it. The archive is checked against the checksum below first.
cask "devicetally" do
  arch arm: "aarch64", intel: "x64"

  version "2.4.0"
  sha256 arm:   "b9980b7f1f57bfedfd685d99edd23d26fa2725328dd3600408180d8239966664",
         intel: "5c8c1f0955fd338b649fca2a564a357f8c1f5cbacae6b281f41b7624f6fb57ff"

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
