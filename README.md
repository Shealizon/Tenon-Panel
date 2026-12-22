# Tenon Panel proof replay

[简体中文](README.zh-CN.md)

[Play from the first question](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?opening=home&play=1&lang=en) · [Explore the results](https://shealizon.github.io/Tenon-Panel/examples/kakeya/?lang=en) · [Panel source](https://github.com/Shealizon/Tenon-Panel) · [Lean project](https://github.com/Shealizon/Kakeya-Lean)

This branch hosts the **read-only replay of the three-dimensional Kakeya proof**. Use **中文** or **EN** in the header to switch languages. English is the default. Each recorded message includes its original Chinese and English translation. Open the replay in a browser to follow the 24 steps from the first question to project creation. The timeline then continues into the proof.

Use **Papers** to follow papers to related claims. Once the project starts, **Chat** opens the eight original messages. The [walkthrough](https://github.com/Shealizon/Tenon-Panel/tree/main/examples/kakeya) takes you to a refuted lemma, the revised argument and its verification.

## Run the replay locally

With Git and Python 3 installed, run these commands in a terminal.

```sh
git clone --branch gh-pages --single-branch --depth 1 https://github.com/Shealizon/Tenon-Panel.git Tenon-Replay
cd Tenon-Replay
python3 -m http.server 8000 --bind 127.0.0.1
```

Open the [local replay](http://127.0.0.1:8000/examples/kakeya/) and select **Play from the start** to start. Keep the terminal open while you browse. Press `Ctrl+C` to stop the server.

## What the replay preserves

- The messages, options, revisions and relative times come from the original run with private data removed. The player simulates typing, streaming and confirmation clicks. Long waits are compressed.
- The timeline starts at the first message. The project log starts 15 minutes and 12 seconds later. Elapsed project time includes pauses, while active time excludes them.
- The browser decompresses the [project snapshot and ten event archives](examples/kakeya/data/) with native gzip support. Each archive contains up to 12 pages, newest page first. The browser loads Lean code on demand from the snapshot saved at delivery.

To build the proof, use the standalone Lean project. It groups the proofs by topic and provides a [lookup table for renamed declarations](https://github.com/Shealizon/Kakeya-Lean/blob/main/docs/Renames.md).

The [English proof text](examples/kakeya/data/proof.en.json.gz) is keyed by the full Chinese passages. The seven conclusions, main proof plans and highlighted revisions have individually checked translations. Other passages use locally generated [HY-MT1.5](https://huggingface.co/mlx-community/HY-MT1.5-1.8B-4bit) translations. The recorded events, Lean files and declaration IDs remain unchanged.

## Licenses

The [panel code](LICENSE) uses MIT and the [Lean source](examples/kakeya/data/LICENSE) uses Apache 2.0. Equations use [KaTeX](examples/kakeya/katex/LICENSE) and the [KaTeX fonts](examples/kakeya/katex/fonts/OFL.txt).
