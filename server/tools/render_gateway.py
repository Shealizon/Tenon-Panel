"""Render a new site and its matching application origin. Never edit a running site."""
import argparse
from ipaddress import IPv4Address
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.config import public_host


def render(host: str, bind: str, out: Path) -> None:
    name = public_host(host)
    ip = IPv4Address(bind)
    if ip.is_unspecified or ip.is_multicast or ip == IPv4Address("255.255.255.255"):
        raise ValueError("Select a specific interface IPv4 address")
    template = (ROOT / "deploy/Caddyfile.template").read_text("ascii")
    if "@@HOST@@" not in template or template.count("@@BIND@@") != 1:
        raise ValueError("Unexpected Caddyfile template")
    config = template.replace("@@HOST@@", name).replace("@@BIND@@", str(ip))
    if "@@" in config:
        raise ValueError("Unknown placeholder")
    out.mkdir(mode=0o700)
    (out / "Caddyfile").write_text(config, encoding="ascii", newline="\n")
    (out / "public-host").write_text(name + "\n", encoding="ascii", newline="\n")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--host", required=True, help="Bare DNS hostname without port")
    cli.add_argument("--bind", required=True, help="IPv4 address on the gateway host")
    cli.add_argument("--out", type=Path, required=True, help="New private directory")
    args = cli.parse_args()
    render(args.host, args.bind, args.out)
