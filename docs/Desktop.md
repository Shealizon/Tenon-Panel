# Build Tenon Desktop

[简体中文](Desktop.zh-CN.md)

Tenon Desktop 0.21.0 contains a native launcher, a relocatable Python runtime, the panel, five local Lean project templates and the Tenon core wheel. Double-click the app on macOS or run the Linux launcher. The setup page opens in the default browser. **Install** checks the bundled wheel against `app/core.json` and keeps a local copy for future sessions.

## Build on the target machine

Use a native Arm64 or x86-64 host with a C compiler, system CA certificates and a uv-managed standalone CPython. On macOS, install the Xcode Command Line Tools. Check out matching versions of [Tenon](https://github.com/Shealizon/Tenon) and [Tenon-Panel](https://github.com/Shealizon/Tenon-Panel) side by side. Run these commands in Tenon-Panel.

```sh
uv python install 3.12
uv venv --managed-python --python 3.12 .desktop-build
uv pip install --python .desktop-build/bin/python build wheel 'setuptools>=77.0.3'
.desktop-build/bin/python -I -B scripts/build_desktop.py --output dist
```

Use `--core PATH` for another core checkout. If the build tools live in a separate environment, pass its interpreter with `--builder PATH`. The script copies the runtime from the Python executing the script. Both wheels build locally in fresh directories. Choose a new output directory for another build of the same edition.

Open `dist/Tenon.app` on macOS or run `dist/Tenon/Tenon` on Linux. Sign in with ChatGPT or connect your API during setup. To open the local URL yourself, pass `--no-browser` and press Ctrl+C to stop the server.

```sh
dist/Tenon.app/Contents/MacOS/Tenon --no-browser
```

## Verify a relocated bundle

Every build checks wheel contents, scans for local build paths and credentials, then starts the app in two temporary homes. The checks exercise first launch with missing tools, temporary browsing, offline core installation, the example catalog, system CA roots and a CLI subprocess. They use a local Codex stub and no model account.

macOS builds use a local ad hoc signature. To test an archive, preserve the relative interpreter symlinks and executable permissions. The following commands use a new destination.

```sh
ditto -c -k --keepParent 'dist/Tenon.app' dist/Tenon.zip
ditto -x -k dist/Tenon.zip dist/unpacked
codesign --verify --deep --strict 'dist/unpacked/Tenon.app'
.desktop-build/bin/python -I -B tests/check_desktop.py 'dist/unpacked/Tenon.app'
```

For Linux, keep the executable and its `Resources` directory together.

```sh
tar -C dist -czf dist/Tenon.tar.gz Tenon
mkdir dist/unpacked
tar -xf dist/Tenon.tar.gz -C dist/unpacked
.desktop-build/bin/python -I -B tests/check_desktop.py dist/unpacked/Tenon
```

The core, panel and Python licenses are in `Resources/Licenses`. KaTeX, font and PDF.js licenses remain beside the web assets.

Setup uses the [Lean logo](https://lean-lang.org/logos/), the [Lean community mark](https://leanprover-community.github.io/) for Mathlib, and the Codex icon supplied by ChatGPT for macOS. [elan](https://github.com/leanprover/elan) appears by name.

## Local examples and Kakeya

After first setup in a new workspace, Lean builds [five example projects](Collections.md#import-examples) in the background. An interrupted import can be retried. In an existing workspace, open **Settings → General → Import example projects**.

The [Kakeya replay](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) is a separate read-only website. Previously imported Kakeya projects remain in their workspaces.

## Check account setup and continuation

With Lean 4.35.0 installed, run the command below. The test uses a temporary home and local account and model responses to exercise browser sign-in, device authorization, API model selection, restart and continuation. The installed Lean compiler checks the proof.

```sh
.desktop-build/bin/python -I -B tests/check_desktop_accounts.py dist/unpacked/Tenon.app --lean-bin "$(lean +leanprover/lean4:v4.35.0 --print-prefix)/bin"
```
