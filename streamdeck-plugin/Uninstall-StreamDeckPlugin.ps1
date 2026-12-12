$dst = Join-Path $env:APPDATA "Elgato\StreamDeck\Plugins\com.reactiveportraits.streamdeck.sdPlugin"
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst; Write-Host "Maskyma Stream Deck removed." } else { Write-Host "Plugin not found." }
Read-Host "Press Enter to close"
