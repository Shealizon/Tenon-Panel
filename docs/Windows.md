# Tenon · Windows

面向 Windows 10/11 x64，原生运行。安装 [64 位 Python 3.12 或更新版本](https://www.python.org/downloads/windows/)，保留 pip 和 Python 启动器，或将 Python 加入 PATH。需要 Mathlib 时安装 [Git for Windows](https://git-scm.com/download/win)。

## 启动

1. 核对下载的 ZIP 文件与发布方提供的 SHA-256 摘要。完整解压到当前用户可写的本地目录，建议选择较短的路径。
2. 双击 **Start.cmd**。首次运行会校验两个本地 wheel，在 `%LOCALAPPDATA%\Tenon\app` 下建立独立环境。安装两份 Python 包不需要联网。
3. 浏览器会打开本机面板。按向导检查环境。缺少 Elan 或 Lean 时可在这里联网安装。已有工具链时会先检查版本。Codex 可选。下载期间可以暂停，正在执行的安装命令会在下一步前暂停。

重新打开 **Start.cmd** 可返回同一工作区。在解压目录中运行 `.\Start.cmd status` 查看状态，`.\Start.cmd stop` 关闭本机面板。停止面板不会终止独立运行的证明。升级时先关闭旧面板，再运行新目录中的 **Start.cmd**。已启动的任务继续使用原版本，避免在任务运行时删除旧目录。

即使版本号相同，两个发行包的内容也可能不同。如果提示工作区正在使用另一版面板，先确认旧面板没有正在安装的组件，再按上述步骤切换。启动器不会自动关闭旧面板。

Mathlib 安装失败时，请记录界面中的失败阶段、原因和退出码（如有）。无需发送本机路径或原始日志。清理结束后可重试，只有核验成功才会显示就绪。

使用 Codex 时，桌面启动或检测到 CLI 升级后会在后台更新模型列表。也可从「设置 → 账号与模型 → 模型分配」点击「刷新模型」。检测失败时保留上次成功的列表。原先选用的模型若标为「未列出」，请在保存新设置前重新选择。已有项目和对话仍保留各自的模型。

## 独立验收

双击 **Check.cmd**。它会使用临时工作区，检查命令行、锁、并发、后台进程交接，以及多次打开和停止桌面。凭据检查仅创建随机测试条目，四个并发调用后更换并删除测试密钥。此步骤无需填写真实密钥，不调用计费模型。

环境向导完成后，在解压目录运行 `.\Start.cmd check-lean`，额外执行 Lean 试检、正式提交及下游核验。第一次运行如需下载工具链，请先保持联网。两种检查均在当前目录生成 `windows-check.txt`，仅列出系统、Python、构建编号和检查结果。失败时可提供该文件及失败用例名称，避免转发包含隐私的完整日志。

SSH 会话可能无法使用 Windows 凭据管理器。此时自检会继续检查其他项目，在报告中标记 `DESKTOP_REQUIRED` 并返回退出码 3。请在同一台电脑的 Windows 桌面双击 **Check.cmd** 完成验证。若其他检查也失败，退出码为 1。

离线验证已安装的其他 Lean 版本时，可仅在当前 PowerShell 窗口设置 `$env:TENON_TEST_TOOLCHAIN` 后运行 `.\Start.cmd check-lean`。这只影响测试委托的工具链，实际项目仍按原配置核验。

## 单独使用 Tenon Core

从解压目录的 PowerShell 执行下列命令，独立安装核心并列出本机项目。

```powershell
py -3 -m venv .core
$wheel = (Get-ChildItem .\wheels\tenon_lean-*.whl).FullName
.\.core\Scripts\python.exe -m pip install --no-index $wheel
.\.core\Scripts\tenon.exe project list --json
```

## Windows quick start

Use 64-bit Python 3.12+ on Windows 10/11 x64. Verify the ZIP against the publisher's checksum, extract all files into a writable local directory, then double-click **Start.cmd**. The kit installs the two Python wheels offline in a private virtual environment. Complete the toolchain checks in your browser. New toolchains require a network connection. Install Git for Mathlib.

If Credential Manager is unavailable to an SSH session, the report shows `DESKTOP_REQUIRED` and the check exits with code 3. Sign in on the Windows desktop and run **Check.cmd** there. Other failures take precedence and return code 1.

**Check.cmd** exercises independent CLI and desktop workspaces and rotates a temporary Windows credential using four workers. It does not use a model account. After setup, run `.\Start.cmd check-lean` to include Lean verification. See `windows-check.txt` for the summary. Run `.\Start.cmd stop` before opening a replacement kit. The PowerShell example above installs Core alone.
