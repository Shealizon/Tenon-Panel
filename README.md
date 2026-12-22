# Tenon Panel

[简体中文](README.zh-CN.md) · [Watch the Kakeya proof](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) · [Installation](#manual-installation) · [HTTP API](docs/API.md) · [Tenon repositories](https://github.com/stars/Shealizon/lists/tenon)

**Tenon Panel is the local interface for [Tenon](https://github.com/Shealizon/Tenon), a multi-agent Lean 4 proof framework.** You can go from a conversation about a paper to the Lean declaration for a specific lemma in the same workspace.

- **Work with the agents throughout the proof.** Ask Pilot to find a paper, narrow the scope to one theorem or propose a proof plan. Review the assumptions and budget before starting. During a run, you can add references and ask which goal to prioritize.
- **See why a proof is waiting.** Select a claim in the dependency graph to see the lemmas it needs, the results that depend on it and the agents working on each branch.
- **Follow a claim into Lean.** Search the claim and Lean libraries, open a definition and trace references in the proof. The literature library connects papers to the claims that use them.
- **Adjust resources while the proof runs.** Compare model activity with the Lean queue. Change concurrency or budgets and review token use, cache hits and estimated API costs.
- **Replay and reuse results.** Move the timeline back to a failed attempt, compare proof routes or share a link to a specific event. Export verified Lean files or use a completed project as the starting point for another proof.

## Explore a real proof

[Start from the first question](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) or [open the graph below](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en). The read-only replay runs in your browser without installing Tenon or connecting a model.

[![The Hausdorff dimension theorem depends on two ball-cover estimates. The side panel shows the theorem and proof plan.](docs/proof-graph.png)](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=en)

The panel opens in English. Select **中文** in the header to switch to Chinese and **EN** to switch back. The browser remembers your choice. The replay keeps your event, selected claim and graph focus when you switch.

The [recorded conversation](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=en) and proof plans include English translations. Expand **Original Chinese** on a message or **View original Chinese** on a claim to compare the wording. Lean source stays in its original form.

Suppose the Hausdorff dimension were less than 3. Pick an exponent $s$ between that dimension and 3. **L04** gives arbitrarily fine finite ball covers with $\sum_i r_i^s < 1$. **L05** proves that every sufficiently fine finite ball cover satisfies $\sum_i r_i^s \ge 1$. Select either node to follow its proof.

The [replay guide](examples/kakeya/) also shows how the agents handled a refuted lemma and kept two useful results. You can build the [standalone Lean project](https://github.com/Shealizon/Kakeya-Lean) separately.

## Ask your agent to install the panel

If you use Codex or another agent with local terminal access, send it this request.

> Install skills/tenon from https://github.com/Shealizon/Tenon-Skill. Run the local Lean demo without calling a model. Then install Tenon Panel and open that same proof in read-only mode.

Already running Tenon? Ask your agent to open the current project. The panel can join a running proof without restarting it.

## Manual installation

Use macOS or Linux with Git, Python 3.9+ and [Elan](https://github.com/leanprover/elan). If you already have Tenon 0.18.x, activate its environment and run `python -m pip install .` in the downloaded `Tenon-Panel` directory. Otherwise, install both packages together.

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

Start the interactive panel with `tenon-panel --interactive --open`. Open **Pilot settings** (Pilot 设置).

1. For Codex, sign in through the Codex CLI and select it under **Default model** (默认模型).
2. For an API, open **Model connections → Add connection** (模型连接 → 添加连接). Choose the interface, enter the endpoint, model ID and API key, then save. Select that connection and model under **Default model**. The optional connection test sends a small model request.

## Start your first project

Enter the following question on the home screen.

> Prove that (a + b) + 1 = (b + a) + 1 for all natural numbers a and b. Use basic Lean. Show me the proposed task before starting, with a limit of 20 model requests.

Review the task and select **Confirm and run** (确认并运行) to use the configured model. Open **Claims** (命题库) to inspect an individual goal and **Lean library** (Lean 库) to read its declaration. At completion, review the verification results for the original request.

For a paper, attach the TeX file or PDF and specify the theorem. If it needs Mathlib, prepare the matching version in **Lean environments** (Lean 环境) or use an existing Lake project.

| What you need | Command |
| --- | --- |
| View projects, browse proofs and replay runs | `tenon-panel --open` |
| Also edit budgets | `tenon-panel --edit-budget --open` |
| Talk to Pilot, configure models, start runs and export results | `tenon-panel --interactive --open` |
| Start a read-only server and return the URL and PID to another agent | `tenon-panel --detach --json` |

The server listens on `127.0.0.1` and chooses a port automatically. `tenon monitor` accepts the same options. Use the same `TENON_HOME` or `--home` as the core and pass `--run` to select a specific project.

## Translate a local project

When your browser supports [on-device translation](https://developer.chrome.com/docs/ai/translator-api), select **Translate to English** below a Chinese message, claim or proof step. The browser may download a language pack on first use. The translation appears below the original. Tenon sends no translation request to your model provider.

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
