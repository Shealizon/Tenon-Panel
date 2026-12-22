# 构建 Tenon 桌面应用

[English](Desktop.md)

Tenon 桌面版 0.21.0 包含原生启动器、可随应用移动的 Python、面板、五个本地 Lean 工程模板和 Tenon 核心安装包。在 macOS 双击应用，或在 Linux 运行启动器，默认浏览器就会打开配置页。选择安装后，程序会用 `app/core.json` 校验安装包并保存核心，供下次启动使用。

## 在目标机器上构建

使用 Arm64 或 x86-64 主机，准备 C 编译器、系统 CA 证书和 uv 管理的独立 CPython。macOS 需安装 Xcode 命令行工具。将版本匹配的 [Tenon](https://github.com/Shealizon/Tenon) 和 [Tenon-Panel](https://github.com/Shealizon/Tenon-Panel) 放在同一父目录下，进入 Tenon-Panel 执行以下命令。

```sh
uv python install 3.12
uv venv --managed-python --python 3.12 .desktop-build
uv pip install --python .desktop-build/bin/python build wheel 'setuptools>=77.0.3'
.desktop-build/bin/python -I -B scripts/build_desktop.py --output dist
```

用 `--core 路径` 指定其他核心源码目录。如果构建工具装在另一个环境中，用 `--builder 路径` 指向其 Python 解释器。应用自带的解释器取自运行脚本的 Python。两个 wheel 均在临时目录中离线构建。重新构建同一版本时，请选择新的输出目录。

macOS 运行 `dist/Tenon.app`，Linux 运行 `dist/Tenon/Tenon`。首次配置时可以登录 ChatGPT 或连接 API。需要手动打开浏览器时，使用 `--no-browser` 在终端打印本机地址。以下命令适用于 macOS，按 Ctrl+C 停止服务。

```sh
dist/Tenon.app/Contents/MacOS/Tenon --no-browser
```

## 验证移动后的应用

每次构建都会检查 wheel 的内容、扫描本机路径和凭据，并在两个临时用户目录中启动应用。测试覆盖工具缺失时的初次打开、临时浏览、离线安装核心、示例目录、系统 CA 证书和 CLI 子进程。测试使用本地 Codex 替身，无需模型账号。

macOS 使用本地临时签名。归档时需保留解释器的相对软链接和执行权限。可以用以下命令在新位置解压并重新验证。

```sh
ditto -c -k --keepParent 'dist/Tenon.app' dist/Tenon.zip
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

本机安装 Lean 4.35.0 后，可运行以下命令。测试在临时目录中使用本地授权和模型响应，验证浏览器授权、设备码、API 模型列表、重启与续证。最后一步交给本机 Lean 核验。

```sh
.desktop-build/bin/python -I -B tests/check_desktop_accounts.py dist/unpacked/Tenon.app --lean-bin "$(lean +leanprover/lean4:v4.35.0 --print-prefix)/bin"
```
