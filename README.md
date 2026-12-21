# Tenon Panel

**Tenon Panel 是 [Tenon](https://github.com/Shealizon/Tenon) 多智能体 Lean 证明框架的本地交互面板。** 从讨论题面到交付工程，研究者可以随时与研究助手 Pilot 对话，在证明图上核对引理关系，跟进多个智能体的分工、调度和核验结果。

[仓库合集](https://github.com/stars/Shealizon/lists/tenon) · [在线示例](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) · [让智能体安装](https://github.com/Shealizon/Tenon-Skill) · [手动安装](#手动安装) · [命令与 HTTP API](docs/API.md) · [架构](#架构)

## 在线示例 · 三维挂谷猜想

[从主界面开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1) · [查看证明结果](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) · [追踪一次改线](examples/kakeya/) · [独立 Lean 源码](https://github.com/Shealizon/Kakeya-Lean)

研究者在主界面输入「搜索挂谷猜想的证明情况」，选择三维版本，核对委托并确认运行。回放沿同一条时间轴进入证明图，直到七项结论通过 Lean 核验。顶栏「文献库」按进度显示论文与关联命题，「对话」可回看原始问答。

示例在浏览器中只读运行，无需安装或配置模型。可速览 29 个关键事件，或按编号定位全部 235,160 个项目事件。

## 把这句话发给 Codex

> 请从 https://github.com/Shealizon/Tenon-Skill 安装 `skills/tenon`，检查本机环境。先完成一个不调用模型的 Lean 示例，再让我选择是否安装面板查看结果。

已经在终端启动了证明，也可以直接告诉智能体「帮我打开这个项目的只读面板」。面板读取现有进度，运行可以继续。

## 一条引理影响了哪些结论？

![模拟项目的证明图。选中三角不等式后，右侧显示核验前提、Lean 声明名、证明路线、依赖命题和引用它的结论。](docs/proof-graph.png)

在这个模拟项目中，三角不等式已通过条件核验，还有「和的下界」和「和的上界」两项前提待证。两条分支都依赖「加法保序」，而三角不等式又用于证明反三角不等式。

- **沿依赖找出关键引理。** 证明图用有向无环图（DAG）表示命题之间的关系。选中节点后，分别调整「依赖」和「用于证明」的层数，查看它需要的前提和受它影响的结论。切换到证明树可沿单条分支逐层阅读。
- **从数学陈述追到 Lean 代码。** 打开节点查看证明路线、核验前提和声明，展开定义，沿引用跳到其他声明。在命题库和 Lean 库中按编号、名称或内容搜索。
- **回到改线的那一刻。** 从运行日志定位派工、候选提交、核验、反驳与重规划。拖动时间轴，对照改线前后的子目标，找出保留的引理。复制链接可以在同一服务中重开该时刻和选中的节点。

## 从论文到交付，和 Pilot 一起工作

用 `tenon-panel --interactive --open` 打开交互工作区。下面的请求可以直接发给 Pilot。

| 阶段 | 可以怎样问 | 可以核对什么 |
| --- | --- | --- |
| 准备题面 | 「只形式化附件里的定理 2，列出假设和所需引理，先给我看草案。」 | 在 TeX、PDF 和 Lean 资料中定位原文，核对证明范围、Lean 环境与预算后再启动 |
| 跟进证明 | 「哪个未证引理同时挡住了两条分支？带我看它的依赖。」 | 从回复跳到对应节点，查看 Manager 的拆分、Prover 的试证和 Lean 的核验记录 |
| 调整路线 | 「优先处理这条命题和它的依赖，保留已经通过的引理。」 | 在分层规划项目中确认调度建议，跟踪请求何时由 Manager 接收和应用 |
| 检查资源 | 「现在主要在等模型响应，还是在等 Lean 核验？」 | 对照队列、并发和运行报告，分别调整模型与 Lean 并发上限、角色模型和预算 |
| 核对交付 | 「按原始清单逐项列出已证明、已反驳和仍受阻的结论。」 | 打开核验详情，检查每项对应的声明与证据，导出报告或已验收工程 |

**比较两次运行。** 在项目列表选择「对比项目」，可并排查看验收结果、受阻与重规划次数、运行时长、模型占用率、缓存命中率、Token、API 预估费用和 Lean 排队时间。面板会提示题面、环境的差异及计量缺失。

核心仓库另有[与 Archon、LeanFlow 等框架的对比实验](https://github.com/Shealizon/Tenon/tree/main/docs/benchmarks)，可查阅测试范围、预算与逐次结果。

**复用已核验成果。** 把已有成果作为下一项研究的背景工程，或用 Curator 整理声明和依赖，核验后保存为带版本的 Lean 预设。阶段报告可导出为 TeX 或 PDF，完成整体验收后可打包 Lean 工程。

## 手动安装

在 macOS 或 Linux 上使用 Python 3.9 及以上版本。若已有 Tenon 0.18.x，激活它所在的虚拟环境，下载本仓库后在仓库目录运行 `python -m pip install .` 即可。

从零安装时，将两个仓库放到同一目录，安装到同一个虚拟环境。

```sh
git clone https://github.com/Shealizon/Tenon.git
git clone --single-branch https://github.com/Shealizon/Tenon-Panel.git
cd Tenon-Panel
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Tenon .
tenon-panel --open
```

默认以只读模式打开，服务监听 `127.0.0.1` 并自动选择端口。面板和核心从同一个 `TENON_HOME` 加载项目。使用 `--home` 切换目录，`--run` 打开指定运行。`tenon monitor` 与 `tenon-panel` 使用相同的选项。

| 使用场景 | 命令 |
| --- | --- |
| 查看已有项目、搜索声明和回放 | `tenon-panel --open` |
| 查看项目并调整运行预算 | `tenon-panel --edit-budget --open` |
| 使用 Pilot、新建项目、管理模型、控制运行和导出 | `tenon-panel --interactive --open` |
| 让智能体在后台启动只读服务并取得地址与进程号 | `tenon-panel --detach --json` |

### 第一次打开时没有项目

安装好 [Elan](https://github.com/leanprover/elan) 后，可以在临时目录准备一个暂停的示例。创建工程需要 Lean 和 Lake，下面的命令不会启动自动证明。

```sh
elan toolchain install leanprover/lean4:v4.35.0
demo=$(mktemp -d)
tenon start --home "$demo" --system-env basic --owner llm --paused \
  --problem '证明任意自然数 n 满足 n + 0 = n。'
tenon-panel --home "$demo" --interactive --open
```

使用 Pilot 或启动自动证明前，在模型设置中选择已登录的 Codex CLI 或配置 API 连接。API 密钥由 macOS 钥匙串或 Linux 的 `secret-tool` 保存。Linux 上提取 PDF 文本使用 Poppler 的 `pdftotext`。导出 PDF 报告需要 XeLaTeX、ctex 及 Fandol、TeX Gyre Pagella、Latin Modern 和 XITS Math 字体。

## 架构

浏览器从本机服务读取运行快照与事件。前端按回放位置重建证明图和任务状态。Pilot 查询同一项目的命题与资料，项目操作交给核心检查角色权限和当前状态。核心负责任务调度、Lean 核验和交付记录。

| 模块 | 职责 |
| --- | --- |
| [server.py](tenon_panel/server.py) | 提供静态资源和[本机 HTTP 接口](docs/API.md)，按启动模式开放操作 |
| [panel.js](tenon_panel/web/panel.js)、[model.js](tenon_panel/web/model.js)、[flow.js](tenon_panel/web/flow.js) | 将运行事件还原为阶段、命题状态和智能体任务记录 |
| [explorer.js](tenon_panel/web/explorer.js)、[outline.js](tenon_panel/web/outline.js)、[library.js](tenon_panel/web/library.js) | 展示 DAG、证明树、Lean 声明及正反向引用 |
| [pilot.js](tenon_panel/web/pilot.js)、[references.js](tenon_panel/web/references.js)、[projects.js](tenon_panel/web/projects.js) | 管理研究对话、文献引用、项目对比和导出 |
| [核心项目接口](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/workspace.py) | 读取已验收证明，检查操作权限和设置版本，提交项目变更 |

## 构建与测试

[pyproject.toml](pyproject.toml) 声明兼容的核心版本、命令入口和静态资源。[MANIFEST.in](MANIFEST.in) 组织源码包。浏览器直接加载随 wheel 分发的 HTML、CSS 和 JavaScript 模块。

```sh
python -m pip install build ruff
python -m build
ruff check .
ruff format --check .
python -m unittest discover -s tests
```

前端开发使用 Node.js 22 及以上版本。[package-lock.json](package-lock.json) 锁定 Playwright 和 Prettier 版本。浏览器测试使用临时项目和模拟模型响应。

```sh
npm ci
npm run format:check
npm run test:unit
npx playwright install chromium
npm run test:browser
```

## 许可证

面板代码采用 [MIT 许可证](LICENSE)。核心 [Tenon](https://github.com/Shealizon/Tenon/blob/main/LICENSE) 采用 Apache License 2.0。

公式排版使用 [KaTeX 0.19.1](tenon_panel/web/katex/LICENSE) 与 [KaTeX 字体](tenon_panel/web/katex/fonts/OFL.txt)，文献阅读使用 [PDF.js 6.5.438](tenon_panel/web/pdfjs/LICENSE)。这些资源随面板在本机提供。
