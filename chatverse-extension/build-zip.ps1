# Packs the extension into the frontend's public folder so the site can
# offer it as a download at /chatverse-watch-sync.zip.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here '..\chatverse-client\public\chatverse-watch-sync.zip'
$files = 'manifest.json', 'background.js', 'content-chatverse.js', 'content-ott.js', 'netflix-main.js', 'README.md' |
  ForEach-Object { Join-Path $here $_ }
if (Test-Path $out) { Remove-Item $out -Force }
Compress-Archive -Path $files -DestinationPath $out
Write-Output "Wrote $((Resolve-Path $out).Path)"
