# 安装 Tenon 0.23.1

[English](Install.md) · [构建 Mac 应用](Desktop.zh-CN.md)

配套构建会生成两个 Python wheel，并可选生成 Windows 套件。Mac 应用、Homebrew 本地安装源和智能体 Skill 单独分发。选一种方式即可。交互面板按 `TENON_HOME` 或 `--home` 指定的工作区复用。未设置 `XDG_STATE_HOME` 时，默认工作区是 `~/.local/state/tenon`。

## 获取 0.23.1

[下载 Windows 套件、Apple 芯片 Mac 应用或离线安装包](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.23.1)。升级前请暂停运行、关闭旧面板并备份工作区。保留原版本，以便需要时恢复。

**通过 PyPI 安装。** 在新建并激活的 Python 虚拟环境中运行以下命令。它会同时安装[面板](https://pypi.org/project/tenon-panel/0.23.1/)和[内核](https://pypi.org/project/tenon-lean/0.23.1/)。仅使用命令行时可单独安装 `tenon-lean==0.23.1`。

```sh
python -m pip install "tenon-panel[core]==0.23.1"
tenon-panel
```

首次核验证明需要 Lean 4。请在设置中检查环境。下载缺少的工具链或 Mathlib 需要联网。

## Apple 芯片 Mac

下载 `Tenon-0.23.1-macOS-arm64.zip`，用 `shasum -a 256 Tenon-0.23.1-macOS-arm64.zip` 核对发行页 `SHA256SUMS` 中的值。用访达解压以保留可执行权限和符号链接。本次应用使用临时签名，未经 Apple 公证。如果系统阻止打开，建议使用上面的 Python 安装方式，或使用本页的离线安装包。保留 macOS 的安全设置。

## Windows

在 Windows 10/11 x64 上安装 64 位 Python 3.12 或更新版本。完整解压 Windows 包后双击 **Start.cmd**。两份本地 wheel 会装入单独的用户环境。[Windows 验收与升级说明](Windows.md)

## 让智能体安装

把解压目录交给 Codex 等能操作本机的智能体，请它用 Python 3.9 或更高版本运行 `Tenon-Skill/skills/tenon/scripts/bootstrap.py open`。它会复用匹配的安装或安装随附的包。账号登录在面板里完成。

## 使用 uv

安装 [uv](https://docs.astral.sh/uv/getting-started/installation/) 并准备好兼容的 Python 后，在解压目录中校验并启动。离线选项用于安装核心与面板。首次配置缺少的 Lean 等组件仍需下载。

```sh
(cd wheels && shasum -a 256 -c SHA256SUMS)
uvx --offline --no-index --find-links ./wheels tenon-panel@0.23.1
```

这条命令只安装面板。即使没有 Tenon Core，也可以启动面板并离线浏览只读示例。需要完整 CLI 时，再显式提供下面的 `tenon-lean` 核心包。

长期使用建议安装到独立环境。以下命令会显式加入核心包，同时提供 `tenon`、`tenon-panel` 和 `tenon-desktop`。若终端找不到命令，运行 `uv tool dir --bin` 查看工具目录。

```sh
uv tool install --offline --no-index --find-links ./wheels --with-executables-from tenon-lean==0.23.1 tenon-panel==0.23.1
tenon
```

只安装面板并浏览内置示例时，可以运行 `uvx tenon-panel@0.23.1`。安装完整环境时使用上面的双包命令。

## 使用 Homebrew

此方式需要另附的 `homebrew-local/` 目录。Homebrew 会管理所需的 Python。在解压目录查看配方，添加本地安装源，再安装。

```sh
cat homebrew-local/Formula/tenon.rb
brew tap shealizon/tenon-local "$PWD/homebrew-local"
brew install shealizon/tenon-local/tenon
tenon
```

如果 Homebrew 要求确认信任，请核对配方后按终端提示操作。0.23.1 通过 GitHub 和 PyPI 分发，此次发行包不含 Homebrew 安装源。使用本地安装源期间，请保留原目录。

## 重开、关闭与升级

首次启动的进程负责运行面板。再次打开时会复用同一个本机地址。关闭浏览器标签页后服务仍在。Mac 菜单中的「退出 Tenon」会关闭由桌面应用启动的服务。从终端独立启动的面板继续运行。

| 操作 | 命令 |
| --- | --- |
| 打开交互面板 | `tenon` |
| 后台启动并返回地址 | `tenon desktop --detach --no-browser --json` |
| 查看地址与版本 | `tenon desktop --status --json` |
| 关闭交互面板 | `tenon desktop --stop` |
| 只读查看项目 | `tenon monitor --open` |

升级前请关闭交互面板，再使用新版本的安装命令。卸载时根据安装方式运行 `uv tool uninstall tenon-panel` 或 `brew uninstall shealizon/tenon-local/tenon`。工作区中的项目会保留。

## 构建 Python 包

将同版本的两个源码仓库放在同一父目录下，准备包含 Python 3.9 及以上版本、build、wheel 和 setuptools 77.0.3 及以上版本的环境。在 Tenon-Panel 目录运行下列命令，使用新的输出目录。

```sh
python scripts/build_packages.py --windows --output dist/0.23.1
uvx twine check --strict dist/0.23.1/wheels/*.whl dist/0.23.1/sdist/*.tar.gz
```

构建会写入校验清单，不会上传文件。发布时应使用同一批 wheel 文件来锁定 Skill 版本并生成 Homebrew 配方。
