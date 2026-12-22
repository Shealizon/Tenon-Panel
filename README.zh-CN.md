# Tenon Panel

[English](README.md) · [挂谷猜想在线回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN) · [手动安装](#手动安装) · [HTTP API](docs/API.md) · [Tenon 仓库合集](https://github.com/stars/Shealizon/lists/tenon)

**Tenon Panel 是多 Agent 协作的 Lean 4 证明框架 [Tenon](https://github.com/Shealizon/Tenon/blob/main/README.zh-CN.md) 的本地交互面板。** 你可以从一句话开始，和 Pilot 讨论一篇论文，一直追到某条引理的 Lean 证明。

- **全流程与 Agent 交互**　让 Pilot 查找文献、确定要证明的定理、拟定证明方案。核对假设和预算后确认启动。证明过程中，你可以补充文献、调整优先级，或直接问它目前卡在哪里。
- **直观看清证明关系**　在 DAG 上选中一个命题，可以看到它依赖哪些引理、哪些结论需要它，以及每条分支由哪个 Agent 负责。
- **从数学陈述追到 Lean 源码**　在命题库和 Lean 库中搜索，点开定义，沿着证明里的引用继续往下读。文献库还可以从论文跳到关联命题。
- **随时调整资源**　对照模型的工作情况和 Lean 核验队列，分别调整并发上限与运行预算。查看 Token 用量、缓存命中率和 API 预估费用。
- **回放和复用证明**　拖动时间轴回到某次失败，对比修改前后的证明路线，复制链接分享这一刻。你也可以导出核验通过的 Lean 工程，作为下一项研究的基础。

## 试着看一份完整的证明

你可以[从第一次提问开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN)，也可以[直接打开下图中的证明节点](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=zh-CN)。在线示例只读，打开浏览器就能看，无需安装或配置模型。

[![Hausdorff 维数结论依赖两条球覆盖估计，右侧显示 Lean 声明和证明路线。](docs/proof-graph.png)](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=zh-CN)

面板默认使用英文。点顶栏的「中文」切换为中文，点「EN」切回英文。浏览器会记住你的选择。回放中切换语言时，会保留当前事件、选中的命题和图谱焦点。

打开[原始对话](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=zh-CN)，可以逐条展开英文译文。在图上点开命题，也可以对照它的陈述和证明路线。Lean 源码保持原样。

为什么 Hausdorff 维数不能小于 3？假设它小于 3，在这个维数和 3 之间取一个指数 $s$。根据 **L04**，可以找到任意精细的有限球覆盖，使得 $\sum_i r_i^s < 1$。但 **L05** 证明，尺度足够小时，任何有限球覆盖都满足 $\sum_i r_i^s \ge 1$。点击任一节点，可以继续看这两条引理怎么证。

[回放指南](examples/kakeya/README.zh-CN.md)还展示了 Agent 如何在辅助命题被证伪后，保留两条已有引理并调整路线。你可以单独下载和构建[挂谷 Lean 工程](https://github.com/Shealizon/Kakeya-Lean/blob/main/README.zh-CN.md)。

## 让智能体帮你安装

如果你平时使用 Codex 或其他可以操作本机的智能体，直接把下面这段话发给它。

> 请从 https://github.com/Shealizon/Tenon-Skill 安装 skills/tenon，运行一个不调用模型的本地 Lean 示例。通过后安装 Tenon Panel，用只读模式打开刚才的证明。

如果 Tenon 已经在运行，直接让智能体打开当前项目即可。面板可以在证明过程中接入，无需重新启动证明。

## 手动安装

需要 macOS 或 Linux、Git、Python 3.9 及以上版本和 [Elan](https://github.com/leanprover/elan)。如果已经安装 Tenon 0.18.x，激活原来的虚拟环境，下载面板并在 `Tenon-Panel` 目录运行 `python -m pip install .`。从零开始时直接运行下面的命令。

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

使用面板时保持终端开启。按 Ctrl+C 可以关闭网页服务。证明任务由 Tenon 核心独立管理。

## 配置模型

用 `tenon-panel --interactive --open` 启动交互面板，打开「Pilot 设置」，选择一种连接方式。

1. 使用 Codex 时，先在 Codex CLI 登录，再到「默认模型」里选择相应的连接和模型。
2. 使用 API 时，点击「模型连接 → 添加连接」，选择接口类型，填好地址、模型 ID 和 API Key 并保存。回到「默认模型」，选中刚添加的连接和模型。点击「测试」会发起一次小额模型请求。

## 尝试自动证明

在主界面输入下面这段话。

> 证明对任意自然数 a、b，都有 (a + b) + 1 = (b + a) + 1。使用基础 Lean 环境，模型请求上限设为 20 次。先让我看一下委托内容。

核对委托后，点击「确认并运行」开始调用模型。打开「命题库」查看目标，打开「Lean 库」阅读对应声明。结束后，在核验详情中逐项对照最初的委托。

如果你要证明的是论文中的定理，可以附上 TeX 或 PDF 并告诉 Pilot 定理编号。需要 Mathlib 时，先在「Lean 环境」准备相应版本，或选择已有 Lake 工程。

| 你想做的事 | 命令 |
| --- | --- |
| 查看项目、阅读证明和回放 | `tenon-panel --open` |
| 查看项目并调整预算 | `tenon-panel --edit-budget --open` |
| 与 Pilot 对话、配置模型、启动证明和导出结果 | `tenon-panel --interactive --open` |
| 让智能体在后台启动只读服务，取得地址和进程号 | `tenon-panel --detach --json` |

服务监听 `127.0.0.1`，自动选择端口。`tenon monitor` 使用相同的参数。面板和核心使用同一个 `TENON_HOME` 或 `--home`，可以用 `--run` 指定项目。

## 翻译本地项目

浏览器支持[设备端翻译](https://developer.chrome.com/docs/ai/translator-api)时，点击中文消息、命题或证明步骤下方的「翻译为英文」，即可在原文下方查看译文。首次使用时浏览器可能会下载语言包。翻译在本机完成，不调用项目配置的模型。

## 基本架构

[本机 HTTP 服务](tenon_panel/server.py)从 [Tenon 核心](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/workspace.py)读取项目快照和事件。[浏览器](tenon_panel/web/model.js)按所选时刻还原证明图和 Agent 的工作状态。[Pilot](tenon_panel/web/pilot.js)读取同一份项目数据，核心检查权限并执行变更。

[证明图](tenon_panel/web/explorer.js) · [Lean 库](tenon_panel/web/library.js) · [文献库](tenon_panel/web/references.js) · [项目管理](tenon_panel/web/projects.js) · [对比实验](https://github.com/Shealizon/Tenon/blob/main/docs/benchmarks/README.zh-CN.md)

<details>
<summary>系统依赖、构建与测试</summary>

API 密钥由 macOS 钥匙串或 Linux 的 `secret-tool` 保存。Linux 提取 PDF 文字使用 Poppler 的 `pdftotext`。导出 PDF 报告需要 XeLaTeX、ctex 及 Fandol、TeX Gyre Pagella、Latin Modern 和 XITS Math 字体。

[pyproject.toml](pyproject.toml) 定义命令入口与静态资源。[MANIFEST.in](MANIFEST.in) 列出源码包文件。在安装面板的环境里运行 Python 测试。

```sh
python -m pip install build ruff
python -m build
ruff check .
ruff format --check .
python -m unittest discover -s tests
```

浏览器测试使用 Node.js 22 及以上版本、临时项目和模拟模型响应。

```sh
npm ci
npm run format:check
npm run test:unit
npx playwright install chromium
npm run test:browser
```

</details>

## 许可证

[面板](LICENSE)采用 MIT，[核心](https://github.com/Shealizon/Tenon/blob/main/LICENSE)采用 Apache 2.0。面板随包提供 [KaTeX](tenon_panel/web/katex/LICENSE)、[KaTeX 字体](tenon_panel/web/katex/fonts/OFL.txt)和 [PDF.js](tenon_panel/web/pdfjs/LICENSE)。
