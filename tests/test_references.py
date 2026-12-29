"""Offline tests of project reference materials and their authorization boundaries."""

from http.client import HTTPConnection
from hashlib import sha256
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch

from tenon.portable import mount_directory
from tenon_runtime import Session, commission, documents, papers, pilot, references
from tenon_panel.server import listener
from tenon_runtime.pilot_tools import PilotTools
from tenon_runtime.proof import ProofProject
from tenon_runtime.state import Journal, RunError

if __package__:
    from .web_fixtures import META, PDF, TEX, file_alias, paper
else:
    from web_fixtures import META, PDF, TEX, file_alias, paper


ARTICLE = r"""\title{A short paper}
\author{Ada}
\section{Basics}
\begin{lemma}
\label{main}
Some bounded quantity.
\end{lemma}
\begin{thebibliography}{1}
\bibitem{abc} The first reference.
\end{thebibliography}
"""


class ReferenceTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        self.remote = {"abs/2004.02763": META, "src/2004.02763v2": TEX, "pdf/2004.02763v2": PDF}
        for p in (
            patch("tenon_runtime.startup.codex_path", return_value="disabled"),
            patch.object(documents, "_arxiv", side_effect=lambda path, **kw: self.remote[path]),
        ):
            p.start()
            self.addCleanup(p.stop)
        self.run = self.project()
        self.db = Journal.select(self.home, self.run)

    def project(self, *files):
        return commission.create(self.home, dict(problem="证明", files=list(files), system_env="basic"))["id"]

    def call(self, action, *, run=None, **args):
        return references.dispatch(self.home, dict(run=run or self.run, action=action, **args))

    def session(self, **kwargs):
        session = Session.open(self.run, home=self.home, **kwargs)
        self.addCleanup(session.close)
        return session

    def test_late_reference_content_is_not_a_web_query(self):
        from tenon_runtime.pilot_web import check_query

        tools = PilotTools(self.home, self.run, [], "检索相关论文")
        content = "This is a unique forty character private statement of our unpublished results."
        self.call("upload", file=dict(name="private.md", content=content))
        with self.assertRaises(RunError):
            check_query(content, tools, [], [])
        check_query("arXiv:2004.02763", tools, [], [])

    def test_project_papers_are_shared_between_chats_but_never_public_search_evidence(self):
        title = r"The dimension of geometric sets in $\mathbb{R}^3$"
        self.remote["abs/2004.02763"] = META.replace(b"Test &amp; proof", title.encode())
        query = "The dimension of geometric sets in R^3"
        self.call("upload", file=dict(name="main.tex", content=ARTICLE.replace("The first reference", query)))
        request = pilot._Request(self.home, self.run, "new-chat", {})

        def search(tools, q, kind="paper_search"):
            return request._research(dict(kind=kind, query=q), tools, "", "", 1, [])

        with patch("tenon_runtime.papers.search") as idx, patch("tenon_runtime.pilot_web.search") as web:
            # A mention in another paper's bibliography is not an attached full text.
            with self.assertRaisesRegex(RunError, "未联网"):
                search(PilotTools(self.home, self.run, [], "补充"), query)
            article = self.call("resolve", key="2004.02763")
            tools = PilotTools(self.home, self.run, [], "补充")
            recent = tools.context([], fresh=False)["project"]["recent_references"]
            self.assertEqual(recent[0]["id"], article["id"])
            self.assertTrue(recent[0]["parsed"])
            self.assertNotIn("content", recent[0])
            for q in (
                title,
                "Example Author " + query,
                "The dimension of geometric sets",
                r"The dimension of geometric sets in $\RR^3$",
                query.replace("R^3", "ℝ³"),
                "2004.02763v2",
            ):
                result = search(tools, q)
                self.assertEqual(result["location"], "project")
                self.assertEqual([r["id"] for r in result["results"]], [article["id"]])
            self.assertEqual(request.sources, [])
            self.assertEqual(request.searches, 0)
            self.assertEqual(request.progress()["activity"][-1]["kind"], "references")
            self.assertFalse(tools.local_papers("2004.02763v1"))
            self.assertFalse(tools.local_papers("geometric sets"))
            self.assertFalse(PilotTools(self.home, self.project(), [], "补充").local_papers(title))
            with self.assertRaisesRegex(RunError, "未联网"):
                search(tools, query + " private result")
            with self.assertRaisesRegex(RunError, "未联网"):
                search(tools, title, "web_search")
            idx.assert_not_called()
            web.assert_not_called()

    def test_upload_index_and_text_lookup_do_not_modify_proof_inputs(self):
        file = dict(name="paper.tex", content=ARTICLE)
        plan = self.db.project / "plan.json"
        before = plan.read_bytes()
        doc = self.call("upload", file=file)
        key = doc["id"]
        self.assertEqual((doc["kind"], doc["title"], doc["authors"]), ("论文", "A short paper", ["Ada"]))
        self.assertEqual(self.call("upload", file=file)["id"], key)
        self.assertEqual(len(self.call("list")["items"]), 1)
        digest = doc["files"][0]["digest"]
        index = self.call("detail", id=key)["index"][digest]
        self.assertEqual(index["refs"], [[9, r"\bibitem{abc} The first reference."]])
        self.assertIn([4, r"\begin{lemma}"], index["sections"])
        excerpt = self.call("read", id=key, label="main")
        self.assertEqual(excerpt["statement"], dict(start=4, end=7))
        (item,) = self.call("search", query="Ada quaNTity")["items"]
        self.assertEqual(item["hit"]["line"], 6)
        self.assertEqual(item["hit"]["digest"], digest)
        self.assertEqual(self.call("original", id=key, digest=digest)[0], ARTICLE.encode())
        self.assertEqual(before, plan.read_bytes())
        self.assertFalse((self.db.path / "input" / "paper.tex").exists())

    def test_project_intake_preserves_receipt_and_original_line_numbers(self):
        converted = references.parse_upload(self.home, PDF)
        self.assertEqual(converted["rawDigest"], sha256(PDF).hexdigest())
        raw = dict(name="article.pdf.txt", content=converted["content"], origin=converted["origin"])
        run = self.project(raw, dict(name="extra.md", content="# 第二篇\n第二行"))
        db = Journal.select(self.home, run)
        config = db.info()["config"]
        (doc,) = self.call("search", run=run, query="2004.02763")["items"]
        self.assertEqual(doc["source"], "intake")
        (version,) = doc["files"]
        self.assertEqual((version["pages"], version["fmt"]), (1, "pdf"))
        self.assertEqual(version["role"], "main")
        self.assertEqual(self.call("original", run=run, id=doc["id"], digest=version["digest"])[0], PDF)
        (item,) = self.call("search", run=run, query="第二行")["items"]
        self.assertEqual(item["hit"]["line"], 2)
        self.assertEqual(item["files"][0]["role"], "attachment")
        self.assertEqual(commission.template(self.home, run)["files"][0], raw)
        self.assertEqual(commission.template(self.home, run)["rawDigests"], {raw["name"]: converted["rawDigest"]})
        self.assertEqual(config["file_ranges"], db.info()["config"]["file_ranges"])
        self.assertFalse(self.call("list")["items"])

    def test_only_current_intake_edition_is_primary_after_edit(self):
        from tenon_runtime import monitor_data

        a = dict(name="a.tex", content="first edition")
        b = dict(name="b.tex", content="alternative")
        run = self.project(a, b)

        def version():
            return monitor_data.snapshot(self.home, run, interactive=True)["input"]["library_version"]

        first = version()
        self.call("upload", run=run, file=dict(name="notes.tex", content="a manual note"))
        self.assertNotEqual(version(), first)
        uploaded = version()
        self.call("list", run=run)
        self.assertEqual(version(), uploaded)
        commission.create(
            self.home, dict(edit=run, problem="证明", files=[b, dict(a, content="new")], system_env="basic")
        )
        self.assertNotEqual(version(), uploaded)
        items = self.call("list", run=run)["items"]
        self.assertCountEqual(
            [(f["name"], f.get("role")) for d in items for f in d["files"]],
            [("a.tex", None), ("a.tex", "attachment"), ("b.tex", "main"), ("notes.tex", None)],
        )

    def test_shelf_edits_invalidate_open_lists_even_without_commission_files(self):
        from tenon_runtime import monitor_data

        def version():
            return monitor_data.snapshot(self.home, self.run, interactive=True)["input"].get(
                "library_version"
            )

        before = version()
        doc = self.call("upload", file=dict(name="note.tex", content=ARTICLE))
        uploaded = version()
        self.assertNotEqual(before, uploaded)
        self.call("annotate", id=doc["id"], fields={"title": "Updated"})
        edited = version()
        self.assertNotEqual(uploaded, edited)
        self.call("list")
        self.assertEqual(version(), edited)
        self.call("remove", id=doc["id"])
        self.assertNotEqual(version(), edited)
        self.assertNotIn("library_version", monitor_data.snapshot(self.home, self.run)["input"])

    def test_commission_keeps_chosen_tex_and_pdf_alongside_unreadable_scan(self):
        parsed = references.parse_upload(self.home, PDF)
        self.remote["src/2004.02763v2"] = TEX
        choice = references.tex_companion(self.home, dict(pdf=parsed["origin"], arxiv="2004.02763v2"))
        scan = paper("")
        origin = references.parse_upload(self.home, scan, partial=True)["origin"]
        data = dict(
            problem="演示",
            system_env="basic",
            files=[dict(name="chosen.tex", **choice)],
            reference_files=[dict(name="scan.pdf.txt", origin=origin)],
        )
        run = commission.create(self.home, data)["id"]
        journal = Journal.select(self.home, run)
        self.assertEqual(journal.info()["config"]["files"], ["chosen.tex"])
        self.assertTrue(commission.template(self.home, run)["files"][1]["referenceOnly"])
        items = references.pilot_catalog(journal.path)
        self.assertEqual(len(items), 2)
        for card in items:
            doc = self.call("detail", run=run, id=card["id"])
            originals = {
                f["fmt"]: self.call("original", run=run, id=card["id"], digest=f["digest"])[0]
                for f in doc["files"]
            }
            if card["parsed"]:
                self.assertEqual(originals, dict(tex=choice["content"].encode(), pdf=PDF))
            else:
                self.assertEqual(originals, dict(pdf=scan))
        with self.assertRaises(RunError):
            references.tex_companion(self.home, dict(pdf=parsed["origin"], arxiv="2004.02763v1"))

    def test_scan_can_be_archived_then_read_from_supplement(self):
        raw = paper("")
        with self.assertRaises(RunError):
            references.parse_upload(self.home, raw)
        parsed = references.parse_upload(self.home, raw, partial=True)
        doc = self.call("upload", file=dict(name="book.pdf.txt", origin=parsed["origin"], content=""))
        self.assertFalse(doc["parsed"])
        version = dict(id=doc["id"], digest=doc["files"][0]["digest"])
        with self.assertRaises(RunError):
            self.call("read", **version)
        with self.assertRaises(RunError):
            self.call("cite", goal=self.db.info()["goal"], line=1, **version)
        self.call("annotate", id=doc["id"], fields=dict(kind="书籍", text="章节一\n补充的文字层"))
        self.assertEqual(self.call("read", id=doc["id"])["excerpt"][-1], [2, "补充的文字层"])
        self.assertEqual(self.call("original", **version)[0], raw)
        with self.assertRaises(RunError):
            references.parse_upload(self.home, b"%PDF-damaged", partial=True)

    def test_pinned_arxiv_sources_originals_and_optional_metadata(self):
        doc = self.call("resolve", key="https://arxiv.org/abs/2004.02763")
        self.assertEqual(doc["url"], "https://arxiv.org/abs/2004.02763v2")
        self.assertEqual((doc["title"], doc["arxiv"]), ("Test & proof", "2004.02763v2"))
        tex, pdf = doc["files"]
        self.assertEqual([tex["fmt"], pdf["fmt"]], ["tex", "pdf"])
        for f, original in ((tex, TEX), (pdf, PDF)):
            self.assertEqual(self.call("original", id=doc["id"], digest=f["digest"])[0], original)
        self.assertIn("documentclass", str(self.call("read", id=doc["id"])["excerpt"]))
        self.assertIn("PDF 第 1 页", str(self.call("read", id=doc["id"], digest=pdf["digest"], page=1)))
        self.remote["abs/2004.02763"] = b"\n".join(
            line for line in META.splitlines() if b"author" not in line and b"abstract" not in line
        )
        self.remote["src/2004.02763v2"] = b"missing"
        other = self.call("resolve", run=self.project(), key="2004.02763")
        self.assertEqual((other["authors"], other["summary"], len(other["files"])), ([], "", 1))
        with self.assertRaises(RunError):
            self.call("resolve", key="https://example.org/2004.02763")
        # An arXiv stamp alone must not replace or group a verified source.
        fake = self.call("upload", file=dict(name="local.md", content="arXiv:2004.02763v2\nother"))
        self.assertNotEqual(fake["id"], doc["id"])

    def test_existing_pdf_gets_companion_tex_without_invalidating_citation(self):
        parsed = references.parse_upload(self.home, PDF)
        local = self.call(
            "upload", file=dict(name="local.pdf.txt", origin=parsed["origin"], content=parsed["content"])
        )
        self.call("annotate", id=local["id"], fields={"title": "我的标题"})
        self.call("cite", id=local["id"], goal=self.db.info()["goal"], line=2)
        fetched = self.call("resolve", key="2004.02763")
        self.assertEqual((fetched["id"], fetched["title"]), (local["id"], "我的标题"))
        self.assertEqual(fetched["authors"], ["Author, Example"])
        self.assertEqual([f["fmt"] for f in fetched["files"]], ["tex", "pdf"])
        self.assertEqual(fetched["citations"][0]["digest"], local["files"][0]["digest"])
        self.assertEqual(len(self.call("list")["items"]), 1)

    def test_local_stamp_does_not_satisfy_an_explicit_download(self):
        local = self.call("upload", file=dict(name="other.md", content="arXiv:2004.02763v2\nOther text"))
        (item,) = self.call("identify", text="2004.02763")["items"]
        self.assertFalse(item["existing"])
        actual = self.call("import", item=item)
        self.assertNotEqual(actual["id"], local["id"])
        self.assertEqual(actual["title"], "Test & proof")
        with self.assertRaisesRegex(RunError, "编号或版本"):
            self.call(
                "upload",
                id=actual["id"],
                file=dict(name="older.tex", content="% arXiv:2004.02763v1\nEarlier"),
            )
        self.assertEqual(len(self.call("list")["items"]), 2)

    def test_pilot_attaches_whole_selected_paper_only(self):
        tools = PilotTools(self.home, self.run, [], "查资料")
        with pilot._store(self.home) as db:
            thread = pilot._thread(db, self.run, "", create=True)["id"]
        request = pilot._Request(self.home, self.run, thread, {})

        def fetch(key):
            return request._research(dict(kind="paper_fetch", key=key), tools, None, None, 0, [])

        first = fetch("2004.02763")
        fetch("2004.02763")
        self.assertEqual(len(request.downloads), 2)
        self.remote["abs/2004.02764"] = META.replace(b"02763", b"02764")
        self.remote["src/2004.02764v2"] = b"\\documentclass{book}"
        self.remote["pdf/2004.02764v2"] = paper("Second article")
        fetch("2004.02764")
        with pilot._store(self.home) as db:
            pilot.drafts.save(db, thread, None, request._resources(), "找到两篇", request.downloads)
            at = db.execute("SELECT id FROM messages WHERE thread=?", (thread,)).fetchone()[0]
        where = dict(at=at, thread=thread, name=first["files"][1]["name"])
        with self.assertRaises(RunError):
            self.call("attach", run=self.project(), **where)
        with self.assertRaises(RunError):
            self.call("attach", **dict(where, name="not-in-message.tex"))
        selected = self.call("attach", **where)
        self.assertEqual(selected["source"], "pilot")
        self.assertEqual([f["name"] for f in selected["files"]], [f["name"] for f in first["files"]])
        self.assertEqual(self.call("list")["items"], [selected])
        op = dict(kind="references", key="", query="Test", start=0, end=0)
        self.assertEqual(tools.lookup(op)["items"][0]["id"], selected["id"])
        self.assertIn("documentclass", str(tools.lookup(dict(op, key=selected["id"], query=""))["excerpt"]))

    def test_actor_scope_metadata_and_citation_provenance(self):
        doc = self.call("upload", file=dict(name="extra.md", content="# 资料\nLemma 1\nStatement"))
        key = doc["id"]
        task = self.db.info()["goal"]
        owner = self.session()
        owner.call("role.grant", name="local", grant="observer")
        observer = self.session(role="observer")
        self.assertEqual(observer.call("reference.list")["items"][0]["id"], key)
        (hit,) = observer.call("reference.search", id="", query="lemma")["items"]
        self.assertEqual(hit["hit"]["line"], 2)
        read = observer.call("reference.read", id=key, digest="", start=2, end=3, cursor="")
        self.assertEqual(read["excerpt"], [[2, "Lemma 1"], [3, "Statement"]])
        with self.assertRaises(RunError):
            observer.call("reference.annotate", id=key, field="note", value="x")
        token = owner.call("actor.register", name="user", kind="program")["token"]
        owner.call("role.grant", name="user", grant="prover", task=task)
        worker = self.session(actor="user", role="prover", token=token, task=task)
        self.call("annotate", id=key, fields={"summary": "本机编辑"})
        worker.call("reference.annotate", id=key, field="summary", value="参考意见")
        with self.assertRaises(RunError):
            worker.call("reference.annotate", id=key, field="text", value="覆盖正文")
        cite = dict(id=key, digest="", line=2)
        for invalid in (dict(task="unknown"), dict(line=99), dict(digest="wrong")):
            with self.assertRaises(RunError):
                worker.call("reference.cite", **dict(cite, **invalid))
        worker.call("reference.cite", **cite)
        worker.call("reference.cite", **cite)
        detail = self.call("detail", id=key)
        self.assertEqual(detail["summary"], "本机编辑")
        self.assertNotEqual(detail["annotations"][-1]["actor"], "user")
        (citation,) = detail["citations"]
        self.assertEqual((citation["goal"], citation["line"], citation["digest"]), (task, 2, read["digest"]))
        self.call("unlink", id=key, goal=task, digest=citation["digest"], line=2)
        self.assertFalse(self.call("detail", id=key)["citations"])

    def test_long_reference_range_resumes_at_next_line_with_same_version(self):
        doc = self.call("upload", file=dict(name="paper.txt", content="line\n" * 300))
        args = dict(id=doc["id"], start=2, end=299)
        page = self.call("read", **args)
        self.assertEqual(len(page["excerpt"]), 180)
        rest = self.call("read", cursor=page["next_cursor"], **args)
        self.assertEqual(rest["digest"], page["digest"])
        self.assertEqual([n for n, _ in page["excerpt"] + rest["excerpt"]], list(range(2, 300)))
        self.assertFalse(rest["truncated"])
        with self.assertRaises(RunError):
            self.call("read", cursor=page["next_cursor"], **dict(args, end=298))
        with self.assertRaises(RunError):
            self.call("read", **dict(args, end=301))

    def test_internal_owner_can_read_and_annotate_in_bounded_chunks(self):
        text = "x" * 35000
        doc = self.call("upload", file=dict(name="long.txt", content=text))
        project = ProofProject.open(self.db.project, recover=False)
        with Session._internal(self.db, project, "owner") as owner:
            key = owner._model_call("reference.list")["items"][0]["id"]
            self.assertEqual(key, doc["id"])
            args = dict(id=key, digest="", start=1, end=1, cursor="")
            chunks = []
            while True:
                page = owner._model_call("reference.read", **args)
                chunks.append(page["excerpt"][0][1])
                if not page["truncated"]:
                    break
                self.assertNotEqual(args["cursor"], page["next_cursor"])
                args["cursor"] = page["next_cursor"]
            self.assertEqual("".join(chunks), text)
            owner._model_call("reference.annotate", id=key, field="note", value="建议")
            with self.assertRaises(RunError):
                owner._model_call("reference.cite", id=key, digest="", line=1, task=self.db.info()["goal"])
        manager = "manager:" + self.db.info()["goal"]
        with Session._internal(self.db, project, manager) as scoped:
            scoped._model_call("reference.annotate", id=key, field="note", value="补充建议")
            page = scoped._model_call("reference.read", id=key, digest="", start=1, end=1, cursor="")
            self.assertEqual([n["actor"] for n in page["notes"]], [manager, "owner"])
            self.assertEqual(page["versions"][0]["digest"], page["digest"])
        actors = [a["actor"] for a in self.call("detail", id=key)["annotations"]]
        self.assertEqual(actors, ["owner", manager])

    def test_project_isolation_and_explicit_copy(self):
        doc = self.call("upload", file=dict(name="notes.md", content="private notes"))
        task = self.db.info()["goal"]
        self.call("annotate", id=doc["id"], fields=dict(kind="书籍"))
        self.call("cite", id=doc["id"], goal=task, line=1)
        with self.assertRaises(RunError):
            self.call("cite", id=doc["id"], goal="unknown", line=1)
        other = self.project()
        self.assertEqual(self.call("list", run=other)["items"], [])
        for action in ("read", "detail", "original"):
            with self.assertRaises(RunError):
                self.call(action, run=other, id=doc["id"], digest=doc["files"][0]["digest"])
        copied = self.call("copy", run=other, id=doc["id"], **{"from": self.run})
        self.assertFalse(copied["citations"])
        self.assertEqual(copied["kind"], "书籍")
        self.assertEqual(copied["files"], doc["files"])
        self.call("annotate", run=other, id=copied["id"], fields={"title": "修改"})
        self.assertEqual(self.call("detail", id=doc["id"])["title"], doc["title"])

    def test_home_library_explicit_membership_private_notes_and_versions(self):
        shelf = "@library"
        other = self.project()
        doc = self.call("upload", run=shelf, file=dict(name="one.tex", content=ARTICLE))
        self.assertEqual(self.call("list")["items"], [])
        self.assertFalse(PilotTools(self.home, self.run, [], "test").local_papers(doc["title"]))
        (entry,) = self.call("list", run=shelf)["items"]
        self.assertEqual(entry["projects"], [])
        self.assertEqual(self.call("search", run=shelf, query="aDa short")["items"], [entry])
        self.assertFalse(self.call("search", run=shelf, query="unrelated")["items"])
        version = dict(id=entry["id"], edition=entry["edition"])
        with patch("tenon_runtime.reference_index.parse", side_effect=AssertionError("unexpected reparse")):
            for project in (self.run, other):
                copied = self.call("copy", run=project, **version, **{"from": shelf})
                self.assertEqual(copied["files"], doc["files"])
        (entry,) = self.call("list", run=shelf)["items"]
        self.assertEqual({p["run"] for p in entry["projects"]}, {self.run, other})
        with self.assertRaises(RunError):
            self.call("remove", run=shelf, id=entry["id"])
        self.call("annotate", id=entry["id"], fields=dict(note="project private"))
        self.call("detach", run=shelf, project=self.run, local=doc["id"], **version)
        self.assertFalse(self.call("list")["items"])
        for project in (other, shelf):
            self.assertFalse(self.call("detail", run=project, id=doc["id"])["annotations"])
        self.call("copy", **version, **{"from": shelf})
        self.assertEqual(self.call("detail", id=doc["id"])["annotations"][0]["value"], "project private")
        # An additional file is a new edition. Existing project snapshots stay intact.
        self.call("annotate", run=shelf, id=doc["id"], fields=dict(text="supplement"))
        self.assertEqual(len(self.call("list", run=shelf)["items"]), 2)
        self.assertEqual(self.call("detail", run=other, id=doc["id"])["files"], doc["files"])
        with self.assertRaisesRegex(RunError, "版本已变化"):
            self.call("detach", run=shelf, project=self.run, local=doc["id"], **version)
        (previous,) = [d for d in self.call("list", run=shelf)["items"] if d["projects"]]
        old = self.call(
            "detach",
            run=shelf,
            project=self.run,
            local=doc["id"],
            id=previous["id"],
            edition=previous["edition"],
        )
        self.assertNotEqual(old["id"], doc["id"])
        self.assertEqual(self.call("detail", run=shelf, id=old["id"])["files"], doc["files"])

    def test_home_quotes_are_excerpts_without_web_grants(self):
        from tenon_runtime.pilot_web import check_query

        content = "A private paper intended solely for a short internal technical discussion."
        doc = self.call("upload", file=dict(name="one.txt", content=content))
        target = self.run + "~" + doc["id"] + ":" + doc["files"][0]["digest"] + ":1"
        quote = dict(kind="paper", target=target, quote=content)
        self.assertEqual(pilot._quotes(None, {"run": ""}, [quote]), [quote])
        with self.assertRaises(RunError):
            pilot._quotes(None, {"run": ""}, [dict(quote, target="../../local")])
        with self.assertRaisesRegex(RunError, "未联网"):
            check_query(
                content, PilotTools(self.home, "", [], "讨论"), [dict(text="问题", quotes=[quote])], []
            )

    def test_home_shelf_lazy_read_and_durable_detach(self):
        file = dict(name="one.tex", content=ARTICLE)
        doc = self.call("upload", file=file)
        self.call("upload", run=self.project(file), file=file)
        library = dict(run="@library")
        (entry,) = self.call("list", **library)["items"]
        self.assertEqual(len(entry["projects"]), 2)
        self.assertTrue(self.call("read", id=entry["id"], **library)["excerpt"])
        original = dict(id=entry["id"], digest=doc["files"][0]["digest"])
        self.assertEqual(self.call("original", **library, **original)[0], ARTICLE.encode())
        self.assertFalse((self.home / "library" / "references.sqlite3").exists())
        (locked,) = [p for p in entry["projects"] if p["locked"]]
        args = dict(id=entry["id"], edition=entry["edition"], local=doc["id"], **library)
        with self.assertRaisesRegex(RunError, "委托原稿"):
            self.call("detach", project=locked["run"], **args)
        self.call("cite", id=doc["id"], goal=self.db.info()["goal"], line=1)
        with self.assertRaisesRegex(RunError, "已关联"):
            self.call("detach", project=self.run, **args)
        self.call("unlink", id=doc["id"], goal=self.db.info()["goal"], line=1)
        self.call("detach", project=self.run, **args)
        self.assertFalse(self.call("list")["items"])
        (entry,) = self.call("list", **library)["items"]
        self.assertEqual(entry["projects"], [locked])
        self.assertEqual(self.call("detail", id=entry["id"], **library)["files"], doc["files"])

    def test_home_library_owner_and_path_checks(self):
        self.call("upload", file=dict(name="doc.md", content="private"))
        (card,) = self.call("list", run="@library")["items"]
        with patch("tenon_runtime.pilot._local_owner", return_value=False):
            self.assertFalse(self.call("list", run="@library")["items"])
            with self.assertRaises(RunError):
                self.call("detail", run="@library", id=card["id"])
        with self.assertRaises(RunError):
            self.call("detail", run="@library", id="../~fake")
        (self.home / "library").rmdir()
        mount_directory(self.db.path, self.home / "library")
        with self.assertRaises(RunError):
            self.call("list", run="@library")

    def test_reject_forged_origin_unsafe_paths_and_index_symlinks(self):
        item = references.parse_upload(self.home, PDF)
        file = dict(name="x.pdf.txt", origin=item["origin"], content=item["content"])
        for changes in (
            dict(name="../doc.tex"),
            dict(name=""),
            dict(origin="../escape"),
            dict(origin="0" * 32),
            dict(content="changed"),
            dict(origin=None, name="x.pdf"),
        ):
            with self.assertRaises(RunError):
                self.call("upload", file=dict(file, **changes))
        self.assertFalse(self.call("list")["items"])
        db = self.db.path / "references.sqlite3"
        moved = db.replace(self.home / "moved")
        file_alias(moved, db)
        with self.assertRaises(RunError):
            self.call("list")

    def http(self):
        server = listener(self.home, 0, interactive=True)
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def post(data, status=200, origin=None, *, span=None, content_range=None):
            conn = HTTPConnection("127.0.0.1", server.server_port, timeout=8)
            pdf = isinstance(data, bytes)
            try:
                conn.request(
                    "POST",
                    "/api/references" + ("/pdf" if pdf else ""),
                    data if pdf else json.dumps({"run": self.run, **data}).encode(),
                    {
                        "Content-Type": "application/pdf" if pdf else "application/json",
                        **({"Range": span} if span is not None else {}),
                        "Origin": origin or f"http://127.0.0.1:{server.server_port}",
                    },
                )
                res = conn.getresponse()
                body = res.read()
                self.assertEqual(res.status, status, body[:160])
                self.assertEqual(res.getheader("Content-Range"), content_range)
                self.assertEqual(res.getheader("Cache-Control"), "no-store")
                if res.getheader("Content-Type") == "application/pdf":
                    self.assertIn("attachment", res.getheader("Content-Disposition"))
                    return body
                return json.loads(body)
            finally:
                conn.close()

        return post

    def test_interactive_http_same_origin_and_pdf_round_trip(self):
        post = self.http()
        post(PDF, 403, "https://example.org")
        post(dict(action="list"), 403, "https://example.org")
        parsed = post(PDF)
        doc = post(
            dict(
                action="upload",
                file=dict(name="test.pdf.txt", content=parsed["content"], origin=parsed["origin"]),
            )
        )
        (file,) = doc["files"]
        original = dict(action="original", id=doc["id"], digest=file["digest"])
        self.assertEqual(post(original), PDF)
        self.assertEqual(post(dict(original, raw=file["raw"]), span="bytes=0-65535"), PDF)

    def test_pdf_ranges_pin_original_and_recheck_access_on_each_request(self):
        post = self.http()
        pdf = PDF + b"\n%" + b"_" * (660 * 1024)
        parsed = references.parse_upload(self.home, PDF)
        saved = papers._save(
            self.home, pdf, "big.pdf.txt", parsed["content"], "", format="pdf", pages=parsed["pages"]
        )
        doc = self.call(
            "upload",
            file=dict(
                name=saved["name"], content=saved["content"], origin=references.receipt(self.home, saved)
            ),
        )
        (file,) = doc["files"]
        self.assertEqual(file["raw"], sha256(pdf).hexdigest())
        original = dict(action="original", id=doc["id"], digest=file["digest"])
        pinned = dict(original, raw=file["raw"])
        initial, rest = "bytes=0-65535", "bytes=65536-65599"
        home = dict(pinned, run="@library", id=self.run + "~" + doc["id"])
        with patch.object(papers, "_verified", wraps=papers._verified) as verify:
            self.assertEqual(
                post(pinned, 206, span=initial, content_range=f"bytes 0-65535/{len(pdf)}"), pdf[:65536]
            )
            self.assertEqual(
                post(home, 206, span=rest, content_range=f"bytes 65536-65599/{len(pdf)}"), pdf[65536:65600]
            )
            self.assertEqual(
                post(
                    pinned,
                    206,
                    span=f"bytes={len(pdf) - 2}-9999999",
                    content_range=f"bytes {len(pdf) - 2}-{len(pdf) - 1}/{len(pdf)}",
                ),
                pdf[-2:],
            )
            verify.assert_called_once()
        for span in ("bytes=20-1", "bytes=0-5,7-9", f"bytes={len(pdf)}-9999999"):
            post(pinned, 416, span=span, content_range=f"bytes */{len(pdf)}")
        post(pinned, 403, "https://example.org", span=rest)
        post(original, 400, span=rest)
        post(dict(pinned, run=self.project()), 400, span=rest)
        post(dict(pinned, id="missing"), 400, span=rest)
        post(dict(pinned, digest="1" * 64), 400, span=rest)
        # A different local PDF has the same text but no grant for this record.
        post(dict(pinned, raw=sha256(PDF).hexdigest()), 400, span=rest)
        with references._store(self.db.path) as db:
            db.execute("UPDATE files SET raw=? WHERE doc=?", (sha256(PDF).hexdigest(), doc["id"]))
        post(pinned, 400, span=rest)
        with references._store(self.db.path) as db:
            db.execute("UPDATE files SET raw=? WHERE doc=?", (file["raw"], doc["id"]))
        path = self.home / "pilot" / "papers" / file["raw"]
        stamp = path.stat()
        with path.open("r+b") as out:
            out.seek(-1, 2)
            out.write(b"x")
        os.utime(path, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        post(pinned, 400, span=rest)
        moved = path.rename(self.home / "moved.pdf")
        moved.write_bytes(pdf)
        file_alias(moved, path)
        post(pinned, 400, span=rest)

    def test_page_lines_follow_verified_text_and_skip_ambiguous_markers(self):
        post = self.http()
        parsed = post(paper("One", "", "Three"))
        doc = post(
            dict(
                action="upload",
                file=dict(name="book.pdf.txt", origin=parsed["origin"], content=parsed["content"]),
            )
        )
        (file,) = doc["files"]
        read = dict(action="read", id=doc["id"], digest=file["digest"], raw=file["raw"])
        self.assertNotIn("pageLines", post(read))
        self.assertEqual(post(dict(read, pdf=True))["pageLines"], [1, 4, 7])
        shared = dict(read, pdf=True, run="@library", id=self.run + "~" + doc["id"])
        self.assertEqual(post(shared)["pageLines"], [1, 4, 7])
        post(dict(shared, raw="a" * 64), 400)
        with references._store(self.db.path) as db:
            db.execute("UPDATE files SET pages=2 WHERE doc=?", (doc["id"],))
        self.assertNotIn("pageLines", post(shared))
        with references._store(self.db.path) as db:
            db.execute("UPDATE files SET content=content||'changed' WHERE doc=?", (doc["id"],))
        post(shared, 400)
