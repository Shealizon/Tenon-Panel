"""Proof defaults edited from Settings do not touch setup, accounts or saved projects."""

from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from tenon.store import write
from tenon_panel.setup_service import Setup
from tenon_runtime.preferences import load


class SettingsPreferencesTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.setup = Setup(self.home)
        self.profile = dict(max_agents=3, lean_slots=1, max_turns=73, preset="performance")

    def save(self, **updates):
        return self.setup.dispatch(dict(action="save_preferences", prefs={**self.profile, **updates}))

    def test_location_contains_only_the_current_initialized_home(self):
        request = {"action": "workspace_location"}
        with self.assertRaises(ValueError):
            self.setup.dispatch(request)
        write(self.home / "preferences.json", self.profile)
        self.assertEqual(self.setup.dispatch(request), {"path": str(self.home)})
        with self.assertRaises(ValueError):
            self.setup.dispatch(dict(request, path="/"))
        self.setup.preview = True
        with self.assertRaises(ValueError):
            self.setup.dispatch(request)

    def test_saves_only_new_project_defaults(self):
        path = self.home / "preferences.json"
        write(path, dict(self.profile, max_turns=10))
        existing = self.home / "runs" / "existing" / "state.json"
        existing.parent.mkdir(parents=True)
        existing.write_text('{"max_turns":10}')
        with patch("tenon_runtime.connections.dispatch", side_effect=AssertionError("no model edits")):
            result = self.save()
        self.assertEqual(result["prefs"], dict(self.profile, mode="fast"))
        self.assertEqual(load(self.home), result["prefs"])
        self.assertEqual(existing.read_text(), '{"max_turns":10}')
        self.assertFalse(self.setup.verified)
        self.assertIsNone(self.setup.account)
        self.assertEqual(self.save(preset="balanced")["prefs"]["mode"], "economy")

    def test_rejects_missing_or_invalid_values_and_account_edits(self):
        path = self.home / "preferences.json"
        write(path, self.profile)
        old = path.read_bytes()
        for field, value in (
            ("preset", "unknown"),
            ("max_agents", True),
            ("max_agents", 9),
            ("lean_slots", -1),
            ("max_turns", 0),
            ("max_turns", 1_000_001),
        ):
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                self.save(**{field: value})
        for payload in (dict(prefs={}), dict(prefs=self.profile, model="new")):
            with self.assertRaises(ValueError):
                self.setup.dispatch(dict(action="save_preferences", **payload))
        self.assertEqual(path.read_bytes(), old)

    def test_cannot_skip_onboarding_or_persist_a_preview(self):
        with self.assertRaises(ValueError):
            self.save()
        self.assertFalse((self.home / "preferences.json").exists())
        write(self.home / "preferences.json", self.profile)
        self.setup.preview = True
        with self.assertRaises(ValueError):
            self.save(max_turns=9)
        self.assertEqual(load(self.home)["max_turns"], 73)
