# Install Tenon 0.23.1

[简体中文](Install.zh-CN.md) · [Build the Mac app](Desktop.md)

The paired build produces two Python wheels and an optional Windows kit. The Mac app, local Homebrew tap and agent skill are separate distributions. You only need one installation method. Every interactive launcher opens the workspace selected by `TENON_HOME` or `--home`. The default location is `~/.local/state/tenon` unless you have set `XDG_STATE_HOME`.

## Get 0.23.1

[Download the Windows kit, Apple silicon app or offline installer](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.23.1). Before upgrading, pause active work, close the old panel and back up the workspace. Keep the previous version for recovery.

**Install from PyPI.** Run these commands in a new, activated Python virtual environment to install both [Panel](https://pypi.org/project/tenon-panel/0.23.1/) and [Core](https://pypi.org/project/tenon-lean/0.23.1/). For the CLI alone, install `tenon-lean==0.23.1`.

```sh
python -m pip install "tenon-panel[core]==0.23.1"
tenon-panel
```

Check your environment in Settings before verifying a proof. Verification requires Lean 4. Downloading a missing toolchain or Mathlib requires network access.

## Apple silicon

Download `Tenon-0.23.1-macOS-arm64.zip` and compare the output of `shasum -a 256 Tenon-0.23.1-macOS-arm64.zip` with `SHA256SUMS` on the release page. Extract it with Finder to preserve executable modes and symlinks. This build uses an ad hoc signature and has no Apple notarization. If macOS blocks it, use the Python installation above or the offline bundle below. Keep your macOS security settings in place.

## Windows

Extract the full native kit and run **Start.cmd** on Windows 10/11 x64 with 64-bit Python 3.12+. The two local wheels run in a dedicated user environment. [Windows checks and upgrade guide](Windows.md)

## Start with an agent

Give Codex or another local agent the extracted folder and ask it to run `Tenon-Skill/skills/tenon/scripts/bootstrap.py open` with Python 3.9 or later. It can reuse an existing installation or install the bundled packages. The setup page handles the account connection.

## Run with uv

From the extracted directory, check the files and start the panel. The offline flags apply to the two Python packages. You need [uv](https://docs.astral.sh/uv/getting-started/installation/) and a compatible local Python. Setup may download missing tools such as Lean.

```sh
(cd wheels && shasum -a 256 -c SHA256SUMS)
uvx --offline --no-index --find-links ./wheels tenon-panel@0.23.1
```

This command installs only the panel. It can open the setup page and browse the bundled read-only examples without Tenon Core. Add the `tenon-lean` core package explicitly when the full CLI is needed.

For a persistent full installation, use the command below. The extra option adds the core package and exposes its `tenon` command alongside `tenon-panel` and `tenon-desktop`. Run `uv tool dir --bin` to find their directory.

```sh
uv tool install --offline --no-index --find-links ./wheels --with-executables-from tenon-lean==0.23.1 tenon-panel==0.23.1
tenon
```

Run `uvx tenon-panel@0.23.1` to browse the examples with just the panel. For a full offline installation, use the two-package command above.

## Install with Homebrew

This option requires a bundle with a separate `homebrew-local/` directory. Homebrew manages its own Python. From the extracted directory, inspect the formula, add the local tap and install.

```sh
cat homebrew-local/Formula/tenon.rb
brew tap shealizon/tenon-local "$PWD/homebrew-local"
brew install shealizon/tenon-local/tenon
tenon
```

If Homebrew requests trust, review the formula first and follow the instructions it prints. Tenon 0.23.1 is distributed via GitHub and PyPI. These archives omit the Homebrew tap. Keep this directory in place while using the local tap.

## Reopen, stop or update

The first foreground process owns the panel. Repeating the command opens the same local address. Closing a browser tab leaves the service running. The Mac menu item **Quit Tenon** stops the service it started. A service started from a terminal stays independent.

| Intent | Command |
| --- | --- |
| Open the interactive workspace | `tenon` |
| Start in the background and print the address | `tenon desktop --detach --no-browser --json` |
| Show the active address and version | `tenon desktop --status --json` |
| Stop the interactive panel | `tenon desktop --stop` |
| Read a project without editing | `tenon monitor --open` |

Before updating, close the interactive panel and run the installer for the new version. Use `uv tool uninstall tenon-panel` or `brew uninstall shealizon/tenon-local/tenon` for the corresponding installation. These commands leave project data in the workspace.

## Build the Python packages

Keep matching checkouts side by side. Use an environment with Python 3.9+, build, wheel and setuptools 77.0.3 or later. From Tenon-Panel run the following commands with a fresh output directory.

```sh
python scripts/build_packages.py --windows --output dist/0.23.1
uvx twine check --strict dist/0.23.1/wheels/*.whl dist/0.23.1/sdist/*.tar.gz
```

For a release, preserve these exact wheels when pinning the Skill and generating the Homebrew formula. The build writes checksums and never uploads packages.
