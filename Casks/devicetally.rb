# Homebrew tap for the DeviceTally app (macOS):
#   brew tap bipul0525/devicetally https://github.com/bipul0525/devicetally
#   brew install --cask bipul0525/devicetally/devicetally
# Always the latest release (the app also updates itself). DeviceTally isn't signed with a paid
# Apple certificate, so the "downloaded from the internet" mark is removed after installing;
# otherwise macOS says the app is damaged.
cask "devicetally" do
  arch arm: "aarch64", intel: "x64"

  version :latest
  sha256 :no_check

  url "https://github.com/bipul0525/devicetally/releases/latest/download/DeviceTally_#{arch}.app.tar.gz"
  name "DeviceTally"
  desc "Shows what coding agents did: tests after the last edit, stuck agents, usage"
  homepage "https://bipul0525.github.io/DeviceTally/"

  auto_updates true
  depends_on :macos

  app "DeviceTally.app"

  # (The newer postflight_steps has no step for extended attributes.)
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/DeviceTally.app"]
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
