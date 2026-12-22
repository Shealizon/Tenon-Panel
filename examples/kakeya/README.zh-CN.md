# 三维挂谷猜想的证明回放

[English](README.md)

[从主界面开始回放](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=zh-CN) · [查看证明结果](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?lang=zh-CN) · [独立 Lean 工程](https://github.com/Shealizon/Kakeya-Lean/blob/main/README.zh-CN.md)

**从第一次查文献，到七项结论通过 Lean 核验，你可以回看整个证明过程。** 如果想知道 Agent 遇到错误的引理时怎么办，可以直接跳到反驳发生的那一刻，对照改线前后的证明图。在浏览器中打开只读回放即可，无需安装 Tenon 或配置模型。

## 对照原文和译文

回放默认使用英文。点击右上角的齿轮，在「设置」中切换语言。在「对话」中展开任意消息下的「英文译文」。在证明图中选择命题，可以分别查看数学陈述、证明步骤和历史路线的译文。机器翻译会单独标注。复制对话消息时复制的是原文。Lean 代码和论文标题保留原文。

## 从提问到启动证明

研究者在主界面输入「搜索挂谷猜想的证明情况」。读完 Pilot 的检索结果后，研究者接着说「形式化这个结论」。

1. [选择证明范围](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=options&lang=zh-CN)。Pilot 给出四个选项，研究者选定三维完整证明。
2. [查看初始委托](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=draft&lang=zh-CN)。Pilot 获取论文的 TeX 原稿，列出六项任务。
3. [确认运行](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=confirm&lang=zh-CN)。委托经过两次修改，研究者确认后，Tenon 开始准备 Lean 工程。

你可以用底栏暂停、调速、逐步前进或后退，也可以复制链接，把当前时刻发给其他人。

## 引理被反驳后，证明怎么继续？

按顺序打开下面三个事件。在证明图中展开「依赖」，可以看到当前命题需要哪些前提。展开「用于证明」，可以看到哪些结论用到了它。

| 事件 | 你可以看到什么 |
| --- | --- |
| [196075 · 旋转网格估计被反驳](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196075&panel=node&node=kfMotionRotGrid&focus=kfMotionRotGrid&down=1&up=1&lang=zh-CN) | Lean 验证了这条辅助命题的否定。沿连线可以找到依赖它的等距变换构造。 |
| [196353 · 调整证明路线](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196353&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1&lang=zh-CN) | Manager 保留了平移网格与球交叠两条引理，改用随机正交变换和有限离散化补上缺口。 |
| [226347 · 新构造通过核验](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=226347&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1&lang=zh-CN) | 打开节点中的 Lean 引用，逐项查看新证明实际调用的声明。 |

## 查阅运行记录

- **[对话](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=zh-CN)** 保留了全部 8 条消息，包括完整的检索回复和来源。展开「处理过程」可以查看每一步的耗时。
- **[文献库](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=references&lang=zh-CN)** 随证明进度显示文献。你可以搜索 397 条数学索引，从论文跳转到关联命题。最终收录了 10 篇项目文献和 1 篇仅在检索中提到的论文。
- **回放导览**提供 29 个关键事件的速览。输入事件编号，可以直接定位全部 235,160 个项目事件。完整时间轴包含 24 个选题与委托步骤和 41,677 个证明时刻。

消息、选项、委托版本和相对时间取自脱敏记录。回放按记录模拟逐字输入、流式回复和确认点击，压缩较长的等待时间。时间轴从首次发送消息起算，15 分 12 秒后创建项目。项目日志从创建时单独计时，含暂停共 **68 小时 42 分 11 秒**，累计运行 **37 小时 32 分 20 秒**。

## 找到对应的 Lean 源码

[回放文件](https://github.com/Shealizon/Tenon-Panel/tree/gh-pages/examples/kakeya)采用交付时的源码快照。Lean 库按所选时刻显示当时已有的声明和核验状态。

独立工程已按主题整理证明，并为 101 个更名的声明提供[旧名对照](https://github.com/Shealizon/Kakeya-Lean/blob/main/docs/Renames.md)。例如，上述改线用到的 `Kakeya.kf_rigid_direction_law_A` 现名为 [`Kakeya.kf_rigid_direction_law`](https://github.com/Shealizon/Kakeya-Lean/blob/main/Kakeya/Frostman/RigidMotionAverages.lean#L123)。如果想直接使用最终结论，可以从[联合维数定理](https://github.com/Shealizon/Kakeya-Lean/blob/main/Kakeya/Dimensions.lean)和[六个调用示例](https://github.com/Shealizon/Kakeya-Lean/blob/main/KakeyaTest.lean)开始。
