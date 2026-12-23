# 构建 Tenon 桌面应用

[English](Desktop.md)

Tenon 桌面版 0.22.0 内置面板、Python、Tenon 核心安装包和五个 Lean 示例模板。配置向导会通过 `app/core.json` 核对核心安装包，安装后可在本机复用。

## 打开与退出

在 Mac 上双击 **Tenon.app**，默认浏览器会打开本机面板。首次使用请按页面提示完成配置。菜单栏的 Tenon 图标显示当前状态和本机地址。

- **打开面板** 或再次双击应用，回到同一工作区。关闭浏览器标签页后仍可重新打开。
- **复制地址** 可将链接粘贴到其他浏览器或聊天窗口。地址只在这台 Mac 上有效。
- **退出 Tenon** 会关闭由当前应用启动的面板，独立运行的证明会继续。若应用复用了命令行启动的面板，退出后原服务仍保持运行。

## 在目标机器上构建

使用 Arm64 或 x86-64 主机，准备 C 编译器、系统 CA 证书和 uv 管理的独立 CPython。macOS 需安装 Xcode 命令行工具。将版本匹配的 [Tenon](https://github.com/Shealizon/Tenon) 和 [Tenon-Panel](https://github.com/Shealizon/Tenon-Panel) 放在同一父目录下，进入 Tenon-Panel 执行以下命令。

```sh
uv python install 3.12
uv venv --managed-python --python 3.12 .desktop-build
uv pip install --python .desktop-build/bin/python build wheel 'setuptools>=77.0.3'
.desktop-build/bin/python -I -B scripts/build_desktop.py --output dist
```

用 `--core 路径` 指定其他核心源码目录。如果构建工具装在另一个环境中，用 `--builder 路径` 指向其 Python 解释器。应用自带的解释器取自运行脚本的 Python。两个 wheel 均在临时目录中离线构建。重新构建同一版本时，请选择新的输出目录。

macOS 打开 `dist/Tenon.app`，Linux 运行 `dist/Tenon/Tenon`。如需在终端启动或查询服务，macOS 可用以下命令。Linux 将第一行替换为 `app=dist/Tenon/Tenon`。默认工作区只需启动一次，其他工作区可通过 `--home` 指定。

```sh
app=dist/Tenon.app/Contents/MacOS/Tenon
"$app" --detach --no-browser
"$app" --status --json
```

从终端复制显示的地址，在本机浏览器打开。运行 `"$app" --stop` 关闭此工作区的面板。

## 验证移动后的应用

每次构建都会检查 wheel 的内容、扫描本机路径和凭据，并在两个临时用户目录中启动应用。测试覆盖工具缺失时的初次打开、临时浏览、离线安装核心、示例目录、系统 CA 证书和 CLI 子进程。测试使用本地 Codex 替身，无需模型账号。macOS 还会在无界面环境下检查菜单栏操作、重复启动、地址复制、跨入口复用和启动失败后的重试。

macOS 使用本地临时签名。归档时需保留解释器的相对软链接和执行权限。可以用以下命令在新位置解压并重新验证。

```sh
ditto -c -k --norsrc --noextattr --keepParent 'dist/Tenon.app' dist/Tenon.zip
ditto -x -k dist/Tenon.zip dist/unpacked
codesign --verify --deep --strict 'dist/unpacked/Tenon.app'
.desktop-build/bin/python -I -B tests/check_desktop.py 'dist/unpacked/Tenon.app'
```

Linux 版的启动器和 `Resources` 目录需放在一起。

```sh
tar -C dist -czf dist/Tenon.tar.gz Tenon
mkdir dist/unpacked
tar -xf dist/Tenon.tar.gz -C dist/unpacked
.desktop-build/bin/python -I -B tests/check_desktop.py dist/unpacked/Tenon
```

核心、面板和 Python 的许可证位于 `Resources/Licenses`。KaTeX、字体和 PDF.js 的许可证随网页资源存放。

配置页使用 [Lean 标志](https://lean-lang.org/logos/)、[Lean 社区标志](https://leanprover-community.github.io/)（Mathlib）和 ChatGPT macOS 应用自带的 Codex 图标。[elan](https://github.com/leanprover/elan) 使用项目名称。

## 本地示例与挂谷工程

新工作区首次完成配置后，Lean 会在后台构建[五个示例项目](Collections.zh-CN.md#导入示例)，中断时可重试。已有工作区可在「设置 → 通用 → 导入示例项目」中选择需要的示例。

[三维挂谷回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?lang=zh-CN)是独立的只读网页。此前导入的挂谷项目保留在原工作区。

## 验证登录与续证

桌面版与 CLI 在同一 Tenon 工作区使用相同的登录和模型配置。升级前使用「跟随本机」的用户，请在「设置 → 账号与模型 → Codex」中单独登录一次。已在 Tenon 中授权的账号可继续使用。退出登录会移除 Tenon 凭据，保留历史记录。账号切换对整个工作区生效。更换账号或无法确认账号身份时，Tenon 使用新的 Codex 会话目录。

本机安装 Lean 4.35.0 后，可运行以下命令。测试在临时目录中使用本地授权和模型响应，验证浏览器授权、设备码、API 模型列表、重启与续证。最后一步交给本机 Lean 核验。

```sh
.desktop-build/bin/python -I -B tests/check_desktop_accounts.py dist/unpacked/Tenon.app --lean-bin "$(lean +leanprover/lean4:v4.35.0 --print-prefix)/bin"
```
