# Tenon Panel

**Server branch** · [Deploy a private HTTPS sign-in page](server/README.md) in front of the loopback panel. Registration is disabled.

[简体中文](README.zh-CN.md) · [Watch the Kakeya proof](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) · [First launch](#first-launch) · [Installation](#installation) · [HTTP API in Chinese](docs/API.md) · [Tenon repositories](https://github.com/stars/Shealizon/lists/tenon)

**Tenon Panel is the local interface for [Tenon](https://github.com/Shealizon/Tenon), a multi-agent Lean 4 proof framework.** You can go from a conversation about a paper to the Lean declaration for a specific lemma in the same workspace.

- **Work with the agents throughout the proof.** Ask Pilot to find a paper, narrow the scope to one theorem or propose a proof plan. Review the assumptions and budget before starting. During a run, you can add references and ask which goal to prioritize.
- **See why a proof is waiting.** Select a claim in the dependency graph to see the lemmas it needs, the results that depend on it and the agents working on each branch.
- **Follow a claim into Lean.** Search the claim and Lean libraries, open a definition and trace references in the proof. The literature library connects papers to the claims that use them.
- **Adjust resources while the proof runs.** Compare model activity with the Lean queue. Change concurrency or budgets and review token use, cache hits and estimated API costs.
- **Replay and reuse results.** Move the timeline back to a failed attempt, compare proof routes or share a link to a specific event. Export verified Lean files or use a completed project as the starting point for another proof.

## Changes in 0.23.1

- On macOS, open **Settings → Proof runs → Shared resources on this Mac** to see active and queued jobs. Set a combined limit of up to 16 model requests and see when resource pressure temporarily lowers it.
- Review up to ten paper candidates, open the original PDF and choose which versions to include. You can stay on the home screen while a project starts.
- Small screens use a two-row header and a bottom sheet that you can swipe down to dismiss. Project collections, target details and report previews have also been updated.
- Use the feedback form directly when the assistant is unavailable. Review the text and attachments before submission and keep the draft if confirmation is missing.

Use the matching 0.23.1 Core. To build both wheels and the Windows kit from source, follow the [package instructions](docs/Install.md#build-the-python-packages).

## Installation

[Download the Windows kit, Apple silicon app or offline installer](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.23.1). Before upgrading, pause active work, close the old panel and back up the workspace. Keep the previous version for recovery.

**Install from PyPI.** Run these commands in a new, activated Python virtual environment to install both [Panel](https://pypi.org/project/tenon-panel/0.23.1/) and [Core](https://pypi.org/project/tenon-lean/0.23.1/). For the CLI alone, install `tenon-lean==0.23.1`.

```sh
python -m pip install "tenon-panel[core]==0.23.1"
tenon-panel
```

Check your environment in Settings before verifying a proof. Verification requires Lean 4. Downloading a missing toolchain or Mathlib requires network access.

**With Codex.** Send this request to an agent that can use your terminal.

> Use [Tenon Skill](https://github.com/Shealizon/Tenon-Skill) to install Tenon and open my local workspace. Check Lean with a small example before using a model.

**On Windows.** Extract the Windows kit and open **Start.cmd**. **Check.cmd** tests a disposable workspace and temporary credential. [Install and check on Windows](docs/Windows.md)

**On a Mac with Apple silicon.** Open **Tenon.app**. The Tenon icon in the menu bar opens the workspace, copies its address or quits the launcher. Double-clicking again brings up the same workspace. The local build uses an ad hoc signature and has no Apple notarization. [Build from source](docs/Desktop.md)

**With uv on macOS or Linux.** In the extracted **0.23.1** directory, run the local wheels with [uv](https://docs.astral.sh/uv/getting-started/installation/).

```sh
uvx --offline --no-index --find-links ./wheels tenon-panel@0.23.1
```

This installs only the panel. It can open setup and browse bundled read-only examples without installing Tenon Core. The full CLI is an explicit option below.

Install the matching Core in setup or see [offline installation and storage](docs/Desktop.md).

<details>
<summary>Keep Tenon installed, use Homebrew or build from source</summary>

To keep the CLI and panel in one isolated environment, run the following command in the same directory. Ensure the uv tools directory is on your PATH.

```sh
uv tool install --offline --no-index --find-links ./wheels --with-executables-from tenon-lean==0.23.1 tenon-panel==0.23.1
tenon
```

If your distribution includes a local Homebrew tap, it can install both packages. Review the formula before trusting the tap. For build and upgrade details see [installation options](docs/Install.md).

```sh
brew tap shealizon/tenon-local "$PWD/homebrew-local"
brew install shealizon/tenon-local/tenon
tenon
```

From source, place **Tenon** and **Tenon-Panel** from the same release side by side. In **Tenon-Panel**, run the following commands with Python 3.9 or later.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Tenon .
tenon
```

</details>

## Explore a real proof

[Start from the first question](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) or [open the graph below](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en). The read-only replay runs in your browser without installing Tenon or connecting a model.

[![The Hausdorff dimension theorem depends on two ball-cover estimates. The side panel shows the theorem and proof plan.](docs/proof-graph.png)](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en)

Open the gear menu to switch languages in the Kakeya replay. Your place on the timeline, selected claim and graph focus are preserved.

The [recorded conversation](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=en) and proof plans include English translations. Expand **Original Chinese** on a message or **View original Chinese** on a claim to compare the wording. Lean source stays in its original form.

Suppose the Hausdorff dimension were less than 3. Pick an exponent $s$ between that dimension and 3. **L04** gives arbitrarily fine finite ball covers with $\sum_i r_i^s < 1$. **L05** proves that every sufficiently fine finite ball cover satisfies $\sum_i r_i^s \ge 1$. Select either node to follow its proof.

The [replay guide](examples/kakeya/) also shows how the agents handled a refuted lemma and kept two useful results. You can build the [standalone Lean project](https://github.com/Shealizon/Kakeya-Lean) separately.

## First launch

The panel runs on your Mac or Linux computer and opens in your default browser. If you close the tab, launch it again or use `tenon desktop --status` to find the address. Reopening the same workspace reuses the running service.

1. **Environment.** Check Tenon Core, Elan, Lean, Lake and Codex. Install missing components and verify a small proof locally. API users can skip Codex. Add Mathlib when a project needs it.
2. **Account.** Sign in to ChatGPT for Tenon using your browser or a device code. Tenon keeps its chats separate from the Codex app. You can also enter an OpenAI-compatible API endpoint and key.
3. **Preferences.** The first run recommends a model from the list available to your account. Start with Economy, Balanced or Performance. Adjust reasoning effort, model and Lean parallelism, and the request limit per project.

Home suggests up to four questions based on the state of your projects. Selecting a question sends it to Pilot. **Formalize a paper…** fills the composer so you can attach a paper first. Generating suggestions uses no model requests.

Ask Pilot to explain a blocker, find a verified lemma or summarize this week’s work. Follow a source in the answer to the corresponding project or proof node. **Recent projects** opens your workspaces.

### Import examples

Open **Examples** on the home screen to browse five recorded projects without installing Lean. Import selected projects to check them locally. After import, this shortcut opens the collection. Trace the proof of commutativity, inspect a counterexample to “Is every prime odd?”, resume a proof about an even product, or study infinite descent and the replacement of a false lemma.

Importing uses no model requests. Resuming a paused proof uses your configured model. The [Examples collection](docs/Collections.md#import-examples) contains ordinary projects. You can rename, move, star, export or delete them. Use **Settings → General → Examples** to view recordings or import more projects.

## Organize projects

Open **Projects → Collections** to [create a folder](docs/Collections.md) and describe its research topic. Expand a folder or select it to move or archive a whole group. Search narrows the selection to matching projects. Projects without a folder appear under **Unassigned**. For a new task, accept the suggested folder or choose your own. You can also ask Pilot to “Group my projects by research topic” and review the changes before applying them.

Hover over a project to see its full title, collection, star, run mode, status and time. The status gives way to **Star**, **Archive** and **More**.

The project menu and both archives show a list to review before permanent deletion. After confirmation, Tenon removes the records from the list and clears local files in the background. Collapse the progress indicator to keep working. Failed jobs can be retried. Pending cleanup resumes automatically after a restart. Running projects, external originals and shared papers stay in place.

## Check the results

**Delivery** shows the run status, Lean verification and the Owner’s note separately. Open **Axiom audit** to inspect the transitive axiom dependencies of proofs and refutations. You can trace custom axioms and `sorryAx`, then export the report as JSON. The audit reads local verification records. See the [HTTP requests](docs/Collections.md#project-operations) for agent access.

If the Owner could not generate a note, **Retry note** uses the project’s model budget to write it. The verified proof and graph stay intact.

## Model setup

In **Settings**, open **Accounts & models** for sign-in, endpoints and model selection. **Pilot** controls chat and permissions. **Proof runs** sets parallelism and request limits for new projects. **Environment** checks local dependencies. Existing runs keep their configuration.

## Start your first project

Enter the following question on the home screen.

> Prove that (a + b) + 1 = (b + a) + 1 for all natural numbers a and b. Use basic Lean. Show me the proposed task before starting, with a limit of 20 model requests.

Review the task and select **Confirm and run** to use the configured model. Open **Claims** to inspect an individual goal and **Lean** to read its declaration. At completion, review the verification results for the original request.

For a paper, attach the TeX file or PDF and specify the theorem. If it needs Mathlib, prepare the matching version in **Lean environments** or use an existing Lake project.

| What you need | Command |
| --- | --- |
| View projects, browse proofs and replay runs | `tenon-panel --open` |
| Also edit budgets | `tenon-panel --edit-budget --open` |
| Talk to Pilot, configure models, start runs and export results | `tenon-panel --interactive --open` |
| Start a read-only server and return the URL and PID to another agent | `tenon-panel --detach --json` |

Without arguments, `tenon-panel` opens the interactive workspace. With the monitor options above, read-only and budget-only views run separately. Use `tenon desktop --stop` to stop the interactive panel. Supervised proof runs keep running.

## Project language

Tenon uses Simplified Chinese for a Chinese browser locale and English otherwise. Choose another language during setup or in **Settings**. New projects and imports keep the language selected at creation. Changing the interface language leaves existing projects, conversations and Lean source intact. Pilot follows explicit language requests, then the language of your question and recent conversation.

## How the panel works

The [local HTTP service](tenon_panel/server.py) reads project snapshots and events from [Tenon](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/workspace.py). The [browser](tenon_panel/web/model.js) reconstructs the graph and agent activity at the selected time. [Pilot](tenon_panel/web/pilot.js) uses the same project data. The core checks permissions and applies changes.

[Graph explorer](tenon_panel/web/explorer.js) · [Lean library](tenon_panel/web/library.js) · [Literature library](tenon_panel/web/references.js) · [Project management](tenon_panel/web/projects.js) · [Benchmarks](https://github.com/Shealizon/Tenon/tree/main/docs/benchmarks)

<details>
<summary>System dependencies, packaging and tests</summary>

API keys use macOS Keychain or `secret-tool` on Linux. Linux PDF extraction uses Poppler’s `pdftotext`. PDF reports require XeLaTeX, ctex and the Fandol, TeX Gyre Pagella, Latin Modern and XITS Math fonts.

[pyproject.toml](pyproject.toml) defines the commands and static assets. [MANIFEST.in](MANIFEST.in) lists files for the source distribution. Run the Python checks in the environment above.

```sh
python -m pip install build ruff
python -m build
ruff check .
ruff format --check .
python -m unittest discover -s tests
```

The browser tests use Node.js 22+, temporary projects and simulated model responses.

```sh
npm ci
npm run format:check
npm run test:unit
npx playwright install chromium
npm run test:browser
```

</details>

## License

[Tenon Panel](LICENSE) uses MIT. The [core](https://github.com/Shealizon/Tenon/blob/main/LICENSE) uses Apache 2.0. The panel bundles [KaTeX](tenon_panel/web/katex/LICENSE), [KaTeX fonts](tenon_panel/web/katex/fonts/OFL.txt) and [PDF.js](tenon_panel/web/pdfjs/LICENSE).
