"""End-to-end archive checks against a synthetic local receipt, without Lean or a model."""

from contextlib import closing
from hashlib import sha256
from http.client import HTTPConnection
from io import BytesIO
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Thread
import unittest
from zipfile import ZipFile

from tenon_panel.server import listener
from tenon_runtime.monitor_report import export, summary, verified_sources, workspace
from tenon_runtime.state import RunError


class MonitorReportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.run = "20261214-001122-0123456789"
        self.folder = self.home / "runs" / self.run
        self.project = self.folder / "project"
        self.main = self.project / "main"
        self.state = self.main / ".tenon"
        (self.state / "snapshots").mkdir(parents=True)
        self.db = sqlite3.connect(self.folder / "runtime.sqlite3")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE run(id,goal,state,config);
            CREATE TABLE events(id INTEGER PRIMARY KEY, time, agent, kind, data);
            CREATE TABLE jobs(id, goal, state);
        """)
        self.config = {"plan": "plan.json", "max_agents": 2, "request": "对照实验", "title": "第一次"}
        self.db.execute(
            "INSERT INTO run VALUES (?,?,?,?)", (self.run, "root", "completed", json.dumps(self.config))
        )
        self.emit(0, "state", state="running")
        self.emit(1, "model_request", model="gpt-6.3-astra")
        self.emit(
            2,
            "token_usage",
            input_tokens=20,
            cached_input_tokens=15,
            output_tokens=4,
            total=24,
            thread_id="thread",
            turn_id="turn",
        )
        self.emit(3, "model_result", duration_ms=2000, success=True)
        self.emit(4, "tool_call", tool="verify.run", duration_ms=1000)
        self.emit(4, "checkpoint_verified", duration_ms=1000)
        self.emit(5, "state", state="paused")
        self.emit(20, "state", state="running")
        self.emit(22, "batch_checked", lean_wait_ms=1200, lean_hold_ms=800)
        self.emit(25, "state", state="completed")
        self.meta = dict(plan="plan.json", goal="root", workspaces=["main"], targets={})
        self.save_meta()
        goals = dict(
            root=dict(kind="group", children=["a"]),
            a=dict(proof="main#a", statement="成功目标", children=["b", "c"]),
            b=dict(proof="main#b", children=["c"]),
            c=dict(kind="definition", proof="main#c"),
        )
        (self.project / "plan.json").write_text(json.dumps({"goals": goals}))
        self.receipt = self.folder / "delivery.json"
        self.receipt.write_text(
            json.dumps(
                dict(
                    id=self.run,
                    state="completed",
                    accepted=True,
                    counts={"proved": 1},
                    items=[
                        dict(
                            goal="a",
                            statement="成功目标",
                            status="proved",
                            evidence=dict(proof="main#a", decl="Main.a", file="Main.lean", calls=["Main.b"]),
                        )
                    ],
                    project=str(self.folder),
                    note="PRIVATE_HANDOFF",
                )
            )
        )
        self.source = self.main / "Main.lean"
        self.source.write_text("import Init\n")
        (self.main / "lakefile.toml").write_text('name = "Main"')
        (self.main / "lean-toolchain").write_text("leanprover/lean4:v4.35.0")
        (self.state / "nodes.json").write_text("[]")
        (self.state / "verifications.jsonl").write_text(
            "".join(
                json.dumps(
                    dict(node_id=node, run_id=self.run, verifier="lean_kernel", passed=True, has_sorry=False)
                )
                + "\n"
                for node in "abc"
            )
        )
        self.seal()
        (self.main / ".lake").mkdir()
        (self.main / ".lake" / "cache.lean").write_text("PRIVATE_CACHE")
        (self.main / "secret.txt").write_text("PRIVATE_ATTACHMENT")

    def emit(self, second, kind, **data):
        self.db.execute(
            "INSERT INTO events(time,agent,kind,data) VALUES (?,?,?,?)",
            (f"2026-12-18T10:00:{second:02d}Z", "owner", kind, json.dumps(data)),
        )
        self.db.commit()

    def save_meta(self):
        (self.project / ".proof-project.json").write_text(json.dumps(self.meta))

    def seal(self):
        manifest = json.dumps(
            {
                name: sha256((self.main / name).read_bytes()).hexdigest()
                for name in ["Main.lean", "lakefile.toml", "lean-toolchain", ".tenon/nodes.json"]
            }
        )
        key = sha256(manifest.encode()).hexdigest()
        (self.state / "snapshots" / key).write_text(manifest)
        (self.state / "operations.jsonl").write_text(json.dumps(dict(snapshot=key)))

    def files(self, kind):
        name, data = export(self.home, self.run, kind)
        self.assertTrue(name.endswith(".zip"))
        with ZipFile(BytesIO(data)) as archive:
            return {name: archive.read(name) for name in archive.namelist()}

    def test_export_must_match_the_delivery_opened_in_the_panel(self):
        report = summary(self.home, self.run, with_citations=True)
        guard = dict(expected_revision=1, expected_fingerprint=report["delivery_fingerprint"])
        self.assertTrue(export(self.home, self.run, "report", **guard)[1])
        for key, value in (("expected_revision", 2), ("expected_fingerprint", "0" * 64)):
            with self.assertRaisesRegex(RunError, "交付内容已变化"):
                export(self.home, self.run, "report", **{**guard, key: value})
        with (self.folder / "delivery.json").open("ab") as stream:
            stream.write(b" ")
        with self.assertRaisesRegex(RunError, "交付内容已变化"):
            export(self.home, self.run, "report", **guard)

    def test_independent_metrics_and_matching_keys(self):
        a = summary(self.home, self.run)
        self.assertEqual((a["elapsed_s"], a["active_s"], a["paused_s"], a["occupancy_pct"]), (25, 10, 15, 10))
        self.assertEqual((a["verify_s"], a["lean_wait_s"], a["lean_s"]), (1, 1.2, 0.8))
        self.assertEqual((a["cache_hit_pct"], a["tokens"], a["partial"]), (75, 24, False))
        self.assertEqual((a["proved"], a["definitions"], a["targets"]), (2, 1, 1))
        self.assertIsNone(a["peak_rss_bytes"])
        self.config.update(title="第二次", mode="fast")
        self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
        self.db.commit()
        b = summary(self.home, self.run)
        for key in ("question_key", "environment_key"):
            self.assertTrue(a[key])
            self.assertEqual(a[key], b[key])

    def test_stop_counts_follow_transitions_not_task_receipts(self):
        self.emit(26, "task_finished", status="blocked")
        self.emit(27, "state", state="blocked", detail="原文行号越界")
        self.emit(28, "state", state="blocked", detail="重复")
        self.emit(29, "state", state="running")
        self.emit(30, "state", state="blocked", detail="本轮已用完 100 次模型调用")
        self.emit(31, "state", state="running")
        self.emit(32, "state", state="blocked", detail="无法读取有效的订阅剩余额度")
        self.emit(33, "state", state="running")
        self.emit(34, "state", state="completed")
        self.db.commit()
        report = summary(self.home, self.run)
        self.assertEqual(report["issues"], 0)
        for name in ("project_blocks", "budget_stops", "quota_stops"):
            self.assertEqual(report[name], 1)
        document = self.files("report")["delivery.md"].decode()
        self.assertIn("| 项目受阻 | 1 |", document)
        self.assertIn("| 目标问题记录 | 0 |", document)

    def test_report_separates_historical_events_and_budget_from_current_details(self):
        self.config.update(revision=2, charged_turns=2963, meter=dict(tokens=120610715, incomplete=True))
        self.emit(26, "prepared", revision=2, previous_usage=dict(requests=2962))
        self.emit(27, "issue_opened", goal="a")
        self.emit(28, "issue_resolved", goal="a", action="verified")
        self.emit(29, "issue_opened", goal="a")
        self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
        self.db.commit()
        result = summary(self.home, self.run)
        self.assertEqual(result["usage_scope"], "revision")
        self.assertEqual((result["calls"], result["tokens"]), (1, 24))
        self.assertEqual((result["charged_calls"], result["cumulative_tokens"]), (2963, 120610715))
        self.assertEqual((result["issues"], result["pending"]), (2, 0))
        for document in (
            self.files("report")["delivery.md"].decode(),
            export(self.home, self.run, "tex-stats")[1].decode(),
        ):
            self.assertIn("累计计入预算 2,963 次", document)
            self.assertIn("至少 120,610,715", document)
            self.assertNotIn("已处理受阻", document)
        self.db.execute("DELETE FROM events WHERE kind IN ('prepared','token_usage')")
        self.db.commit()
        legacy = summary(self.home, self.run)
        self.assertEqual(legacy["usage_scope"], "recorded")
        self.assertIsNone(legacy["tokens"])
        self.assertEqual(legacy["cumulative_tokens"], 120610715)

    def test_portable_statistics_distinguish_inherited_usage(self):
        source, parent = "20261214-001100-0123456789", "20261214-001111-0123456789"

        def check(note):
            self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
            self.db.commit()
            tex = export(self.home, self.run, "tex-stats")[1].decode()
            md = self.files("bundle")["delivery.md"].decode()
            for document in (tex, md):
                if note:
                    self.assertIn(note.replace("　", ""), document.replace("　", ""))
                else:
                    self.assertNotIn("继承", document)
            self.assertNotIn("继承", export(self.home, self.run, "tex")[1].decode())

        check(None)
        self.config.update(duplicated_from=source, charged_turns=1, meter={"tokens": 24})
        check("继承与新增用量无法分离")
        # Old copies without a prefix still have attributable request and token records.
        self.db.execute(
            "UPDATE events SET data=json_set(data,'$.run_id',?) WHERE kind IN ('model_request','token_usage')",
            (source,),
        )
        check("继承 1 次、24 Token，新增 0 次、0 Token")
        self.config.update(
            duplicated_from=parent,
            usage_prefix=[
                dict(id=source, through=[1, 2], turns=1, tokens=24, cents=0),
                dict(id=parent, through=[1, 5], turns=2, tokens=59907, cents=0),
            ],
            charged_turns=4,
            meter={"tokens": 59944},
        )
        check("继承 3 次、59,931 Token，新增 1 次、13 Token")
        self.config["meter"]["incomplete"] = True
        check("仅含已记录用量")
        check("继承 3 次、59,931 Token，新增 1 次、13 Token")

    def test_legacy_receipt_must_cover_the_complete_commission(self):
        # Legacy receipts have no fingerprint, but the original scope is still binding.
        a = dict(goal="a", statement="成功目标", source="")
        b = dict(goal="b", statement="第二目标", source="")
        plan_path = self.project / "plan.json"
        plan = json.loads(plan_path.read_text())
        plan["goals"]["root"]["children"].append("b")
        plan["goals"]["b"]["statement"] = b["statement"]
        plan_path.write_text(json.dumps(plan))
        scope = dict(root="root", validation="reviewed", items=[a, b])
        self.emit(0, "commission", scope=scope)
        original = self.receipt.read_text()
        complete = json.loads(original)
        complete["items"].append(
            dict(**b, status="proved", evidence=dict(proof="main#b", decl="Main.b", file="Main.lean"))
        )
        complete["counts"]["proved"] = 2
        self.receipt.write_text(json.dumps(complete))
        self.assertTrue(summary(self.home, self.run)["can_export"])

        # A later, narrower event must not legitimize omitting the second target.
        self.receipt.write_text(original)
        self.emit(0, "commission", scope=dict(scope, items=[a]))
        result = summary(self.home, self.run)
        self.assertEqual(result["targets"], 2)
        self.assertEqual(result["integrity"], "changed")
        self.assertFalse(result["accepted"] or result["can_export"])
        self.assertEqual(verified_sources(self.home, self.run), (None, {}))
        with self.assertRaises(RunError):
            export(self.home, self.run, "bundle")

    def test_legacy_receipt_missing_scope_rules_cannot_be_exported(self):
        self.emit(0, "commission", scope=dict(items=[dict(goal="a", statement="成功目标")]))
        result = summary(self.home, self.run)
        self.assertEqual(result["integrity"], "changed")
        self.assertFalse(result["accepted"] or result["can_export"])
        self.assertEqual(verified_sources(self.home, self.run), (None, {}))

    def test_current_steps_and_opt_in_user_links(self):
        from tenon_runtime import references

        plan = self.project / "plan.json"
        goals = json.loads(plan.read_text())["goals"]
        goals["a"].update(
            via="利用偶数因子", steps=["选择偶数", "整除对乘法封闭"], routes=[{"steps": ["旧路线"]}]
        )
        plan.write_text(json.dumps({"goals": goals}))
        with references._store(self.folder) as db:
            text = "PRIVATE_NOTE\n" * 10
            key = references._add(db, self.home, {"name": "奇偶性.txt", "content": text}, "user", auto=False)
            for goal, line, actor in (
                ("a", 3, "user"),
                ("b", 2, "user"),
                ("a", 10, "user"),
                ("c", 4, "worker"),
            ):
                references._lookup(
                    db,
                    dict(action="cite", id=key, digest=references._hash(text), goal=goal, line=line),
                    actor,
                )
        tex = export(self.home, self.run, "tex")[1].decode()
        self.assertLess(tex.index("选择偶数"), tex.index("整除对乘法封闭"))
        for text in ("旧路线", "奇偶性", "PRIVATE_NOTE", "关联资料索引"):
            self.assertNotIn(text, tex)
        choices = summary(self.home, self.run, with_citations=True)["citations"]
        self.assertCountEqual([c["start"] for c in choices], [2, 3, 10])
        self.assertEqual({c["claim_label"] for c in choices}, {"T01 A", "L01 B"})
        included = [c["token"] for c in choices if c["start"] != 3]
        tex = export(self.home, self.run, "tex-stats", citations=included)[1].decode()
        for text in ("奇偶性", "关联资料索引", "T01 A", "L01 B", "第 2 行", "第 10 行", "运行统计"):
            self.assertIn(text, tex)
        self.assertIn("目标 T01 A", tex)
        self.assertIn(r"\field{L01 B}", tex)
        self.assertNotIn("第 3 行", tex)
        self.assertNotIn("PRIVATE", tex)
        with ZipFile(BytesIO(export(self.home, self.run, "report", citations=included)[1])) as z:
            data = json.loads(z.read("delivery.json"))
            self.assertEqual(len(data["citations"]), 2)
            self.assertEqual(data["items"][0]["calls"], ["Main.b"])
            md = z.read("delivery.md").decode()
            self.assertNotIn("PRIVATE", md)
            self.assertIn("## 关联资料索引", md)
        with references._store(self.folder) as db:
            db.execute("DELETE FROM cites WHERE line=10")
        with self.assertRaisesRegex(RunError, "关联资料已变化"):
            export(self.home, self.run, "tex", citations=included)

    def test_same_line_ranges_on_three_files_remain_distinct_in_exports(self):
        from tenon_runtime import references

        with references._store(self.folder) as db:
            key = None
            for i in range(3):
                text = f"PRIVATE_HEADING_{i}" + "\n行" * 9
                if key:
                    references._annotate(db, key, {"text": text}, "user")
                else:
                    key = references._add(
                        db, self.home, {"name": "手稿.txt", "content": text}, "user", auto=False
                    )
                    references._annotate(db, key, {"title": "手算记录"}, "user")
                references._lookup(
                    db,
                    dict(action="cite", id=key, digest=references._hash(text), goal="a", line=3, end=9),
                    "user",
                )
        choices = summary(self.home, self.run, with_citations=True)["citations"]
        self.assertCountEqual(
            [r["source"] for r in choices], ["TXT（手稿.txt）", "TXT（补记 1）", "TXT（补记 2）"]
        )
        selected = [r["token"] for r in choices if "补记 1" not in r["source"]]
        tex = export(self.home, self.run, "tex", citations=selected)[1].decode()
        with ZipFile(BytesIO(export(self.home, self.run, "report", citations=selected)[1])) as z:
            markdown = z.read("delivery.md").decode()
        for rendered in (tex, markdown):
            self.assertIn("手稿.txt", rendered)
            self.assertIn("补记 2", rendered)
            self.assertNotIn("补记 1", rendered)
            self.assertNotIn("PRIVATE_HEADING", rendered)

    def test_direct_proof_without_note_deduplicates_only_checked_signature(self):
        signature = "theorem Main.a : True"
        self.source.write_text(f"import Init\n{signature} := by trivial\n")
        self.seal()
        self.meta["targets"]["a"] = dict(workspace="main", file="Main.lean", decl="Main.a")
        self.save_meta()
        plan = self.project / "plan.json"
        data = json.loads(plan.read_text())
        receipt = json.loads(self.receipt.read_text())
        receipt.pop("note")
        for last in ("True", "False"):
            target = f"目标。对应 Lean 定理为 `theorem Main.a : {last}`。"
            data["goals"]["a"].update(statement=target, children=[])
            plan.write_text(json.dumps(data))
            receipt["items"][0]["statement"] = target
            self.receipt.write_text(json.dumps(receipt))
            tex = export(self.home, self.run, "tex")[1].decode()
            self.assertIn(signature, tex)
            self.assertIn("目标。", tex)
            self.assertNotIn("交付说明", tex)
            self.assertEqual("对应 Lean 定理为" in tex, last == "False")

    def test_export_note_uses_local_targets_and_keeps_paragraphs(self):
        from tenon_runtime.scope import delivery_fingerprint

        receipt = json.loads(self.receipt.read_text())
        note = (
            "**交付结果**\n\n[[claim:a]]：对任意 \x60n : ℕ\x60，$n^2 \\ge 0$。\n\n"
            "- 依赖 **[[claim:L01]]**\n- [[claim:missing]]，[[project:other:claim:a]]。\n\n"
            "核验范围仅限 Lean。/private/example/secret"
        )
        fingerprint = delivery_fingerprint(receipt["items"], [])
        receipt.update(note=note, fingerprint=fingerprint)
        self.receipt.write_text(json.dumps(receipt))
        # Only the associated public event may authorize the prose.
        self.assertNotIn("交付结果", self.files("report")["delivery.md"].decode())
        self.emit(26, "delivery_note", text=note, counts=receipt["counts"], fingerprint=fingerprint)
        md = self.files("report")["delivery.md"].decode()
        tex = export(self.home, self.run, "tex")[1].decode()
        for output in (md, tex):
            self.assertNotIn("[[", output)
            self.assertNotIn("secret", output)
            self.assertIn("核验范围仅限 Lean", output)
            self.assertGreaterEqual(output.count("未收录的命题"), 2)
        self.assertIn("**交付结果**\n\n[T01 A](#node1)", md)
        self.assertIn('<a id="node1"></a>', md)
        self.assertIn("[L01 B](#node2)", md)
        self.assertIn('<a id="node2"></a>', md)
        self.assertNotIn("## 预备引理", md)  # A prose mention alone never establishes a proof edge.
        self.assertIn(r"\textbf{交付结果}\par", tex)
        self.assertIn(r"\hyperlink{node1}{T01 A}", tex)
        self.assertIn(r"\textbf{\hyperlink{node2}{L01 B}}", tex)
        self.assertIn(r"\mbox{\ttfamily\small n : \ensuremath{ℕ}", tex)
        self.assertIn(r"\(n^2 \ge 0\)", tex)
        self.assertNotIn("**", tex)
        self.assertEqual(tex.count(r"\hangindent="), 2)

    def test_note_protects_code_math_and_links(self):
        from tenon_runtime.tex_report import render_note

        note = (
            "\x60$1$ ** [[claim:a]]\x60 [[project:here:claim:a]] "
            r"$$\sqrt{x}$$ $\input{bad}$ **\input{bad}** ![evil](https://example.com)"
        )
        args = (note, "here", {"a": "1"}, {"a": r"T01 \input{bad}"})
        tex = render_note(*args)
        self.assertNotIn(r"\input", tex)
        self.assertIn(r"\[\displaystyle \sqrt{x}\]", tex)
        self.assertNotIn(r"\(1\)", tex)
        self.assertEqual(tex.count(r"\hyperlink"), 1)
        self.assertNotIn(r"\sqrt", render_note(*args, math=False))
        md = render_note(*args, markdown=True)
        self.assertIn("\x60$1$ ** [[claim:a]]\x60", md)
        self.assertNotIn("![evil]", md)
        self.assertNotIn(r"$\input", md)

    def test_note_emphasis_skips_formula_code_and_escaped_claims(self):
        from tenon_runtime.tex_report import note_claims, render_note

        note = "**双对偶 $V^{**}$ 已证明** **\x60x ** y\x60** " + r"\[[claim:a]] \[X\] [[claim:b]]"
        self.assertEqual(list(note_claims(note, "here")), ["b"])
        args = (note, "here", {"a": "1", "b": "2"}, {"a": "T01 A", "b": "L01 B"})
        tex = render_note(*args)
        self.assertIn(r"\textbf{双对偶 \(V^{**}\) 已证明}", tex)
        self.assertIn(r"\textbf{\mbox{\ttfamily\small x ** y}}", tex)
        self.assertIn(r"[[claim:a]] \[\displaystyle X\] \hyperlink{node2}", tex)
        self.assertNotIn("node1", tex)
        md = render_note(*args, markdown=True)
        self.assertIn("**双对偶 $V^{**}$ 已证明**", md)
        self.assertIn(r"\[\[claim:a\]\]", md)
        self.assertNotIn("#node1", md)
        self.assertIn("#node2", md)

    def test_note_clip_and_legacy_invalid_value(self):
        from tenon_runtime.monitor_report import _visible_note
        from tenon_runtime.tex_report import note_claims

        for value in (None, 17, {"note": "private"}):
            self.assertEqual(_visible_note(value, 800), "")
            self.assertEqual(list(note_claims(value, "here")), [])
        for token in ("[[claim:test]]", "[[project:other:claim:a]]"):
            text = "标题" + token + "结束"
            for limit in range(3, 3 + len(token)):
                self.assertEqual(_visible_note(text, limit), "标题…")
            self.assertEqual(_visible_note(text, len(text) - 1), text[:-2] + "…")

    def test_typeset_source_and_safe_math(self):
        from tenon_runtime.monitor_data import _visible
        from tenon_runtime.tex_report import _text

        prose = "t(s)=(s+1)/((a-b)(a+bs))，N(c₀/D,w)，Δmax(𝕋)=max_K (∑_{T⊆K} |T|)/|K|≤δ^(−η)"
        self.assertEqual(_visible(prose), prose)
        self.assertNotIn("/private/", _visible("文件 /private/server/secrets"))
        self.assertNotIn("secret", _visible("(a)/|K|/secret"))
        self.assertIn(r"\(\frac{a}{b}\)", _text(r"$\frac{a}{b}$"))
        for payload in (r"\input{evil}", r"$\text{\input{evil}}$", r"$^^5cinput{evil}$"):
            self.assertNotIn(r"\input", _text(payload))
            self.assertNotIn("^^", _text(payload))
        name, tex = export(self.home, self.run, "tex")
        self.assertTrue(name.endswith("-verified.tex"))
        self.assertIn("成功目标", tex.decode())
        self.assertNotIn("运行统计", tex.decode())
        self.assertNotIn("PRIVATE_HANDOFF", tex.decode())
        self.assertNotIn(str(self.home), tex.decode())
        stats = export(self.home, self.run, "tex-stats")[1].decode()
        self.assertIn("运行统计", stats)
        self.assertIn(r"\begin{minipage}", stats)
        self.assertIn(r"\begin{tabular*}", stats)
        self.db.execute("ALTER TABLE run ADD COLUMN created")
        self.db.execute(
            "UPDATE run SET config=?,created=?",
            (json.dumps(dict(self.config, revision=2)), "2026-12-26T16:46:02.732+00:00"),
        )
        self.db.commit()
        info = summary(self.home, self.run)
        self.assertIn(" UTC", info["created_local"])
        revised, source = export(self.home, self.run, "tex")
        self.assertTrue(revised.endswith("-v2-verified.tex"))
        self.assertIn("创建于 " + info["created_local"], source.decode())

    def test_typeset_unicode_scripts_and_bare_exponents(self):
        from tenon_runtime.tex_report import _text

        source = "ℝⁿ、∂ₜu=iΔu、Δₓ、x₁₊²、e^{c₀x₁₊²}、e^{e^{sₖ}}、⁻¹ᐟ²"
        tex = _text(source)
        for formula in (
            "ℝ^{n}",
            "∂_{t}",
            "Δ_{x}",
            "x_{1+}^{2}",
            "e^{c_{0}x_{1+}^{2}}",
            "e^{e^{s_{k}}}",
            "^{-1/2}",
        ):
            self.assertIn("{" + formula + "}", tex)
        self.assertIn("ℝⁿ".encode("utf-16-be").hex(), tex)
        self.assertIn(r"\(∂_{t}u\)", _text("$∂ₜu$"))
        self.assertNotIn(r"\input", _text(r"e^{\input{evil}}"))
        self.assertNotIn("^^", _text("$^²$"))
        self.assertIn(r"\textasciicircum", _text("e^{c₀}", False))

    def test_symbol_coercion_and_function_type_are_math_even_in_inline_code(self):
        from tenon_runtime.monitor_data import _statement
        from tenon_runtime.tex_report import _text, _missing_character

        claim = r"对任意 $f:\mathbb{R}^n\to\mathbb{C}$，若 $R>0$"
        self.assertEqual(_statement(claim), claim)
        self.assertEqual(_text(claim).count(r"\("), 2)
        self.assertNotIn("secret", _statement(r"$C:\mathbb{R}\to\secret$"))
        self.assertNotIn("secret", _statement(r"$f:\mathbb{R}\to\mathbb{C}\secret$"))
        for symbol in "⇑⇓↗↪":
            self.assertIn(r"\ensuremath{" + symbol + "}", _text(chr(96) + symbol + "(𝓕 ψ)" + chr(96)))
        source = r"\hypertarget{nodeL52}{}\field{原证明路线}⇑".encode()
        self.assertIn("命题 L52的原证明路线", _missing_character(source, b"Missing character: (U+21D1)"))

    def test_missing_glyph_blocks_otherwise_successful_pdf(self):
        from subprocess import CompletedProcess
        from unittest.mock import patch

        from tenon_runtime.tex_report import _compile

        def compile_mock(*args, cwd, **kwargs):
            (cwd / "delivery.pdf").write_bytes(b"%PDF-1.7")
            (cwd / "delivery.log").write_text("Missing character: There is no X (U+209C) in font\n")
            return CompletedProcess(args, 0)

        with (
            patch("tenon_runtime.tex_report.shutil.which", return_value="xelatex"),
            patch("tenon_runtime.tex_report.subprocess.run", side_effect=compile_mock),
            self.assertRaisesRegex(RunError, r"缺少字符 U\+209C"),
        ):
            _compile(b"")

    def test_only_verified_sources_and_public_fields(self):
        self.assertEqual(workspace(self.home, self.run), self.main)
        project = self.files("project")
        self.assertEqual(set(project), {"main/Main.lean", "main/lean-toolchain", "main/lakefile.toml"})
        self.assertEqual(project["main/Main.lean"], self.source.read_bytes())
        report = self.files("report")
        self.assertEqual(set(report), {"delivery.md", "delivery.json"})
        self.assertIn("Main.b", report["delivery.md"].decode())
        self.assertEqual(self.files("bundle"), {**project, **report})
        self.assertEqual(set(verified_sources(self.home, self.run)[1]), set(project))
        for text in report.values():
            self.assertNotIn(str(self.home).encode(), text)
            self.assertNotIn(b"PRIVATE_", text)
        self.source.write_text("-- /Users/private/file\n")
        self.seal()
        with self.assertRaisesRegex(RunError, "敏感信息"):
            self.files("bundle")

    def test_replaced_or_stale_file_disables_export_and_reuse(self):
        original = self.folder / "old"
        self.source.rename(original)
        self.source.symlink_to(original)
        self.assertFalse(summary(self.home, self.run)["accepted"])
        self.source.unlink()
        os.link(original, self.source)
        with self.assertRaises(RunError):
            self.files("project")
        self.source.unlink()
        self.source.write_text("changed")
        self.assertEqual(summary(self.home, self.run)["integrity"], "changed")
        self.assertEqual(verified_sources(self.home, self.run), (None, {}))
        self.assertFalse(json.loads(self.files("report")["delivery.json"])["accepted"])
        self.receipt.unlink()
        self.assertEqual(summary(self.home, self.run)["integrity"], "missing")
        with self.assertRaises(RunError):
            self.files("bundle")
        with self.assertRaises(RunError):
            workspace(self.home, "../other")

    def test_merged_paper_exceeding_single_source_limit_is_still_hashed(self):
        paper = self.folder / "input" / "paper.tex"
        paper.parent.mkdir()
        block = b"A" * (1024 * 1024)
        digest = sha256()
        with paper.open("wb") as target:
            for _ in range(17):
                target.write(block)
                digest.update(block)
        self.config["document"] = dict(sha256=digest.hexdigest())
        self.db.execute("UPDATE run SET config=?", (json.dumps(self.config),))
        self.db.commit()
        self.assertTrue(summary(self.home, self.run)["can_export"])
        with paper.open("r+b") as target:
            target.seek(-1, 2)
            target.write(b"B")
        self.assertFalse(summary(self.home, self.run)["can_export"])

    def test_unpinned_dependency_is_explained_and_not_silently_shipped(self):
        self.meta["workspaces"].append("dep")
        self.save_meta()
        dep = self.project / "dep"
        dep.mkdir()
        (dep / "lakefile.toml").write_text('name = "Dep"')
        (self.main / "lakefile.toml").write_text('name = "Main"\n[[require]]\nname="Dep"\npath="../dep"')
        self.seal()
        current = summary(self.home, self.run)
        self.assertTrue(current["accepted"])
        self.assertFalse(current["can_export"])
        with self.assertRaisesRegex(RunError, "依赖的核验快照"):
            self.files("bundle")
        entries = {"project/dep/lakefile.toml": sha256((dep / "lakefile.toml").read_bytes()).hexdigest()}
        body = json.dumps({"id": self.run, "state": "completed", "entries": entries})
        key = sha256(body.encode()).hexdigest()
        folder = self.home / "checkpoints" / self.run / key
        folder.mkdir(parents=True)
        (folder / "manifest.json").write_text(body)
        self.emit(27, "checkpoint", checkpoint=key)
        self.assertIn("dep/lakefile.toml", self.files("bundle"))
        (dep / "lakefile.toml").write_text("different")
        with self.assertRaises(RunError):
            self.files("project")

    def test_staged_report_separates_budget_from_verification(self):
        self.db.executescript("""
            CREATE TABLE drafts(task,revision,proof,updated);
            INSERT INTO drafts VALUES ('a', 2, 'private tactic', 3);
            ALTER TABLE jobs ADD COLUMN updated;
            INSERT INTO jobs VALUES (100,'a','rejected',1);
        """)
        config = dict(self.config, max_turns=5, meter=dict(turns=5))
        self.db.execute("UPDATE run SET config=?,state='blocked'", (json.dumps(config),))
        self.db.commit()
        record = dict(
            id=self.run,
            state="blocked",
            counts={},
            items=[dict(goal="a", statement="阶段目标", status="pending")],
        )
        self.receipt.write_text(json.dumps(record))
        for document in (
            self.files("report")["delivery.md"].decode(),
            export(self.home, self.run, "tex")[1].decode(),
        ):
            self.assertIn("已用完请求预算 5/5", document)
            self.assertIn("草稿 v2", document)
            self.assertIn("尚未通过正式核验", document)
            self.assertNotIn("private tactic", document)
            self.assertNotIn("仅可导出", document)
        self.db.execute("UPDATE run SET state='paused'")
        self.db.commit()
        record.update(state="paused")
        self.receipt.write_text(json.dumps(record))
        tex = export(self.home, self.run, "tex")[1].decode()
        self.assertIn("项目已暂停", tex)
        self.assertNotIn("已用完请求预算", tex)
        self.db.execute("ALTER TABLE run ADD COLUMN detail")
        for state, detail, expected in (
            ("paused", "用户暂停", "项目已暂停"),
            ("paused", "本轮已用完 5 次模型调用。", "已用完请求预算 5/5"),
            ("paused", "Token 已用 30", "预算或订阅额度限制"),
            ("blocked", "核验未通过", "核验未通过，保留已完成的步骤"),
        ):
            with self.subTest(state=state, reason=detail):
                self.db.execute("UPDATE run SET state=?,detail=?", (state, detail))
                self.db.commit()
                self.receipt.write_text(json.dumps(dict(record, state=state)))
                for document in (
                    self.files("report")["delivery.md"].decode(),
                    export(self.home, self.run, "tex")[1].decode(),
                ):
                    self.assertIn(expected, document)
                    self.assertEqual("已用完请求预算" in document, "已用完请求预算" in expected)

    def test_interactive_http_only_and_partial_report(self):
        server = listener(self.home, 0, interactive=True)
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def send(code, kind, origin=None, **guard):
            with closing(HTTPConnection(*server.server_address, timeout=4)) as c:
                c.request(
                    "POST",
                    "/api/projects/export",
                    json.dumps({"id": self.run, "kind": kind, **guard}),
                    {
                        "Content-Type": "application/json",
                        "Origin": origin or f"http://127.0.0.1:{server.server_port}",
                    },
                )
                response = c.getresponse()
                body = response.read()
                self.assertEqual(response.status, code, body[:60])
                if code == 200:
                    self.assertEqual(response.getheader("Content-Type"), "application/zip")
                    self.assertIn("attachment;", response.getheader("Content-Disposition"))
                    self.assertEqual(response.getheader("Cache-Control"), "no-store")
                    return ZipFile(BytesIO(body))

        send(403, "project", origin="https://not.local")
        send(400, "../project")
        guard = dict(
            expected_revision=1, expected_fingerprint=summary(self.home, self.run)["delivery_fingerprint"]
        )

        def preview(code, fields):
            with closing(HTTPConnection(*server.server_address, timeout=4)) as c:
                c.request(
                    "POST",
                    "/api/projects/summary",
                    json.dumps({"id": self.run, "preview": fields}),
                    {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{server.server_port}"},
                )
                response = c.getresponse()
                body = response.read()
                self.assertEqual(response.status, code, body[:100])
                self.assertEqual(response.getheader("Cache-Control"), "no-store")
                return json.loads(body)

        preview(400, {})
        preview(400, {**guard, "expected_revision": 2})
        preview(400, {**guard, "expected_fingerprint": "0" * 64})
        paper = preview(200, guard)
        self.assertEqual(paper, json.loads(self.files("report")["delivery.json"])["article"])
        self.assertNotIn("PRIVATE_", str(paper))
        self.assertNotIn(str(self.home), str(paper))
        send(400, "report", expected_revision=2, expected_fingerprint=guard["expected_fingerprint"])
        with send(200, "project", **guard) as data:
            self.assertIn("main/Main.lean", data.namelist())
        self.db.execute("UPDATE run SET state='blocked'")
        self.db.commit()
        send(400, "project")
        send(400, "report", **guard)
        preview(400, guard)
        with send(200, "report") as data:
            self.assertIn("阶段记录", data.read("delivery.md").decode())
