# Replaying the three-dimensional Kakeya proof

[简体中文](README.zh-CN.md)

[Play from the first question](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) · [Explore the results](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?lang=en) · [Lean project](https://github.com/Shealizon/Kakeya-Lean)

**Follow a research question from a literature search to seven results verified by Lean.** You can pause at a failed lemma, see how the agents changed the argument and inspect the proof that replaced it. Open the read-only replay in your browser. No installation or model connection is needed.

## Compare the translation with the original

The replay starts in English. Switch with **中文** or **EN** in the header. In **Chat**, expand **Original Chinese** on any message. Select a claim in the proof graph and expand **View original Chinese** under the statement or proof plan. The replay labels machine translations. Copying a chat message copies the original. Lean code and paper titles retain their original text.

## From the first question to the proof

The researcher asks Pilot to look up progress on the Kakeya conjecture, then asks it to formalize the result.

1. [The four options](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=options&lang=en). The researcher selects the full proof in three dimensions.
2. [Read the first draft](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=draft&lang=en). Pilot retrieves the paper’s TeX source and sets out six tasks.
3. [Watch the confirmation](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=confirm&lang=en). After two revisions, the researcher approves the project. Tenon starts preparing the Lean project.

Use the bottom bar to pause, change speed, step in either direction or copy a link to the current moment.

## What happens when a lemma is false?

Open these three events in order. In the proof graph, **Depends on** shows the premises a claim needs and **Used to prove** shows which conclusions use it.

| Event | What to look for |
| --- | --- |
| [196075 · Refutation](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196075&panel=node&node=kfMotionRotGrid&focus=kfMotionRotGrid&down=1&up=1&lang=en) | Lean verifies the negation of a proposed rotation grid estimate. Follow the edge to the construction that relied on it. |
| [196353 · New argument](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=196353&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1&lang=en) | The Manager keeps the translation grid and ball overlap lemmas. It replaces the failed step with a random orthogonal transformation and a finite discretization. |
| [226347 · Verification](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?scene=tree&event=226347&panel=node&node=kfCopyMotionQuad&focus=kfCopyMotionQuad&down=1&up=1&lang=en) | The revised construction passes. Follow the Lean references in the node to see which declarations the proof uses. |

## Explore the record

- **[Chat](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=intro&lang=en)** contains all eight messages, including the original search response and its sources. Expand **Processing steps** to see how long each step took.
- **[Papers](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?panel=references&lang=en)** shows papers as they appear in the run. Search 397 indexed mathematical statements and follow links to related claims. The final list includes ten project papers and one more mentioned in the search.
- **Replay guide** offers a tour of 29 key events. Enter any of the 235,160 project event numbers to jump directly to it. The full timeline covers 24 opening steps and 41,677 proof steps.

The replay uses the recorded messages, options, revisions and relative times after removing private data. It simulates typing, streaming and confirmation clicks, and shortens long waits. The timeline starts at the first message. The project log starts 15 minutes and 12 seconds later, at project creation. The project ran for **37 h 32 min 20 s** over **68 h 42 min 11 s** including pauses.

## Find the corresponding Lean code

The [replay files](https://github.com/Shealizon/Tenon-Panel/tree/gh-pages/examples/kakeya) use the source snapshot from delivery. The Lean library shows which declarations were available and verified at the selected time.

The standalone project groups proofs by topic and [maps 101 old names to their replacements](https://github.com/Shealizon/Kakeya-Lean/blob/main/docs/Renames.md). For example, the revised argument’s `Kakeya.kf_rigid_direction_law_A` is now [`Kakeya.kf_rigid_direction_law`](https://github.com/Shealizon/Kakeya-Lean/blob/main/Kakeya/Frostman/RigidMotionAverages.lean#L123). To use the final result, start with the [combined dimension theorem](https://github.com/Shealizon/Kakeya-Lean/blob/main/Kakeya/Dimensions.lean) and [six examples](https://github.com/Shealizon/Kakeya-Lean/blob/main/KakeyaTest.lean).
