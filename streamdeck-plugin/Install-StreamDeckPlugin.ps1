$ErrorActionPreference = "Stop"
$src = Join-Path $PSScriptRoot "com.reactiveportraits.streamdeck.sdPlugin"
$dstRoot = Join-Path $env:APPDATA "Elgato\StreamDeck\Plugins"
$dst = Join-Path $dstRoot "com.reactiveportraits.streamdeck.sdPlugin"
Write-Host "Maskyma - Stream Deck plugin installation v1.1.4" -ForegroundColor Cyan
Write-Host "Close the Stream Deck application before continuing." -ForegroundColor Yellow
$answer = Read-Host "Is Stream Deck closed? (y/n)"
if ($answer -notmatch '^[yY]') { Write-Host "Installation cancelled."; exit 1 }
New-Item -ItemType Directory -Force -Path $dstRoot | Out-Null
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
Copy-Item -Recurse -Force $src $dst
Write-Host "Plugin v1.1.4 installed in: $dst" -ForegroundColor Green
Write-Host "Restart Stream Deck now. The 'Maskyma' category should appear." -ForegroundColor Green
Read-Host "Press Enter to close"
