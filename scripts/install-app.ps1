# Installs the DeviceTally app on Windows from GitHub Releases. In PowerShell:
#   irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-app.ps1 | iex
# Picks the build for this PC (x64 or ARM64), installs it for this user without questions, and
# opens it. SmartScreen doesn't ask about files downloaded this way.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # much faster downloads in Windows PowerShell 5
  $repo = 'bipul0525/devicetally'
  $rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'devicetally-install' }
  $suffix = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { '_windows-arm64-setup.exe' } else { '_windows-setup.exe' }
  $asset = $rel.assets | Where-Object { $_.name.EndsWith($suffix) } | Select-Object -First 1
  if (-not $asset -and $suffix -ne '_windows-setup.exe') {
    $asset = $rel.assets | Where-Object { $_.name.EndsWith('_windows-setup.exe') } | Select-Object -First 1 # x64 runs on ARM too
  }
  if (-not $asset) { throw "No Windows installer in DeviceTally $($rel.tag_name)." }
  $exe = Join-Path ([IO.Path]::GetTempPath()) $asset.name
  Write-Host "Downloading DeviceTally $($rel.tag_name)..."
  Invoke-WebRequest $asset.browser_download_url -OutFile $exe -UseBasicParsing
  # The download must be the file the release names: its SHA-256 is compared with the release's
  # list (app-checksums.txt, in every release since 2.4.1). Nothing is installed when it differs.
  $sums = $rel.assets | Where-Object { $_.name -eq 'app-checksums.txt' } | Select-Object -First 1
  if ($sums) {
    $list = (Invoke-WebRequest $sums.browser_download_url -UseBasicParsing).Content
    if ($list -is [byte[]]) { $list = [Text.Encoding]::UTF8.GetString($list) }
    $line = $list -split "`n" | Where-Object { $_.Trim().EndsWith("  $($asset.name)") } | Select-Object -First 1
    $want = if ($line) { ($line.Trim() -split '\s+')[0] } else { '' }
    $got = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
    if (-not $want -or $got -ne $want.ToLower()) { Remove-Item $exe -ErrorAction SilentlyContinue; throw "The download does not match the release's checksum; nothing was installed." }
    Write-Host "Checked: the download matches the release's checksum."
  } elseif ([version]($rel.tag_name -replace '^v', '' -replace '[^0-9.].*$', '') -ge [version]'2.4.1') {
    # From 2.4.1 every release has the list; it is written last, so this one is still being published.
    Remove-Item $exe -ErrorAction SilentlyContinue
    throw "DeviceTally $($rel.tag_name) is still being published (its checksum list isn't there yet). Try again in a few minutes; nothing was installed."
  } else { Write-Host "(DeviceTally $($rel.tag_name) has no checksum list: the download was not checked.)" }
  Get-Process DeviceTally -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Process $exe -ArgumentList '/S' -Wait
  Remove-Item $exe -ErrorAction SilentlyContinue
  $app = Join-Path $env:LOCALAPPDATA 'DeviceTally\DeviceTally.exe'
  if (Test-Path $app) { Start-Process $app; Write-Host 'DeviceTally is installed and open.' } else { Write-Host 'DeviceTally is installed: open it from the Start menu.' }
}
