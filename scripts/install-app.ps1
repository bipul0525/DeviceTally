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
  Get-Process DeviceTally -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Process $exe -ArgumentList '/S' -Wait
  Remove-Item $exe -ErrorAction SilentlyContinue
  $app = Join-Path $env:LOCALAPPDATA 'DeviceTally\DeviceTally.exe'
  if (Test-Path $app) { Start-Process $app; Write-Host 'DeviceTally is installed and open.' } else { Write-Host 'DeviceTally is installed: open it from the Start menu.' }
}
