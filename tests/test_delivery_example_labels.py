"""Compatibility with existing 0.20 imports requires no proof archive."""

from contextlib import nullcontext
import json
import unittest
from unittest.mock import patch

from tenon_panel import examples


class DeliveryLabels(unittest.TestCase):
    def test_only_opted_in_imports_receive_exact_display_labels(self):
        doc, _ = examples._labels()
        config = dict(language="en", display_labels=examples._DISPLAY_VERSION, document={"sha256": doc})
        original = "黏性挂谷定理"
        view = dict(
            language="en",
            scope=dict(items=[dict(short_name=original)]),
            delivery=dict(fingerprint="stable"),
            goals={"key": dict(statement=original, source=original, text=original + " edited")},
        )

        def read(*args):
            return nullcontext((None, None, {"config": json.dumps(config)}))

        with patch("tenon_runtime.monitor_data._read", side_effect=read):
            display = examples.display_labels(None, None, view)
            self.assertEqual(display["scope"]["items"][0]["short_name"], "Sticky Kakeya theorem")
            self.assertEqual(display["goals"]["key"]["statement"], "Sticky Kakeya theorem")
            self.assertEqual(display["goals"]["key"]["source"], original)
            self.assertEqual(display["goals"]["key"]["text"], original + " edited")
            self.assertEqual(display["delivery"]["fingerprint"], view["delivery"]["fingerprint"])
            self.assertEqual(view["scope"]["items"][0]["short_name"], original)
            config["document"]["sha256"] = "mismatch"
            self.assertIs(examples.display_labels(None, None, view), view)
            config["document"]["sha256"] = doc
            config.pop("display_labels")
            self.assertIs(examples.display_labels(None, None, view), view)
