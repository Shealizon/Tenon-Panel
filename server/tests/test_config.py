import unittest

from app.config import public_host


class OriginConfig(unittest.TestCase):
    def test_dns_label_and_normalization(self):
        self.assertEqual(public_host("My-Panel.example.test"), "my-panel.example.test")
        self.assertEqual(public_host("xn--fsq.test"), "xn--fsq.test")

    def test_reject_non_site_names(self):
        for bad in ("", "local", "127.0.0.1", "::1", "example.test.", "*.test", ".test", "-a.test",
                    "a-.test", "name..test", "a.test:443", "https://a.test", "x@a.test", "a.test/b",
                    "a.test\nanother.test", "a.test ", "a.test {", "例.test", "0"*64 + ".test",
                    ".".join(["a"*63]*4)):
            with self.subTest(value=bad), self.assertRaises(ValueError):
                public_host(bad)
