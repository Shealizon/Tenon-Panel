# 三维挂谷猜想 · 证明回放

[从主界面开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1) · [查看证明结果](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) · [独立 Lean 工程](https://github.com/Shealizon/Kakeya-Lean)

研究者在 Tenon 主界面输入「搜索挂谷猜想的证明情况」。Pilot 返回检索结果后，研究者继续提出「形式化这个结论」，从四个选项中选定三维完整证明。Pilot 获取论文的 TeX 原稿并拟定六项任务。委托经两次更新，确认后进入 Lean 工程的第一个事件。

可以直接跳到[选择范围](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=options)、[初始委托](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=draft)或[确认运行](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=confirm)。用底栏暂停、调速、逐步前进或后退，复制链接可分享当前时刻。

## 追踪一次证明改线

1. [旋转网格估计被反驳](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196075&panel=node&node=kfMotionRotGrid&focus=kfMotionRotGrid&down=1&up=1)。查看辅助命题与依赖它的构造。
2. [保留两条引理，调整构造](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196353&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1)。对照修改前后的证明图。
3. [新构造通过核验](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=226347&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1)。沿节点中的 Lean 引用查看所用声明。

## 阅读完整记录

- **时间轴**把 24 个选题与委托步骤接到 41,677 个证明时刻。导览提供 29 个关键事件，也可按编号定位全部 235,160 个项目事件。
- **[对话](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro)** 保留 8 条消息、完整检索回复和来源。展开「处理过程」可核对检索、获取论文和生成回复的耗时。
- **[文献库](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=references)** 随进度显示 10 篇项目文献及 1 篇仅在检索时提到的论文。可搜索 397 条数学索引，从文献跳转到关联命题。
- **证明图**可以向下展开前提，向上追踪使用该引理的结论。可随时切换运行日志、命题库和 Lean 库。
- **计时**从首次发送起算，15 分 12 秒后创建项目。项目日志从创建起单独计时，含暂停共 68 小时 42 分 11 秒，累计运行 37 小时 32 分 20 秒。
- **源码**采用交付时的快照，按所选时刻展示声明及其核验状态。独立源码仓库另外提供联合维数定理与下游调用示例。

消息内容、选项、委托版本和相对时间取自脱敏记录。回放按记录模拟逐字输入、流式回复和确认点击，压缩较长的等待。检索回复保留当时的原文。

本例在浏览器内只读运行，无需安装 Tenon 或配置模型。[静态文件](https://github.com/Shealizon/Tenon-Panel/tree/gh-pages/examples/kakeya)随面板仓库的 `gh-pages` 分支发布。
