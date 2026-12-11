# DeviceTally in the terminal, on this computer only (no server, no app), on Windows. In PowerShell:
#   irm https://raw.githubusercontent.com/bipul0525/devicetally/main/scripts/install-cli.ps1 | iex
# Downloads the tracker from the latest GitHub release, checks it against the release's checksums,
# and sets it up ("devicetally local", which also adds it to your PATH). On a computer already
# joined to a server it only updates the tracker and keeps the connection. Then, in a new terminal: devicetally
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # much faster downloads in Windows PowerShell 5
  $repo = 'bipul0525/devicetally'
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }
  $asset = "devicetally_windows_$arch.exe"
  $base = "https://github.com/$repo/releases/latest/download"
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('devicetally-' + [guid]::NewGuid())
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Write-Host 'Downloading DeviceTally...'
    $exe = Join-Path $tmp 'devicetally.exe'
    Invoke-WebRequest "$base/$asset" -OutFile $exe -UseBasicParsing
    Invoke-WebRequest "$base/checksums.txt" -OutFile (Join-Path $tmp 'checksums.txt') -UseBasicParsing
    $want = Get-Content (Join-Path $tmp 'checksums.txt') | ForEach-Object { $f = $_ -split '\s+'; if ($f[1] -eq $asset) { $f[0] } } | Select-Object -First 1
    $got = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()
    if (-not $want -or $want -ne $got) { throw "The download doesn't match the release's checksum; nothing was installed." }
    & $exe local --keep-connection
    if ($LASTEXITCODE -ne 0) { throw 'Setup failed (see above).' }
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}
