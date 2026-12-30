"""Local deployment checks. All hosts and verifiers below are temporary."""
from pathlib import Path
import secrets
import stat
from tempfile import TemporaryDirectory
import unittest

from app.sessions import Account
from tools.create_account import write_verifier
from tools.render_gateway import render


class Deployment(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / "site"

    def test_name_matches_in_both_files(self):
        render("Cloud.Example.test", "192.0.2.10", self.out)
        host = (self.out / "public-host").read_text("ascii").strip()
        self.assertEqual(host, "cloud.example.test")
        config = (self.out / "Caddyfile").read_text("ascii")
        self.assertIn(f"https://{host} {{", config)
        self.assertIn("bind 192.0.2.10", config)
        self.assertNotIn("@@", config)
        self.assertIn(f"header_up Host {host}", config)
        self.assertIn(f"not header Origin https://{host}", config)
        self.assertIn("forward_auth unix//run/tenon-access/site.sock", config)
        self.assertIn("reverse_proxy 127.0.0.1:7450", config)
        self.assertIn("header_up -Cookie", config)
        self.assertEqual((self.out.stat().st_mode & 0o077), 0)

    def test_no_overwrite(self):
        self.out.mkdir()
        marker = self.out / "public-host"
        marker.write_text("unchanged")
        with self.assertRaises(FileExistsError):
            render("cloud.example.test", "192.0.2.10", self.out)
        self.assertEqual(marker.read_text(), "unchanged")
        self.assertFalse((self.out / "Caddyfile").exists())

    def test_invalid_host_or_interface_does_not_create_output(self):
        for host, bind in (("x.test\nfoo", "192.0.2.10"), ("a.test", "0.0.0.0"),
                           ("a.test", "192.0.2.0/24"), ("a.test", "192.0.2.10\nx"),
                           ("a.test", "255.255.255.255"), ("a.test", "224.0.0.1")):
            with self.subTest(host=host, bind=bind), self.assertRaises(ValueError):
                render(host, bind, self.out)
            self.assertFalse(self.out.exists())

    def test_verifier_works_for_the_application(self):
        path = self.root / "account.caddy"
        password = secrets.token_urlsafe(32)
        write_verifier("entry.test", password, path)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertNotIn(password, path.read_text())
        account = Account(path)
        self.assertTrue(account.check("entry.test", password))
        self.assertFalse(account.check("other", password))
        self.assertFalse(account.check("entry.test", password + "!"))
        with self.assertRaises(FileExistsError):
            write_verifier("other", secrets.token_urlsafe(32), path)
        self.assertEqual(Account(path).binding, account.binding)

    def test_reject_unusable_credentials(self):
        path = self.root / "account.caddy"
        for user, pw in ((" ", "x"*16), ("name\n", "x"*16), ("a", " "*16),
                         ("user", "short"), ("name", "界"*342)):
            with self.subTest(user=user), self.assertRaises(ValueError):
                write_verifier(user, pw, path)
            self.assertFalse(path.exists())
