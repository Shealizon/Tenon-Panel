# Build Tenon Desktop

[简体中文](Desktop.zh-CN.md)

Tenon Desktop 0.22.0 bundles the panel, Python, the Tenon core wheel and five Lean examples. Setup checks the wheel against `app/core.json` and keeps a local copy for later sessions.

## Panel-only setup and storage

The release Panel wheel opens setup and five read-only examples before Core is present. It can reuse a compatible Core in its Python environment. The desktop app includes its own wheel. For an offline Panel-only install, put the matching `tenon_lean-0.22.0-py3-none-any.whl` in `~/.local/share/tenon/desktop/downloads/` or `$TENON_TOOLS_HOME/downloads/`. Without that file the installer fetches the same version from the Tenon release. It checks the hash, package layout and version before activating the private Core. Install the Core wheel separately if you also need a standalone `tenon` command.

Build both packages together using `scripts/build_packages.py --output <new-directory>`. The staged Panel includes the exact Core wheel size and SHA-256 and the shared Windows file primitives needed before Core installation. Publish that unmodified wheel under `Shealizon/Tenon` at tag `v<version>`. The build never uploads files.

**Settings → Environment → Tool storage** shows locations and logical file sizes on demand. Clearing cache rechecks the confirmed list, keeps live builds and the two newest installations, and skips modified or untracked directories, partial downloads and manual offline packages. Projects, Lean toolchains and Mathlib remain in place. Normal workspaces share user feedback only. Use `TENON_FEEDBACK_HOME=local` for an isolated test workspace. Practice mode always uses local feedback.

## Open and quit

Double-click **Tenon.app** on macOS. Your default browser opens the local panel and guides you through setup on first launch. Click the Tenon icon in the menu bar to see its status and local address.

- **Open Panel** or double-click the app again to return to the same workspace, even after closing the browser tab.
- **Copy Address** lets you open the panel in another browser on this Mac.
- **Quit Tenon** closes the panel started by this app. Independent proof runs continue. If the app reused an existing command-line server, that server stays up.

## Build on the target machine

Use a native Arm64 or x86-64 host with a C compiler, system CA certificates and a uv-managed standalone CPython. On macOS, install the Xcode Command Line Tools. Check out matching versions of [Tenon](https://github.com/Shealizon/Tenon) and [Tenon-Panel](https://github.com/Shealizon/Tenon-Panel) side by side. Run these commands in Tenon-Panel.

```sh
uv python install 3.12
uv venv --managed-python --python 3.12 .desktop-build
uv pip install --python .desktop-build/bin/python build wheel 'setuptools>=77.0.3'
.desktop-build/bin/python -I -B scripts/build_desktop.py --output dist
```

Use `--core PATH` for another core checkout. If the build tools live in a separate environment, pass its interpreter with `--builder PATH`. The script copies the runtime from the Python executing the script. Both wheels build locally in fresh directories. Choose a new output directory for another build of the same edition.

Open `dist/Tenon.app` on macOS or run `dist/Tenon/Tenon` on Linux. To manage a panel from Terminal, use the commands below. On Linux, replace the first line with `app=dist/Tenon/Tenon`. Each workspace reuses its own panel. Select a different workspace with `--home`.

```sh
app=dist/Tenon.app/Contents/MacOS/Tenon
"$app" --detach --no-browser
"$app" --status --json
```

Open the printed address in a local browser. Run `"$app" --stop` to close this workspace’s panel.

## Verify a relocated bundle

Every build checks wheel contents, scans for local build paths and credentials, then starts the app in two temporary homes. The checks exercise first launch with missing tools, temporary browsing, offline core installation, the example catalog, system CA roots and a CLI subprocess. They use a local Codex stub and no model account. On macOS a headless test exercises the menu delegate, reopening, address copying, reuse across launches and recovery after a failed start.

macOS builds use a local ad hoc signature. To test an archive, preserve the relative interpreter symlinks and executable permissions. The following commands use a new destination.

```sh
ditto -c -k --norsrc --noextattr --keepParent 'dist/Tenon.app' dist/Tenon.zip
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

Browse [five example projects](Collections.md#import-examples) during setup or under **Settings → General → Examples**. Import selected examples to verify them locally with Lean. To manage tools without leaving your project, open **Settings → Environment**.

The [Kakeya replay](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) is a separate read-only website. Previously imported Kakeya projects remain in their workspaces.

## Check account setup and continuation

Desktop and CLI share the same account and model settings within a Tenon workspace. If you previously used the local Codex sign-in, open **Settings → Accounts & models → Codex** and sign in once for Tenon. Accounts already authorized in Tenon continue to work. Signing out removes Tenon credentials and keeps chat history. Switching accounts affects the entire workspace. Tenon uses a separate Codex session directory when you change accounts or it cannot verify your identity.

With Lean 4.35.0 installed, run the command below. The test uses a temporary home and local account and model responses to exercise browser sign-in, device authorization, API model selection, restart and continuation. The installed Lean compiler checks the proof.

```sh
.desktop-build/bin/python -I -B tests/check_desktop_accounts.py dist/unpacked/Tenon.app --lean-bin "$(lean +leanprover/lean4:v4.35.0 --print-prefix)/bin"
```
