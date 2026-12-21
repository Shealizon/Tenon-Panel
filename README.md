# Tenon Panel 运行示例

[浏览三维挂谷证明](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) · [前置对话](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro) · [面板代码](https://github.com/Shealizon/Tenon-Panel) · [独立 Lean 工程](https://github.com/Shealizon/Kakeya-Lean)

在此分支根目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 [本地回放](http://127.0.0.1:8000/examples/kakeya/)。网页使用浏览器原生 gzip 解压，按需读取 Lean 库。启动数据由工程快照和 10 组事件文件组成，每组最多包含 12 页，按事件编号从后往前排列。

[面板](LICENSE)采用 MIT 许可证。[Lean 源码](examples/kakeya/data/LICENSE)采用 Apache 2.0 许可证。数学公式使用 [KaTeX](examples/kakeya/katex/LICENSE) 和 [KaTeX 字体](examples/kakeya/katex/fonts/OFL.txt)。
