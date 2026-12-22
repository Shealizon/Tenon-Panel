# Tenon Panel

[简体中文](README.zh-CN.md) · [Watch the Kakeya proof](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) · [First launch](#first-launch) · [Installation](#manual-installation) · [HTTP API in Chinese](docs/API.md) · [Tenon repositories](https://github.com/stars/Shealizon/lists/tenon)

**Tenon Panel is the local interface for [Tenon](https://github.com/Shealizon/Tenon), a multi-agent Lean 4 proof framework.** You can go from a conversation about a paper to the Lean declaration for a specific lemma in the same workspace.

- **Work with the agents throughout the proof.** Ask Pilot to find a paper, narrow the scope to one theorem or propose a proof plan. Review the assumptions and budget before starting. During a run, you can add references and ask which goal to prioritize.
- **See why a proof is waiting.** Select a claim in the dependency graph to see the lemmas it needs, the results that depend on it and the agents working on each branch.
- **Follow a claim into Lean.** Search the claim and Lean libraries, open a definition and trace references in the proof. The literature library connects papers to the claims that use them.
- **Adjust resources while the proof runs.** Compare model activity with the Lean queue. Change concurrency or budgets and review token use, cache hits and estimated API costs.
- **Replay and reuse results.** Move the timeline back to a failed attempt, compare proof routes or share a link to a specific event. Export verified Lean files or use a completed project as the starting point for another proof.

## Explore a real proof

[Start from the first question](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) or [open the graph below](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en). The read-only replay runs in your browser without installing Tenon or connecting a model.

[![The Hausdorff dimension theorem depends on two ball-cover estimates. The side panel shows the theorem and proof plan.](docs/proof-graph.png)](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en)

Open the gear menu to switch languages in the Kakeya replay. Your place on the timeline, selected claim and graph focus are preserved.

The [recorded conversation](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=en) and proof plans include English translations. Expand **Original Chinese** on a message or **View original Chinese** on a claim to compare the wording. Lean source stays in its original form.

Suppose the Hausdorff dimension were less than 3. Pick an exponent $s$ between that dimension and 3. **L04** gives arbitrarily fine finite ball covers with $\sum_i r_i^s < 1$. **L05** proves that every sufficiently fine finite ball cover satisfies $\sum_i r_i^s \ge 1$. Select either node to follow its proof.

The [replay guide](examples/kakeya/) also shows how the agents handled a refuted lemma and kept two useful results. You can build the [standalone Lean project](https://github.com/Shealizon/Kakeya-Lean) separately.

## First launch

[Download Tenon Desktop 0.21.0 for Apple silicon](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.21.0) or [build it from source](docs/Desktop.md). Unzip the archive and open **Tenon.app** to start setup in your browser. The macOS build is ad hoc signed and has not been notarized by Apple.

1. **Environment.** Check Tenon Core, Elan, Lean, Lake and Codex. Install missing components and verify a small proof locally. API users can skip Codex. Add Mathlib when a project needs it.
2. **Account.** Reuse a Codex sign-in, authorize ChatGPT in your browser or enter an OpenAI-compatible API endpoint and key.
3. **Preferences.** The first run recommends a model from the list available to your account. Start with Economy, Balanced or Performance. Adjust reasoning effort, model and Lean parallelism, and the request limit per project.

Home suggests up to four questions based on the state of your projects. Selecting a question sends it to Pilot. **Formalize a paper…** fills the composer so you can attach a paper first. Generating suggestions uses no model requests.

Ask Pilot to explain a blocker, find a verified lemma or summarize this week’s work. Follow a source in the answer to the corresponding project or proof node. **Recent projects** opens your workspaces.

### Import examples

When you finish setup in a new workspace, Lean builds five examples in the language you selected. Open **Examples** beside **Recent projects** to explore the collection. Trace the proof of commutativity, inspect a counterexample to “Is every prime odd?”, resume a proof about an even product, or study infinite descent and the replacement of a false lemma.

Importing uses no model requests. Resuming a paused proof uses your configured model. The [Examples collection](docs/Collections.md#import-examples) contains ordinary projects. You can rename, move, star, export or delete them. Use **Settings → General → Import example projects** to add them to an existing workspace.

## Organize projects

Open **Projects → Collections** to [create a folder](docs/Collections.md) and describe its research topic. Expand a folder or select it to move or archive a whole group. Search narrows the selection to matching projects. Projects without a folder appear under **Unassigned**. For a new task, accept the suggested folder or choose your own. You can also ask Pilot to “Group my projects by research topic” and review the changes before applying them.

Hover over a project to see its full title, collection, star, run mode, status and time. The status gives way to **Star**, **Archive** and **More**.

The project menu and both archives show a list to review before permanent deletion. After confirmation, Tenon removes the records from the list and clears local files in the background. Collapse the progress indicator to keep working. Failed jobs can be retried. Pending cleanup resumes automatically after a restart. Running projects, external originals and shared papers stay in place.

## Check the results

**Delivery** shows the run status, Lean verification and the Owner’s note separately. Open **Axiom audit** to inspect the transitive axiom dependencies of proofs and refutations. You can trace custom axioms and `sorryAx`, then export the report as JSON. The audit reads local verification records. See the [HTTP requests](docs/Collections.md#project-operations) for agent access.

If the Owner could not generate a note, **Retry note** uses the project’s model budget to write it. The verified proof and graph stay intact.

## Ask your agent to install the panel

If you use Codex or another agent with local terminal access, send it this request.

> Install skills/tenon from https://github.com/Shealizon/Tenon-Skill. Run the local Lean demo without calling a model. Then install Tenon Panel and open that same proof in read-only mode.

Already running Tenon? Ask your agent to open the current project. The panel can join a running proof without restarting it.

## Manual installation

Use macOS or Linux with Git, Python 3.9+ and [Elan](https://github.com/leanprover/elan). If you already have Tenon 0.21.0, activate its environment and run `python -m pip install .` in the downloaded `Tenon-Panel` directory. Otherwise, install both packages together.

```sh
git clone https://github.com/Shealizon/Tenon.git
git clone --single-branch https://github.com/Shealizon/Tenon-Panel.git
cd Tenon-Panel
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Tenon .
elan toolchain install leanprover/lean4:v4.35.0
tenon-panel --interactive --open
```

Keep the terminal open while you use the panel. Press Ctrl+C to stop the web service. Proof runs are managed separately by Tenon.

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

The server listens on `127.0.0.1` and chooses a port automatically. `tenon monitor` accepts the same options. Use the same `TENON_HOME` or `--home` as the core and pass `--run` to select a specific project.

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
