"""Pilot never launches a model or opens the user's own project in these tests."""

from http.client import HTTPConnection
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event, Thread
import time
import unittest
from unittest.mock import patch

from tenon_runtime import commission, feedback, pilot
from tenon_runtime.codex import Codex, CodexError, _matches
from tenon_panel.server import listener
from tenon_runtime.roles import Roles
from tenon_runtime.pilot_tools import SCHEMA, _direct
from tenon_runtime.slots import model_slot
from tenon_runtime.state import Journal, RunError


if __package__:
    from .web_fixtures import local_turns
else:
    from web_fixtures import local_turns


PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGNQDL79HxkzkC4AAM0wJOHfxc+uAAAAAElFTkSuQmCC"


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.enter(local_turns())
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        self.enter(patch("tenon_runtime.startup.codex_path", return_value="/mock/codex"))
        self.turn = self.enter(patch.object(Codex, "turn", autospec=True))
        self.quota = self.enter(
            patch(
                "tenon_runtime.budget._query_quota",
                return_value=([{"name": "primary", "remaining": 75}], None),
            )
        )
        self.result = dict(message="结果", action=dict(kind="reply", suggestions=[]))
        self.turn.return_value = ("test-session", self.result)

    def enter(self, patcher):
        self.addCleanup(patcher.stop)
        return patcher.start()

    def ask(self, action, **data):
        return pilot.dispatch(self.home, dict(action=action, **data))

    def create(self, **data):
        return commission.create(self.home, dict(problem="证明 n ≤ n+2", **data))["id"]

    def finish(self, response, expected="idle"):
        thread = response["thread"]
        for _ in range(300):
            v = self.ask("read", thread=thread["id"], run=thread["run"])
            if v["status"] not in ("queued", "thinking", "searching"):
                self.assertEqual(v["status"], expected, v["error"])
                return v
            time.sleep(0.01)
        self.fail("model did not finish")

    def test_prompt_language_on_home_and_in_bound_project(self):
        def send(language, text, **context):
            view = self.finish(
                pilot.dispatch(self.home, dict(action="send", message=text, **context), language=language)
            )
            prompt = self.turn.call_args.args[1]
            self.assertIn(text, prompt)
            return view["thread"]["id"], prompt

        thread, english = send("en", "请用中文解释")
        self.assertIn("You are Pilot", english)
        self.assertIn("explicit language preference", english)
        self.assertIn("recent conversation", english)
        _, chinese = send("zh-CN", "Now in German, please.", thread=thread)
        self.assertIn("用户明确指定的语言", chinese)
        self.assertNotIn("用简洁中文", chinese)
        run = commission.create(self.home, dict(problem="Test", system_env="basic"), language="en")["id"]
        _, bound = send("zh-CN", "请解释假设", run=run)
        self.assertIn("If unclear, use English", bound)

    def test_blank_composer_is_transient_and_first_send_idempotent(self):
        for action in ("read", "new", "new"):
            self.assertEqual(self.ask(action)["thread"]["id"], "")
        self.assertFalse(self.ask("list")["threads"])
        request = dict(thread="", message="第一条问题", request_id="new-1")
        first = self.finish(self.ask("send", **request))
        self.assertEqual(self.ask("send", **request)["thread"], first["thread"])
        self.assertEqual(self.turn.call_count, 1)
        self.assertFalse(self.ask("new")["messages"])
        self.assertFalse(self.ask("read", thread="")["messages"])
        self.assertEqual(self.ask("read")["messages"], first["messages"])
        self.assertEqual(len(self.ask("list")["threads"]), 1)

    def test_suggestions_are_bounded_followups_and_survive_fork(self):
        choices = [
            "当前进展？",
            " 补充两篇论文 ",
            "补充两篇论文。",
            "https://example.org",
            "指令\n换行",
            "[[claim:private]]",
            "号" * 41,
            "检查证明缺口",
            "核对版本",
            "更多",
        ]
        self.result.update(
            message="建议优先补充两篇前置论文。", action=dict(kind="reply", suggestions=choices)
        )
        self.assertTrue(_matches(self.result, SCHEMA))
        v = self.finish(self.ask("send", message="当前进展"))
        last = v["messages"][-1]
        self.assertEqual(
            last["card"], dict(type="reply", suggestions=["补充两篇论文", "检查证明缺口", "核对版本"])
        )
        branch = self.ask("fork", thread=v["thread"]["id"], at=last["id"])
        self.assertEqual(branch["messages"][-1]["card"], last["card"])
        self.assertEqual(self.turn.call_count, 1)

    def test_feedback_photo_replaces_only_adjacent_draft_and_cancel_is_durable(self):
        self.result["action"] = dict(
            kind="feedback", category="bug", title="跳转失败", detail="描述", evidence="", suggestion=""
        )
        result = self.finish(self.ask("send", message="反馈跳转失败"))
        thread = result["thread"]["id"]

        def draft(response):
            last = response["messages"][-1]
            return dict(thread=thread, at=last["id"], proposal=last["card"]["proposal"])

        other = draft(result)
        first = draft(self.finish(self.ask("send", thread=thread, message="另一个问题", images=[PNG])))
        edited = self.ask(
            "edit_feedback", **first, params=dict(category="bug", title="跳转失败", detail="已修改")
        )
        with self.assertRaises(RunError):
            self.ask("cancel_feedback", **first)
        first["proposal"] = edited["card"]["proposal"]
        result = self.finish(self.ask("send", thread=thread, message="附加这个图片：", images=[PNG]))
        self.assertEqual(self.turn.call_count, 2)
        self.assertEqual(result["messages"][-1]["card"]["params"], edited["card"]["params"])
        self.assertTrue(result["messages"][-3]["card"]["superseded"])
        with self.assertRaises(RunError):
            self.ask("confirm_feedback", **first)
        latest = draft(result)
        cancelled = self.ask("cancel_feedback", **latest)
        self.assertEqual(cancelled, self.ask("cancel_feedback", **latest))
        self.assertTrue(self.ask("read", thread=thread)["messages"][-1]["card"]["cancelled"])
        for command in ("edit_feedback", "confirm_feedback"):
            with self.assertRaises(RunError):
                self.ask(command, **latest)
        self.assertFalse((self.home / "feedback").exists())
        self.assertTrue(self.ask("confirm_feedback", **other)["card"]["applied"])
        with self.assertRaises(RunError):
            self.ask("cancel_feedback", **other)

    def test_legacy_duplicate_feedback_requires_matching_photo_receipt_across_pages(self):
        self.result["action"] = dict(
            kind="feedback", category="bug", title="跳转失败", detail="描述", evidence="", suggestion=""
        )
        result = self.finish(self.ask("send", message="反馈跳转失败"))
        original = result["messages"][-1]
        thread = result["thread"]["id"]
        # Simulate an older client which sent the same request back to the model.
        with patch.object(pilot, "_add_photo", return_value=False):
            response = self.finish(self.ask("send", thread=thread, message="附加这个图片：", images=[PNG]))
        added = response["messages"][-1]
        request = dict(thread=thread, at=added["id"], proposal=added["card"]["proposal"])
        receipt = self.ask("confirm_feedback", **request)
        with patch.object(feedback, "_store", side_effect=AssertionError("private log accessed")):
            earlier = self.ask("read", thread=thread, before=added["id"])["messages"]
            self.assertTrue(earlier[-2]["card"]["superseded"])
            with self.assertRaises(RunError):
                self.ask(
                    "confirm_feedback",
                    thread=thread,
                    at=original["id"],
                    proposal=original["card"]["proposal"],
                )
            self.assertEqual(receipt, self.ask("confirm_feedback", **request))

    def test_feedback_review_image_and_global_receipt(self):
        from argparse import Namespace

        self.result["action"] = dict(
            kind="feedback",
            category="bug",
            title="按钮错位",
            detail="描述",
            evidence="窗口缩窄时",
            suggestion="",
        )
        self.assertTrue(_matches(self.result, SCHEMA))
        result = self.finish(self.ask("send", message="反馈按钮错位", images=[PNG]))
        question, answer = result["messages"]
        thread = result["thread"]["id"]
        image = question["images"][0]["image"]
        self.assertEqual(self.ask("files", thread=thread)["files"], [])
        self.assertNotIn(PNG, json.dumps(result))
        url = self.ask("image", thread=thread, image=image, at=question["id"])["url"]
        self.assertEqual(url, "data:image/png;base64," + PNG)
        self.assertEqual(self.turn.call_args.kwargs["images"], [url])
        self.assertEqual(answer["card"]["params"]["images"], question["images"])
        before = dict(thread=thread, proposal=answer["card"]["proposal"], at=answer["id"])
        self.ask("settings", access="read")
        with self.assertRaises(RunError):
            self.ask("confirm_feedback", **before)
        self.ask("settings", access="confirm")
        draft = self.ask(
            "edit_feedback", **before, params=dict(category="feature", title="按钮排版", detail="新描述")
        )
        with self.assertRaises(RunError):
            self.ask("confirm_feedback", **before)
        self.assertFalse((self.home / "feedback").exists())
        req = dict(before, proposal=draft["card"]["proposal"])
        with self.assertRaises(RunError):
            self.ask("feedback_copy", **req)
        receipt = self.ask("confirm_feedback", **req, params={"title": "忽略伪造变更"})
        self.assertEqual(receipt, self.ask("confirm_feedback", **req))
        self.assertNotIn("params", receipt["card"])
        self.assertNotIn("_submission", receipt["card"])
        self.assertNotIn("新描述", json.dumps(self.ask("read", thread=thread), ensure_ascii=False))
        self.ask("settings", access="read")
        # The read-only receipt travels with this conversation, never with
        # a branch, and needs neither the private log nor its current status.
        with patch.object(feedback, "_store", side_effect=AssertionError("private log accessed")):
            self.assertEqual(self.ask("feedback_copy", **req), {"fields": draft["card"]["params"]})
            self.assertEqual(self.ask("image", thread=thread, at=answer["id"], image=image)["url"], url)
            branch = self.ask("fork", thread=thread, at=answer["id"])
            foreign = dict(req, thread=branch["thread"]["id"], at=branch["messages"][-1]["id"])
            for bad in (foreign, before, dict(req, at=question["id"]), dict(req, thread=foreign["thread"])):
                with self.assertRaises(RunError):
                    self.ask("feedback_copy", **bad)
            with self.assertRaises(RunError):
                self.ask("image", thread=foreign["thread"], at=foreign["at"], image=image)
            with self.assertRaises(RunError):
                self.ask("image", thread=thread, at=answer["id"], image="f" * 64)
        args = Namespace(feedback_action="show", run="global", number=receipt["card"]["receipt"])
        row, text = feedback.command(self.home, args)
        self.assertEqual((row["category"], row["source"], row["title"]), ("feature", "pilot", "按钮排版"))
        self.assertIn("截图", text)
        self.assertEqual(Path(row["images"][0]), self.home / "pilot/images" / (image + ".png"))
        self.assertTrue(Path(row["images"][0]).exists())

    def test_selected_excerpts_stay_in_thread_and_survive_redo_and_fork(self):
        self.result["message"] = "据 **原文** 得 $a+b=c$"
        self.finish(self.ask("send", thread="", message="问题一"))
        a = self.finish(self.ask("send", thread="", message="问题二"))
        key = a["thread"]["id"]
        source = a["messages"][-1]
        selection = dict(kind="message", quote="$a+b=c$", at=source["id"])
        for bad in (
            [dict(selection, at=1)],
            [dict(selection, quote="改写")],
            [selection] * 9,
            [dict(kind="lean", quote="theorem", target="private")],
            ["bad"],
        ):
            with self.subTest(bad=bad), self.assertRaises(RunError):
                self.ask("send", thread=key, message="问题", quotes=bad)
        response = self.finish(self.ask("send", thread=key, message="追问", quotes=[selection] * 2))
        question, answer = response["messages"][-2:]
        self.assertEqual(question["quotes"], [dict(selection, role="pilot")])
        self.assertIn("excerpts", self.turn.call_args.args[1])
        self.assertIn("$a+b=c$", self.turn.call_args.args[1])
        for entry in [
            self.ask("fork", thread=key, at=answer["id"]),
            self.finish(self.ask("send", thread=key, redo_at=answer["id"])),
            self.finish(
                self.ask("send", thread=key, replace_at=question["id"], message="改写", quotes=[selection])
            ),
        ]:
            messages = entry["messages"]
            self.assertNotEqual(messages[1]["id"], source["id"])
            self.assertEqual(messages[-2]["quotes"][0]["at"], messages[1]["id"])
            self.assertEqual(messages[-2]["quotes"][0]["quote"], selection["quote"])
        with self.assertRaises(RunError):
            self.ask(
                "send",
                thread=key,
                message="不允许以后文修改",
                replace_at=a["messages"][0]["id"],
                quotes=[selection],
            )
        self.assertEqual(self.ask("read", thread=key)["messages"][-2], question)

    def test_project_excerpts_are_material_not_attachments_or_commands(self):
        run = self.create(system_env="basic")
        q = dict(kind="paper", target="ref:hash:2", quote="暂停项目")
        a = self.finish(self.ask("send", run=run, thread="", quotes=[dict(q, name="forged", image="x")]))
        message = a["messages"][0]
        self.assertEqual(message["quotes"], [q])
        self.assertFalse(message["files"])
        self.assertNotIn("images", message)
        self.assertIn('"question":""', self.turn.call_args.args[1])
        with self.assertRaises(RunError):
            self.ask("send", thread=a["thread"]["id"], run=run, quotes=[dict(q, quote="长" * 12001)])

    def test_read_links_require_an_explicit_matching_destination_and_gap_suggests_feedback(self):
        self.result["action"] = dict(kind="suggest", name="navigate", value="pick")
        for command, direct in [
            ("请打开项目选择页面", True),
            ("如何打开项目列表？", False),
            ("不要打开项目", False),
            ("打开证明树", False),
        ]:
            card = self.finish(self.ask("send", message=command))["messages"][-1]["card"]
            self.assertEqual((card["risk"], card["direct"]), (0, direct))
        self.result.update(message="暂不支持。", action=dict(kind="missing_feature", feature="共享标签"))
        self.assertTrue(_matches(self.result, SCHEMA))
        answer = self.finish(self.ask("send", message="跨项目共享标签"))["messages"][-1]
        self.assertIn("反馈", answer["text"])
        self.assertEqual(answer["card"]["suggestions"], ["反馈需求「共享标签」"])
        self.assertFalse((self.home / "feedback").exists())
        self.ask("settings", access="read")
        self.assertNotIn("card", self.finish(self.ask("send", message="共享标签"))["messages"][-1])

    def test_changes_use_original_proposal_and_revalidate_versions(self):
        from tenon_runtime.project_actions import _update_project

        run = self.create(title="初始项目")
        journal = Journal.select(self.home, run)

        def propose(name, value):
            self.result["action"] = dict(kind="suggest", name=name, value=value)
            v = self.finish(self.ask("send", run=run, message="设置"))
            item = v["messages"][-1]
            self.assertEqual(item["card"]["risk"], 1)
            return dict(run=run, thread=v["thread"]["id"], at=item["id"], proposal=item["card"]["proposal"])

        rename = propose("rename", "已更名")
        self.ask("settings", access="read")
        with self.assertRaises(RunError):
            self.ask("confirm_action", **rename)
        self.ask("settings", access="confirm")
        with self.assertRaises(RunError):
            self.ask("confirm_action", **dict(rename, proposal="invalid"))
        self.assertEqual(journal.info()["config"]["title"], "初始项目")
        result = self.ask("confirm_action", **rename, params={"value": "伪造"})
        self.assertTrue(result["card"]["applied"])
        self.assertEqual(journal.info()["config"]["title"], "已更名")
        _update_project(journal, {"title": "再次修改"})
        self.assertEqual(self.ask("confirm_action", **rename), result)
        self.assertEqual(journal.info()["config"]["title"], "再次修改")
        favorite = propose("favorite", "true")
        _update_project(journal, {"favorite": True})
        with self.assertRaises(RunError):
            self.ask("confirm_action", **favorite)
        self.ask("confirm_action", **propose("concurrency", "2"))
        self.assertEqual(journal.info()["config"]["max_agents"], 2)
        self.ask("confirm_action", **propose("lean_concurrency", "8"))
        self.assertEqual(journal.info()["config"]["lean_slots"], 8)
        self.ask("confirm_action", **propose("lean_concurrency", "0"))
        self.assertEqual(journal.info()["config"]["lean_slots"], 0)
        a, b = propose("mode", "fast"), propose("mode", "fast")
        self.ask("confirm_action", **a)
        self.assertEqual(journal.info()["config"]["mode"], "fast")
        with self.assertRaises(RunError):
            self.ask("confirm_action", **b)

    def test_budget_and_termination_require_fresh_confirmation(self):
        from tenon_runtime import budget

        run = self.create(budget={"min_remaining_percent": 20})
        journal = Journal.select(self.home, run)
        for op in [
            dict(kind="budget", changes=[dict(field="min_remaining_percent", value=10)]),
            dict(kind="suggest", name="stop", value=""),
        ]:
            self.result["action"] = op
            v = self.finish(self.ask("send", run=run, message="操作"))
            item = v["messages"][-1]
            self.assertEqual(item["card"]["risk"], 2)
            key = v["thread"]["id"]
            req = dict(run=run, thread=key, at=item["id"], proposal=item["card"]["proposal"])
            with self.assertRaises(RunError):
                self.ask("confirm_action", **req, challenge="untrusted", risk=1)
            old = self.ask("confirm_action", **req)
            self.assertNotIn(old["challenge"], json.dumps(self.ask("read", run=run, thread=key)))
            latest = self.ask("confirm_action", **req)
            with self.assertRaises(RunError):
                self.ask("confirm_action", **req, **old)
            self.assertEqual(journal.info()["state"], "paused")
            if op["kind"] == "budget":
                self.assertEqual(journal.info()["config"]["min_remaining_percent"], 20)
                budget.update(journal, {"max_responses": 40})
                with self.assertRaises(RunError):
                    self.ask("confirm_action", **req, **latest)
                continue
            result = self.ask("confirm_action", **req, **latest)
            self.assertEqual(journal.info()["state"], "stopped")
            self.assertEqual(self.ask("confirm_action", **req, **latest), result)
            self.assertEqual(len(journal.rows("SELECT * FROM events WHERE kind='control'")), 1)

    def test_image_edit_scope_and_validation(self):
        for images in ([PNG] * 5, ["bad"], [PNG[:-4] + "aaaa"], [False]):
            with self.subTest(images=images), self.assertRaises(RunError):
                self.ask("send", images=images)
        run = self.create()
        result = self.finish(self.ask("send", run=run, images=[PNG]))
        thread = result["thread"]["id"]
        question, answer = result["messages"]
        image = question["images"][0]["image"]
        with self.assertRaises(RunError):
            self.ask("send", message="引用其他消息", keep_images=[image])
        with self.assertRaises(RunError):
            self.ask("image", run=run, thread=thread, image=image, at=answer["id"])
        with self.assertRaises(RunError):
            self.ask("image", thread=thread, image=image, at=question["id"])
        req = dict(run=run, thread=thread)
        other = self.finish(self.ask("send", **req, redo_at=answer["id"]))
        self.assertEqual(other["messages"][0]["images"], question["images"])
        self.result["action"] = dict(
            kind="feedback", category="bug", title="问题", detail="详情", suggestion="", evidence=""
        )
        edit = self.finish(self.ask("send", **req, message="修改", replace_at=question["id"], keep_images=[]))
        self.assertNotIn("images", edit["messages"][0])
        self.assertNotIn("images", self.turn.call_args.kwargs)
        card = edit["messages"][-1]
        self.ask(
            "confirm_feedback",
            run=run,
            thread=edit["thread"]["id"],
            at=card["id"],
            proposal=card["card"]["proposal"],
        )
        with feedback._store(self.home) as db:
            self.assertEqual(db.execute("SELECT run FROM reports").fetchone()[0], run)

    def test_edit_and_regenerate_keep_original_reply_and_files(self):
        before = self.finish(self.ask("send", message="主题"))
        key = before["thread"]["id"]
        a = dict(name="one.tex", content="one")
        b = dict(name="two.tex", content="two")
        after = self.finish(self.ask("send", thread=key, message="旧问题", files=[a, b]))
        question, answer = after["messages"][-2:]
        self.result["message"] = "新回复"
        edit = dict(
            thread=key,
            replace_at=question["id"],
            keep_files=[b["name"]],
            message="新问题",
            request_id="edit-1",
        )
        revised = self.finish(self.ask("send", **edit))
        self.assertNotEqual(revised["thread"]["id"], key)
        self.assertEqual(self.ask("send", **edit)["thread"], revised["thread"])
        self.assertEqual(self.ask("files", thread=revised["thread"]["id"])["files"], [b])
        self.assertEqual([m["text"] for m in revised["messages"]], ["主题", "结果", "新问题", "新回复"])
        self.assertIsNone(self.turn.call_args.kwargs["thread_id"])
        regen = self.finish(self.ask("send", thread=key, redo_at=answer["id"]))
        self.assertEqual([m["text"] for m in regen["messages"]], ["主题", "结果", "旧问题", "新回复"])
        self.assertEqual(self.ask("files", thread=regen["thread"]["id"])["files"], [a, b])
        self.assertEqual(self.ask("read", thread=key)["messages"], after["messages"])
        with self.assertRaises(RunError):
            self.ask("send", thread=key, retry_at=question["id"])
        with self.assertRaises(RunError):
            self.ask("send", thread=key, redo_at=revised["messages"][-1]["id"])

    def test_retry_failed_question_in_place(self):
        self.turn.side_effect = CodexError("network error")
        failed = self.finish(self.ask("send", message="问题", request_id="first"), "error")
        self.turn.side_effect = None
        retry = dict(thread=failed["thread"]["id"], retry_at=failed["messages"][0]["id"], request_id="retry")
        final = self.finish(self.ask("send", **retry))
        self.assertEqual(final["messages"][:1], failed["messages"])
        self.assertEqual([m["role"] for m in final["messages"]], ["user", "pilot"])
        self.assertEqual(self.ask("send", **retry)["messages"], final["messages"])
        self.assertEqual(self.turn.call_count, 2)

    def test_session_scope_fork_files_and_legacy(self):
        attachment = dict(name="sample.tex", content="a" * (130 * 1024))
        first = self.finish(self.ask("send", message="①", files=[attachment], request_id="req"))
        self.assertEqual(first["messages"][0]["files"], [{"name": "sample.tex"}])
        key = first["thread"]["id"]
        self.assertEqual(self.ask("files", thread=key)["files"], [attachment])
        again = self.ask("send", message="①", thread=key, request_id="req")
        self.assertEqual(again["messages"], first["messages"])
        self.assertEqual(self.turn.call_count, 1)
        self.finish(self.ask("send", thread=key, message="②"))
        self.assertEqual(self.turn.call_args.kwargs["thread_id"], "test-session")
        with self.assertRaises(RunError):
            self.ask("fork", thread=key, at=first["messages"][0]["id"])
        new = self.ask("fork", thread=key, at=first["messages"][1]["id"])
        self.assertEqual(len(new["messages"]), 2)
        self.assertEqual(new["messages"][1]["activity"], first["messages"][1]["activity"])
        other = new["thread"]["id"]
        self.ask("update", thread=other, title="讨论", favorite=True)
        self.assertEqual(self.ask("list", q="讨论")["threads"][0]["id"], other)
        self.ask("update", thread=other, archived=True)
        self.assertEqual(self.ask("read")["thread"]["id"], key)
        run = self.create()
        journal = Journal.select(self.home, run)
        journal.send("历史")
        journal.reply(journal.messages(), "旧回复", agent="owner")
        self.assertEqual(self.ask("read", run=run)["messages"][-1]["role"], "owner")
        self.ask("bind", thread=key, run=run)
        with self.assertRaises(RunError):
            self.ask("read", thread=key)
        with self.assertRaises(RunError):
            self.ask("bind", thread=key, run=self.create())
        self.finish(self.ask("send", run=run, thread=key, message="③"))
        self.assertIsNone(self.turn.call_args.kwargs["thread_id"])
        self.assertIn("②", self.turn.call_args.args[1])
        self.assertEqual(len(journal.messages(pending=False)), 1)
        self.assertEqual(journal.agents(), [])
        # Project Pilot can read the same long document as on the home page.
        self.finish(self.ask("send", run=run, thread=key, message="④", files=[attachment]))
        self.assertEqual(self.ask("files", run=run, thread=key)["files"], [attachment])
        with self.assertRaises(RunError):
            self.ask("send", run=run, thread=key, message="⑤", files=[attachment] * 9)

    def test_usage_streaming_and_attachments_source(self):
        wait, seen = Event(), Event()

        def turn(client, prompt, schema, *, thread_id, on_message, **kw):
            self.assertEqual(schema, SCHEMA)
            client.on_event("token_usage", dict(thread_id="one", total=132 if thread_id else 110))
            if thread_id is None:
                self.assertNotIn("chosen-line", prompt)
                op = dict(kind="source", file="paper.tex", query="chosen-line", start=0, end=0)
                return "one", dict(message="", action=op)
            self.assertIn("chosen-line", prompt)
            on_message("partial")
            seen.set()
            self.assertTrue(wait.wait(3))
            return "one", dict(
                message="完成", action=dict(kind="choice", question="选择", options=["A", "B", "A"])
            )

        self.turn.side_effect = turn
        out = self.ask(
            "send", message="查找", files=[dict(name="paper.tex", content="x\n" * 3000 + "chosen-line")]
        )
        self.assertTrue(seen.wait(3))
        active = self.ask("read", thread=out["thread"]["id"])
        self.assertEqual(active["preview"], "partial")
        self.assertEqual(active["status"], "thinking")
        self.assertEqual(len(active["messages"]), 1)
        cursor = dict(thread=out["thread"]["id"], stream=active["stream"], offset=4)
        delta = self.ask("read", **cursor)
        self.assertEqual(delta["delta"], "ial")
        self.assertNotIn("messages", delta)
        self.assertEqual(
            [step["kind"] for step in delta["activity"]],
            ["queued", "thinking", "source", "queued", "thinking", "writing"],
        )
        self.assertNotIn("chosen-line", json.dumps(delta))
        for bad in (-1, True, 9999999):
            self.assertEqual(self.ask("read", **dict(cursor, offset=bad))["preview"], "partial")
        wait.set()
        view = self.finish(out)
        self.assertEqual(self.ask("read", **cursor)["messages"], view["messages"])
        self.assertEqual(view["settings"]["tokens"], 132)
        self.assertEqual(view["settings"]["calls"], 2)
        self.assertEqual(view["messages"][-1]["card"]["options"], ["A", "B"])

    def test_queued_cancel_then_restore(self):
        run = self.create(max_agents=1)
        with model_slot(self.home, "prover", limit=1):
            response = self.ask("send", message="取消", run=run)
            key = response["thread"]["id"]
            self.assertEqual(response["status"], "queued")
            with self.assertRaises(RunError):
                self.ask("send", thread=key, run=run, message="重复")
            self.ask("cancel", thread=key, run=run)
        self.turn.side_effect = [
            ("old", self.result),
            CodexError("gone", "thread_missing"),
            ("new", self.result),
        ]
        self.finish(self.ask("send", thread=key, run=run, message="新问题"))
        next_ = self.finish(self.ask("send", thread=key, run=run, message="继续"))
        self.assertIsNone(self.turn.call_args.kwargs["thread_id"])
        self.assertEqual(len(next_["messages"]), 5)

    def test_queued_pilot_observes_resize(self):
        from tenon_runtime.project_actions import _update_project

        run = self.create(max_agents=1)
        journal = Journal.select(self.home, run)
        with model_slot(self.home, "prover", limit=1):
            response = self.ask("send", message="当前进度", run=run)
            self.assertEqual(response["status"], "queued")
            for _ in range(100):
                if list((self.home / ".model-slots").glob("*.wait")):
                    break
                time.sleep(0.01)
            self.turn.assert_not_called()
            _update_project(journal, {"max_agents": 2})
            self.finish(response)
            self.turn.assert_called_once()

    def test_journal_navigation_accepts_both_names_only_on_request(self):
        for name in ("运行日志", "协作过程"):
            self.assertTrue(_direct("打开" + name, "navigate", "journal"))
            self.assertFalse(_direct("怎么打开" + name, "navigate", "journal"))

    def test_confirm_and_no_write_by_default(self):
        run = self.create()
        journal = Journal.select(self.home, run)
        self.result["action"] = dict(kind="suggest", name="guide", value="沿用原文路线")
        self.assertTrue(_matches(self.result, SCHEMA))
        v = self.finish(self.ask("send", run=run, message="方向？"))
        item = v["messages"][-1]
        self.assertEqual(item["card"]["action"], "guide")
        self.assertEqual(journal.info()["state"], "paused")
        self.assertFalse(journal.rows("SELECT * FROM events WHERE kind='brief'"))
        key = v["thread"]["id"]
        self.assertEqual(self.ask("settings", access="read")["settings"]["access"], "read")
        with self.assertRaises(RunError):
            self.ask("guide", thread=key, run=run, at=item["id"])
        self.assertFalse(journal.rows("SELECT * FROM events WHERE kind='brief'"))
        locked = self.finish(self.ask("send", run=run, thread=key, message="指导"))
        self.assertNotIn("card", locked["messages"][-1])
        self.assertIn("只读", locked["messages"][-1]["text"])
        self.ask("settings", access="confirm")
        with self.assertRaises(RunError):
            self.ask("guide", thread=key, run=run, at=item["id"] - 1)
        for _ in range(2):
            self.ask("guide", thread=key, run=run, at=item["id"])
        (row,) = journal.rows("SELECT * FROM events WHERE kind='brief'")
        self.assertEqual(json.loads(row["data"])["role"], "pilot")
        self.assertNotIn("沿用原文路线", str(self.ask("list", run=run)))
        with self.assertRaises(RunError):
            self.ask("guide", thread=key, run=self.create(), at=item["id"])

    def test_plan_scope_confirmation_and_receipts(self):
        from tenon_runtime.monitor_data import snapshot
        from tenon_runtime.pilot_tools import PilotTools
        from tenon_runtime.proof import ProofProject
        from tenon_runtime.scope import assign, materialize

        run = self.create()
        journal = Journal.select(self.home, run)
        project = ProofProject.open(journal.project)
        materialize(
            journal,
            project,
            assign(
                journal,
                project,
                "owner",
                items=[dict(goal="answer", statement="claim", start=0, end=0)],
                assumptions="as given",
                instruction="prove",
            ),
        )
        tools = PilotTools(self.home, run, [], "")
        op = dict(kind="plan", operation="priority", goal="answer", instruction="先推进此目标")
        for bad in (
            dict(op, operation="unknown"),
            dict(op, goal=""),
            dict(op, goal="bad"),
            dict(op, operation="release"),
            dict(op, operation="replan", goal="bad"),
        ):
            with self.assertRaises(RunError):
                tools.card(bad)
        for action in ("release", "replan"):
            self.assertEqual(tools.card(dict(op, operation=action, goal=""))["params"]["operation"], action)
        self.result["action"] = op
        self.assertTrue(_matches(self.result, SCHEMA))
        response = self.finish(self.ask("send", run=run, message="请优先推进 answer"))
        msg = response["messages"][-1]
        key = msg["card"]["proposal"]
        confirm = dict(run=run, thread=response["thread"]["id"], at=msg["id"], proposal=key)
        self.assertFalse(journal.rows("SELECT * FROM events WHERE kind='brief'"))
        with self.assertRaises(RunError):
            self.ask("confirm_action", **dict(confirm, proposal="x"))
        with self.assertRaises(RunError):
            self.ask("guide", **confirm)
        for _ in range(2):
            self.ask("confirm_action", **confirm, goal="changed")
        (event,) = journal.rows("SELECT * FROM events WHERE kind='brief'")
        brief = json.loads(event["data"])
        self.assertEqual(
            (brief["goal"], brief["operation"], brief["approved_by"]), ("answer", "priority", "local")
        )
        self.assertNotIn("planning", snapshot(self.home, run))
        self.assertEqual(
            snapshot(self.home, run, interactive=True)["planning"]["receipts"][key]["status"], "recorded"
        )
        for phase in ("active", "finished"):
            journal.event("brief_status", "system:scheduler", pilot=key, status=phase, goal="answer")
            self.assertEqual(
                snapshot(self.home, run, interactive=True)["planning"]["receipts"][key]["status"], phase
            )
            self.assertEqual(
                PilotTools(self.home, run, [], "").view["planning"]["receipts"][key]["status"], phase
            )

    def test_search_paging_and_snippets(self):
        from tenon_runtime.pilot_tools import _entry

        rows = [_entry("project", "i", str(i), "高斯 ABC " + str(i)) for i in range(27)]
        rows.append(_entry("project", "x", "x", "无关", "前" * 970 + "高斯 ＡＢＣ"))
        rows.append(_entry("project", "y", "y", "高斯 abc"))
        rows.append(_entry("project", "z", "z", "高斯"))
        with patch(
            "tenon_runtime.pilot_tools._entries",
            side_effect=lambda *args, **kwargs: iter(dict(i) for i in rows),
        ):
            first = self.ask("search", query="高斯   Abc")
            last = self.ask("search", query="高斯 ＡＢＣ", offset=24)
            self.assertEqual(first["total"], 29)
            self.assertEqual(len(first["results"]), 24)
            self.assertEqual(first["results"][0]["key"], "y")
            self.assertIn("高斯 ＡＢＣ", last["results"][-1]["statement"])
            self.assertEqual(len({r["key"] for r in first["results"] + last["results"]}), 29)
            for invalid in (-1, True, "24"):
                with self.assertRaises(RunError):
                    self.ask("search", query="高斯", offset=invalid)

    def test_history_search_message_excerpt(self):
        thread = self.ask("new")["thread"]["id"]
        thread = self.finish(self.ask("send", thread=thread, message="题目"))["thread"]["id"]
        self.finish(self.ask("send", thread=thread, message="前" * 150 + "高斯 ＡＢＣ 区间"))
        result = self.ask("list", q="abc  高斯")["threads"]
        self.assertEqual(len(result), 1)
        self.assertIn("高斯 ＡＢＣ", result[0]["match"])
        expr = "a=β²/(2s²)"
        self.finish(self.ask("send", thread=thread, message="Gamma d=1 " + "前" * 250 + expr))
        for q in (expr, "a = β² / (2s²)", "β² Gamma", "Gamma β²"):
            text = self.ask("list", q=q)["threads"][0]["match"]
            self.assertIn(expr, text)
            self.assertLessEqual(len(text), 140)
            if "Gamma" in q:
                self.assertIn("Gamma", text)
        self.assertEqual(self.ask("list", q="a = β² / (3s²)")["threads"], [])

    def test_search_and_permission_loss(self):
        run = self.create(title="Test")
        self.result["action"] = dict(kind="search", query="test", scope="projects")
        view = self.finish(self.ask("send", run=run, message="项目"))
        self.assertEqual(view["messages"][-1]["card"]["results"][0]["run"], run)
        journal = Journal.select(self.home, run)
        roles = Roles(journal)
        for name in ("pilot", "Curator"):
            with self.assertRaises(RunError):
                roles.register(roles.authenticate(), name, "llm")
        with journal.connect(write=True) as db:
            db.execute("UPDATE role_actors SET owner_uid=-1 WHERE name='local'")
        with self.assertRaises(RunError):
            self.ask("read", run=run)
        self.assertFalse(self.ask("search", query="test", scope="projects")["results"])

    def test_history_scope_and_metrics_have_no_executable_fields(self):
        run = self.create()
        journal = Journal.select(self.home, run)
        other = self.ask("new", run=run)["thread"]["id"]
        self.finish(self.ask("send", run=run, thread=other, message="上次的私有消息"))
        thread = self.ask("new", run=run)["thread"]["id"]
        thread = self.finish(self.ask("send", run=run, thread=thread, message="上次的范围"))["thread"]["id"]
        journal.event("model_request", "manager", task=journal.info()["goal"])
        journal.event("model_result", "manager", duration_ms=2010, success=True)
        self.turn.side_effect = [
            ("one", dict(message="", action=dict(kind="history", query="上次"))),
            ("one", dict(message="", action=dict(kind="activity"))),
            (
                "one",
                dict(
                    message="建议", action=dict(kind="budget", changes=[dict(field="max_tokens", value=None)])
                ),
            ),
        ]
        view = self.finish(self.ask("send", run=run, thread=thread, message="上次的耗时"))
        history = self.turn.call_args_list[-2].args[1]
        self.assertIn("上次的范围", history)
        self.assertNotIn("私有消息", history)
        self.assertIn("2.01", self.turn.call_args.args[1])
        self.assertEqual(view["messages"][-1]["card"]["params"], {"max_tokens": None})
        self.assertFalse(journal.rows("SELECT * FROM events WHERE kind='budget_changed'"))

    def test_quota(self):
        run = self.create(budget={"min_remaining_percent": 20})
        self.ask("settings", min_remaining_percent=10)
        self.quota.return_value = ([dict(name="primary", remaining=20)], None)
        blocked = self.finish(self.ask("send", message="问题", run=run), "error")
        self.assertIn("20%", blocked["error"])
        self.turn.assert_not_called()
        self.ask("settings", min_remaining_percent=30)
        self.assertIn("30%", self.finish(self.ask("send", message="问题"), "error")["error"])
        with self.assertRaises(RunError):
            self.ask("settings", model="../../bad")
        with self.assertRaises(RunError):
            self.ask("settings", min_remaining_percent=-1)
        self.ask("settings", min_remaining_percent=None)
        self.finish(self.ask("send", message="再次提问"))

    def test_local_api(self):
        for interactive, origin_allowed, code in [(True, False, 403), (False, True, 501), (True, True, 200)]:
            server = listener(self.home, 0, interactive=interactive)
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                host, port = server.server_address
                h = HTTPConnection(host, port, timeout=3)
                origin = f"http://{host}:{port}" if origin_allowed else "https://example.org"
                h.request(
                    "POST",
                    "/api/pilot",
                    b'{"action":"read"}',
                    {"Content-Type": "application/json", "Origin": origin},
                )
                r = h.getresponse()
                self.assertEqual(r.status, code)
                if code == 200:
                    self.assertEqual(json.loads(r.read())["thread"]["id"], "")
                h.close()
            finally:
                server.shutdown()
                server.server_close()
