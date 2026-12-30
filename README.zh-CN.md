# Tenon Panel

**服务器分支** · [部署个人 HTTPS 登录页](server/README.md)，面板仍仅监听本机，注册暂未开放。

[English](README.md) · [挂谷猜想在线回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN) · [第一次打开](#第一次打开) · [安装](#安装) · [HTTP API](docs/API.md) · [Tenon 仓库合集](https://github.com/stars/Shealizon/lists/tenon)

**Tenon Panel 是多 Agent 协作的 Lean 4 证明框架 [Tenon](https://github.com/Shealizon/Tenon/blob/main/README.zh-CN.md) 的本地交互面板。** 你可以从一句话开始，和 Pilot 讨论一篇论文，一直追到某条引理的 Lean 证明。

- **全流程与 Agent 交互**　让 Pilot 查找文献、确定要证明的定理、拟定证明方案。核对假设和预算后确认启动。证明过程中，你可以补充文献、调整优先级，或直接问它目前卡在哪里。
- **直观看清证明关系**　在 DAG 上选中一个命题，可以看到它依赖哪些引理、哪些结论需要它，以及每条分支由哪个 Agent 负责。
- **从数学陈述追到 Lean 源码**　在命题库和 Lean 库中搜索，点开定义，沿着证明里的引用继续往下读。文献库还可以从论文跳到关联命题。
- **随时调整资源**　对照模型的工作情况和 Lean 核验队列，分别调整并发上限与运行预算。查看 Token 用量、缓存命中率和 API 预估费用。
- **回放和复用证明**　拖动时间轴回到某次失败，对比修改前后的证明路线，复制链接分享这一刻。你也可以导出核验通过的 Lean 工程，作为下一项研究的基础。

## 0.23.1 主要变化

- Mac 用户可在**设置 → 证明运行 → 本机共享资源**查看运行数和排队数，设置最多 16 个并发模型请求。资源紧张时面板会显示临时上限及原因。
- 首页可从最多十个检索结果中逐篇查看文献、打开原始 PDF、选择版本，并在后台创建项目。
- 窄屏使用两行顶栏和可下拉关闭的底部面板。项目分组、目标详情和报告预览也已更新。
- 助手不可用时可直接填写反馈。提交前核对正文和附件，未收到确认时可以保留草稿再试。

请使用配套的 0.23.1 内核。从源码生成两个 wheel 和 Windows 套件的方法见[安装说明](docs/Install.zh-CN.md)。

## 安装

[下载 Windows 套件、Apple 芯片 Mac 应用或离线安装包](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.23.1)。升级前请暂停运行、关闭旧面板并备份工作区。保留原版本，以便需要时恢复。

**通过 PyPI 安装。** 在新建并激活的 Python 虚拟环境中运行以下命令。它会同时安装[面板](https://pypi.org/project/tenon-panel/0.23.1/)和[内核](https://pypi.org/project/tenon-lean/0.23.1/)。仅使用命令行时可单独安装 `tenon-lean==0.23.1`。

```sh
python -m pip install "tenon-panel[core]==0.23.1"
tenon-panel
```

首次核验证明需要 Lean 4。请在设置中检查环境。下载缺少的工具链或 Mathlib 需要联网。

**使用 Codex。** 也可以把下面这句话发给其他能使用本机终端的智能体。

> 请用 [Tenon Skill](https://github.com/Shealizon/Tenon-Skill) 安装 Tenon 并打开本地面板。先用一个小例子检查 Lean，暂不调用模型。

**Windows 原生版。** 完整解压后双击 **Start.cmd** 启动，双击 **Check.cmd** 在临时工作区检查运行环境和凭据。详见 [Windows 安装与验收](docs/Windows.md)。

**使用 Apple 芯片的 Mac。** 双击 **Tenon.app**。在菜单栏的 Tenon 图标下可以打开工作区、复制地址或退出。再次双击会打开同一工作区。本地版本使用临时签名，未经 Apple 公证。[从源码构建](docs/Desktop.zh-CN.md)

**在 macOS 或 Linux 上使用 uv。** 已安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 时，在解压后的 **0.23.1** 目录运行下面这条命令即可启动。

```sh
uvx --offline --no-index --find-links ./wheels tenon-panel@0.23.1
```

这条命令只安装面板。即使不安装 Tenon Core，也可以打开初始设置并离线浏览内置只读示例。需要完整 CLI 时，再显式使用下面的核心包选项。

可在向导中安装配套 Core，或使用[离线安装与缓存管理](docs/Desktop.zh-CN.md)说明。

<details>
<summary>长期使用、Homebrew 和源码安装</summary>

在同一目录运行以下命令，将核心与面板安装到同一个隔离环境。确保 uv 工具目录已加入 PATH。

```sh
uv tool install --offline --no-index --find-links ./wheels --with-executables-from tenon-lean==0.23.1 tenon-panel==0.23.1
tenon
```

如果解压目录中另附 Homebrew 本地 tap，可用它同时安装核心与面板。按终端提示确认来源。升级方法见[安装说明](docs/Install.zh-CN.md)。

```sh
brew tap shealizon/tenon-local "$PWD/homebrew-local"
brew install shealizon/tenon-local/tenon
tenon
```

从源码安装时，把同一版本的 **Tenon** 和 **Tenon-Panel** 放在同一父目录下。在 **Tenon-Panel** 目录使用 Python 3.9 或更高版本运行以下命令。

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Tenon .
tenon
```

</details>

## 试着看一份完整的证明

你可以[从第一次提问开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN)，也可以[直接打开下图中的证明节点](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=zh-CN)。在线示例只读，打开浏览器就能看，无需安装或配置模型。

[![Hausdorff 维数结论依赖两条球覆盖估计，右侧显示 Lean 声明和证明路线。](docs/proof-graph.png)](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1&lang=zh-CN)

在挂谷网页回放里，从右上角的齿轮切换语言。切换时保留当前事件、命题和图谱焦点。

打开[原始对话](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=zh-CN)，可以逐条展开英文译文。在图上点开命题，也可以对照它的陈述和证明路线。Lean 源码保持原样。

为什么 Hausdorff 维数不能小于 3？假设它小于 3，在这个维数和 3 之间取一个指数 $s$。根据 **L04**，可以找到任意精细的有限球覆盖，使得 $\sum_i r_i^s < 1$。但 **L05** 证明，尺度足够小时，任何有限球覆盖都满足 $\sum_i r_i^s \ge 1$。点击任一节点，可以继续看这两条引理怎么证。

[回放指南](examples/kakeya/README.zh-CN.md)还展示了 Agent 如何在辅助命题被证伪后，保留两条已有引理并调整路线。你可以单独下载和构建[挂谷 Lean 工程](https://github.com/Shealizon/Kakeya-Lean/blob/main/README.zh-CN.md)。

## 第一次打开

面板服务运行在本机，界面在默认浏览器打开。关闭标签页后，再次启动即可回到同一工作区。也可以用 `tenon desktop --status` 查询地址。重复启动会复用原有服务。

1. **准备环境。** 面板检查 Tenon 核心、Elan、Lean、Lake 和 Codex。点击安装缺少的组件，随后在本机核验一个小证明。使用 API 时可跳过 Codex。需要 Mathlib 时再添加。
2. **连接账号。** 在 Tenon 中通过浏览器或设备码登录 ChatGPT。Tenon 与 Codex App 分开保存对话。也可以填写兼容 OpenAI 的 API 地址和密钥。
3. **设置运行偏好。** 首次配置时，面板从当前连接提供的模型中推荐可用选项。选择节省、均衡或高性能，按需调整推理强度、模型并发、Lean 并发与请求上限。

首页根据项目进展在本机生成最多四条问题，不消耗模型额度。点击问题直接发给 Pilot。「帮我形式化这篇论文…」只填入输入框，方便先上传论文。

可以让 Pilot 分析受阻原因、查找已核验的引理或总结本周进展。点击回答中的来源可跳到对应项目或证明节点。点击「最近项目」中的项目名可打开工作区。

### 导入示例

首页「示例项目」提供五个只读示例，无需安装 Lean。选择导入后，Lean 会在本机核验所选项目，此后首页入口直接打开该项目集。你可以跟读加法交换律的证明，查看「所有素数都是奇数吗？」的反例，继续证明连续自然数的积是偶数，或研究 √2 的无理性和错误引理的改线过程。

导入过程不调用模型。继续运行暂停的证明会使用配置的模型。[示例项目集](docs/Collections.zh-CN.md#导入示例)中的项目可以重命名、移动、收藏、导出或删除。可在「设置 → 通用 → 示例项目」浏览只读示例或继续导入。

## 管理项目

在「项目 → 项目集」中[新建文件夹](docs/Collections.zh-CN.md)，用描述说明研究范围。文件夹可折叠，勾选后可整组移动或归档。搜索时只选中符合条件的项目。没有归属的项目列在「未归类」下。新建委托时可接受推荐归属或自行选择。你也可以让 Pilot「按研究方向整理项目集」，核对分组后再确认。

悬停时，详情卡片会显示完整标题、项目集归属、收藏情况、运行模式、状态和时间。项目行右侧的状态会切换为「收藏」「归档」「更多」三个操作。

永久删除项目或清空项目、对话归档前，面板会列出影响范围。确认后，项目或对话先移出列表，文件在后台清理。进度可收起，失败可重试，重启后自动继续。运行中的项目、外部原件和共享文献会保留。

## 核对交付结果

「交付」分别显示运行状态、Lean 核验结果和交付说明。「公理审计」会读取本机核验记录，列出证明和反证传递依赖的公理。你可以追踪自定义公理和 `sorryAx` 的来源，导出 JSON 报告。

Owner 未能生成说明时，可以点击「重新生成说明」。这一步使用项目的模型预算，保留已核验的证明和证明图。

## 配置模型

在「设置 → 账号与模型」中登录、配置 API 和选择模型。「Pilot」管理对话和操作权限，「证明运行」设置新委托的并行度和请求上限，「本机环境」检查依赖。已有项目沿用自己的配置。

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

直接运行 `tenon-panel` 打开交互工作区。上表中的只读模式和仅可编辑预算的模式各自独立运行。用 `tenon desktop --stop` 退出交互面板，独立托管的证明任务会继续运行。

## 项目语言

首次启动跟随浏览器首选语言。中文浏览器使用简体中文，其他语言使用英文。可以在初始配置或「设置」中切换语言。新建或导入的项目保存当时的语言。切换界面语言会保留已有项目、对话和 Lean 源码。Pilot 优先遵循用户明确指定的语言，其次参考当前问题和最近的对话。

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
