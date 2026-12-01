# Glass Pad

A see-through "glass whiteboard" over your whole Windows screen. Press a hotkey, write with your pen tablet (or mouse) on top of anything (ChatGPT, a PDF, a lesson), and the ink fades away by itself a few seconds later.

## Download
Go to **Releases** (right side of this page), download **GlassPad.exe**, and double-click it.
If Windows says "Windows protected your PC", click **More info → Run anyway**. This happens because the app isn't code-signed.

## Use
| Keys | What it does |
|---|---|
| **Ctrl+Alt+Space** | Start / stop writing on the screen |
| Ctrl+Alt+C | Clear all ink (works anytime) |
| Ctrl+Alt+P | Pause / resume fading (pin the ink) |

While writing:
`1` red · `2` blue · `3` black · `4` green · `E` eraser · `Z` undo · `C` clear · `P` pin · `[` `]` pen size · `Esc` stop.
The pen's eraser end also erases.

When you stop writing, clicks go straight through to your apps and the ink keeps fading.

Right-click the tray icon (near the clock) to change: fade time (5 s to never), pen colour and size, glass look, **hide ink from screen share** (on by default, needs Windows 10 2004+ / Windows 11), and start with Windows.

Settings are saved in `%APPDATA%\GlassPad\settings.json`.

## Build
Every push to `main` (or the `glass-pad` branch) builds `GlassPad.exe` on GitHub Actions and publishes it as a Release.
Locally: `dotnet publish src/GlassPad/GlassPad.csproj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true`.

Inspired by the open-source screen-ink tools gInk / ppInk; written from scratch.
