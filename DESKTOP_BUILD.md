# Desktop Build Guide

Tutor Co-Pilot ships two ways:

- Web: https://tutor-copilot-rosy.vercel.app
- Desktop: a Tauri shell that floats above other apps and loads the production web app.

## macOS

Build the local `.app` bundle:

```bash
npm run tauri:build:mac
```

Output:

```text
src-tauri/target/release/bundle/macos/Tutor Co-Pilot.app
```

Create a shareable zip:

```bash
ditto -c -k --sequesterRsrc --keepParent "src-tauri/target/release/bundle/macos/Tutor Co-Pilot.app" "Tutor Co-Pilot.app.zip"
```

## Windows

The reliable Windows path is GitHub Actions because Windows installers need the MSVC/Windows resource toolchain.

1. Push this repo to GitHub.
2. Open `Actions`.
3. Run `Build Desktop Apps`.
4. Download the `tutor-copilot-windows` artifact.

The workflow builds both `.exe` and `.msi` installers when Tauri produces them:

```text
.github/workflows/build-desktop.yml
```

## Why Not Build Windows Locally On macOS?

Cross-compiling the Windows app on macOS can compile most Rust dependencies, but the installer/resource step needs Windows resource tooling such as `llvm-rc`. If that tool is missing, the build fails before producing the `.exe`.

Use the GitHub Actions workflow or build on an actual Windows machine with:

```bash
npm ci
npm run lint
npm run build
npm run tauri:build:windows
```

## Release Checklist

1. Deploy the web app to Vercel.
2. Confirm `src-tauri/tauri.conf.json` points `frontendDist` at the production URL.
3. Run `npm run lint`.
4. Run `npm run build`.
5. Run `npm run tauri:build:mac` locally for macOS.
6. Run the GitHub Actions workflow for Windows.
