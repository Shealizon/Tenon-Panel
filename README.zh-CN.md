# Tenon Panel 证明回放

[English](README.md)

[从主界面开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN) · [查看证明结果](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?lang=zh-CN) · [面板源码](https://github.com/Shealizon/Tenon-Panel/blob/main/README.zh-CN.md) · [独立 Lean 工程](https://github.com/Shealizon/Kakeya-Lean/blob/main/README.zh-CN.md)

这个分支提供**三维挂谷猜想的只读证明回放**。界面同步至 [Tenon Panel v0.23.1](https://github.com/Shealizon/Tenon-Panel/releases/tag/v0.23.1)。点击右上角的齿轮可切换语言、外观和首页背景动效。回放默认使用英文。每条消息都可以对照中文原文和英文译文。在浏览器中打开回放，你可以从第一次提问开始，经过选题、修改和确认委托等 24 个步骤，沿同一条时间轴进入证明过程。

从顶栏「文献库」可以找到论文及关联命题，进入项目后点击「对话」可以回看 8 条原始消息。想看引理被反驳后如何继续证明，可以按[回放指南](https://github.com/Shealizon/Tenon-Panel/blob/main/examples/kakeya/README.zh-CN.md)逐步查看反驳、改线与核验。

## 检查演示版本

设置底部显示面板版本。GitHub Pages 从本分支根目录发布，主分支的界面更新不会自动生效。维护时请对照正式版更新回放用到的组件、页头标志和两个入口的图标链接，同时更新静态资源和模块导入的版本参数。保留回放适配代码，核对 [data](examples/kakeya/data/) 的 Git 目录摘要不变，再测试上面的公开链接。

## 在本机回放

安装 Git 和 Python 3 后，在终端依次运行以下命令。

```sh
git clone --branch gh-pages --single-branch --depth 1 https://github.com/Shealizon/Tenon-Panel.git Tenon-Replay
cd Tenon-Replay
python3 -m http.server 8000 --bind 127.0.0.1
```

打开[本地回放](http://127.0.0.1:8000/examples/kakeya/)，点击「从头回放」。浏览时保持终端开启，结束后按 `Ctrl+C` 停止服务。

## 回放记录

- 消息、选项、委托版本和相对时间来自脱敏后的原始记录。播放器按记录模拟逐字输入、流式回复和确认点击，压缩较长的等待时间。
- 时间轴从首次发送消息起算。15 分 12 秒后创建项目，项目日志从这一刻开始计时。「项目历时」包含暂停时间，「累计运行」只计算实际运行时间。
- 浏览器使用原生 gzip 解压[项目快照和 10 组事件文件](examples/kakeya/data/)。每组最多包含 12 页，按事件编号从后往前排列。Lean 源码取自交付时的快照，按需加载。

如果想自己构建证明，请使用独立 Lean 工程。证明已按主题整理，更名的声明可查阅[旧名对照](https://github.com/Shealizon/Kakeya-Lean/blob/main/docs/Renames.md)。

英文证明说明保存在[独立译文文件](examples/kakeya/data/proof.en.json.gz)，按完整原文匹配。逐条校对的部分包括七项结论、主要证明路线与导览中的关键修订。其余机器翻译用 [HY-MT1.5](https://huggingface.co/mlx-community/HY-MT1.5-1.8B-4bit) 在本地生成。原始事件、Lean 文件和声明编号保持不变。

## 许可证

[面板代码](LICENSE)采用 MIT 许可证，[Lean 源码](examples/kakeya/data/LICENSE)采用 Apache 2.0 许可证。数学公式使用 [KaTeX](examples/kakeya/katex/LICENSE) 和 [KaTeX 字体](examples/kakeya/katex/fonts/OFL.txt)。
