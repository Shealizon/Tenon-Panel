# 三维挂谷猜想 · 证明回放

[打开在线示例](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) · [从第一次提问开始](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro) · [独立 Lean 工程](https://github.com/Shealizon/Kakeya-Lean)

研究者问 Pilot「搜索挂谷猜想的证明情况」，接着选定三维版本。展开「查看初始证明委托」查看六项任务，沿对话末尾的「开始证明回放」进入项目创建后的第一个事件。

## 追踪一次证明改线

1. [旋转网格估计被反驳](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196075&panel=node&node=kfMotionRotGrid&focus=kfMotionRotGrid&down=1&up=1)。查看辅助命题与依赖它的构造。
2. [保留两条引理，调整构造](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196353&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1)。对照修改前后的证明图。
3. [新构造通过核验](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=226347&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1)。沿节点中的 Lean 引用查看所用声明。

## 阅读完整记录

- **导览**提供 29 个关键事件。完整播放器可逐步浏览 41,677 个时刻，也可从导览直接跳转到 235,160 个事件中的任意一个。
- **证明图**可以向下展开前提，向上追踪使用该引理的结论。可随时切换运行日志、命题库和 Lean 库。
- **时间轴**从项目创建开始，含暂停共 68 小时 42 分 11 秒，实际运行 37 小时 32 分 20 秒。之前的 8 条对话按首次提问单独计时。
- **源码**采用交付时的快照，按所选时刻展示声明及其核验状态。独立源码仓库另外提供联合维数定理与下游调用示例。

本例在浏览器内只读运行，无需安装 Tenon 或配置模型。前置对话经过脱敏，检索回复节选三维证明相关内容。[静态文件](https://github.com/Shealizon/Tenon-Panel/tree/gh-pages/examples/kakeya)随面板仓库的 `gh-pages` 分支发布。
