# Tenon Panel

**Tenon Panel 是 [Tenon](https://github.com/Shealizon/Tenon) 的本地证明工作区。** 从题面选中一条结论，沿证明图找到它依赖的引理，打开 Lean 声明查看证明代码。拖动时间轴，可以回到这条引理被提出、改写或核验的时刻。

![绝对值不等式示例。左侧为证明依赖图，右侧为三角不等式的核验前提、声明名和证明路线。](docs/proof-graph.png)

*模拟项目「绝对值不等式」中，三角不等式已通过条件核验。点开右侧的「和的下界」或「和的上界」，可以看到两条分支都用到了「加法保序」。*

## 从命题追到代码

- **看清依赖。** 在证明图和证明树之间切换。选中命题后，分别调整「依赖」和「用于证明」的展开层数，查看它需要哪些前提，以及哪些结论会受它影响。
- **核对 Lean 实现。** 从命题跳到声明、定义和引用位置。按名称或正文搜索，在工程成果、直接依赖和完整声明列表之间切换。
- **回放一次决策。** 从运行日志找到派工、交接和核验记录，回到路线变更前后比较两组子目标。复制当前页面链接，可在同一服务中重新打开该时刻和选中的命题。

## 从题面到交付

1. **确定范围。** 与 Pilot 讨论题面，引用文献片段，导入 TeX、PDF 或 Lean 文件。确认交付清单后，选择基础 Lean 环境、已有 Lake 工程或版本化预设。
2. **管理运行。** 查看角色分工、队列和模型用量，分别调整模型与 Lean 的并发上限，设置预算，处理待确认事项，暂停或恢复项目。
3. **逐项验收。** 对照原始委托查看证明或反驳及其核验依据，导出证明工程、TeX 源码或 PDF 报告。

## 安装

在 macOS 或 Linux 上使用 Python 3.9 及以上版本。将两个仓库克隆到同一目录，安装到同一个虚拟环境。

```sh
git clone https://github.com/Shealizon/Tenon.git
git clone https://github.com/Shealizon/Tenon-Panel.git
cd Tenon-Panel
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Tenon .
tenon-panel --open
```

默认以只读模式打开，服务监听 `127.0.0.1` 并自动选择端口。已有项目会从与核心相同的 `TENON_HOME` 目录加载。使用 `--home` 可切换目录，`--run` 可直接打开指定运行。

| 使用场景 | 命令 |
| --- | --- |
| 查看项目、搜索声明和回放 | `tenon-panel --open` |
| 查看项目并调整运行预算 | `tenon-panel --edit-budget --open` |
| 新建项目、配置模型、控制运行和导出 | `tenon-panel --interactive --open` |
| 在后台启动并输出地址和进程号 | `tenon-panel --detach --json` |

`tenon monitor` 与 `tenon-panel` 使用相同的选项。首次运行可以用下列命令在独立目录准备一个暂停的示例项目，再在浏览器中查看它。创建项目需要 Lean 和 Lake，示例使用 Lean 4.35.0。

```sh
demo=$(mktemp -d)
tenon start --home "$demo" --system-env basic --paused \
  --problem '证明任意自然数 n 满足 n + 0 = n。'
tenon-panel --home "$demo" --interactive --open
```

启动自动证明前，在模型设置中选择已登录的 Codex CLI 或配置 API 连接。API 密钥由 macOS 钥匙串或 Linux 的 `secret-tool` 保存。Linux 上的 PDF 文本提取使用 Poppler 的 `pdftotext`。导出 PDF 报告需要 XeLaTeX、ctex 及 Fandol、TeX Gyre Pagella、Latin Modern 和 XITS Math 字体。

## 架构

浏览器通过同源 HTTP 接口访问本机服务。核心负责项目状态、角色授权、任务执行和 Lean 核验。终端和面板共享同一份运行记录，切换界面时可以从原进度继续。

| 模块 | 职责 |
| --- | --- |
| [server.py](tenon_panel/server.py) | 提供静态文件和 JSON 接口，按启动模式开放操作，调用核心的项目接口 |
| [panel.js](tenon_panel/web/panel.js)、[model.js](tenon_panel/web/model.js) | 读取运行快照和后续事件，按回放位置重建视图 |
| [entities.js](tenon_panel/web/entities.js)、[library.js](tenon_panel/web/library.js) | 给项目、命题和声明分配稳定编号，连接证明树与代码索引 |
| [pilot.js](tenon_panel/web/pilot.js)、[references.js](tenon_panel/web/references.js) | 管理讨论、项目草稿、资料和引用 |
| [核心项目接口](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/workspace.py) | 读取已验收的证明，检查操作权限和设置版本，提交项目变更 |

## 构建与测试

[pyproject.toml](pyproject.toml) 声明兼容的核心版本、命令入口和静态资源。[MANIFEST.in](MANIFEST.in) 将测试、脚本和 Node 依赖清单加入源码包。浏览器直接加载随 wheel 分发的 HTML、CSS 和 JavaScript 模块。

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
