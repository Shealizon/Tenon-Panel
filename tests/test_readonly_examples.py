import json
import unittest

from tenon_panel.assets import asset


class ReadonlyExamplesTests(unittest.TestCase):
    def test_offline_catalog_uses_real_read_only_views_and_local_sources(self):
        self.assertEqual(asset("/examples-readonly"), asset("/"))
        records = json.loads(asset("/recordings.json")[0])
        for lang in ("zh-CN", "en"):
            catalog = records[lang]
            rows = catalog["/api/runs"]
            self.assertEqual(
                [r["state"] for r in rows], ["completed", "blocked", "paused", "completed", "completed"]
            )
            for row, verdict in zip(rows, ["proved", "refuted", "pending", "proved", "proved"], strict=True):
                path = "/api/runs/" + row["id"]
                view = catalog[path]
                self.assertFalse(view.get("interactive"))
                self.assertFalse(view["budget_editable"])
                self.assertTrue(view["events"])
                self.assertTrue(view["delivery"]["note"])
                self.assertEqual(view["delivery"]["counts"], {verdict: 1})
                self.assertEqual(view["delivery"]["accepted"], verdict == "proved")
                blocks = catalog[path + "/library"]["blocks"]
                self.assertTrue(blocks)
                for block in blocks:
                    self.assertIn(path + "/library/" + block["id"], catalog)
