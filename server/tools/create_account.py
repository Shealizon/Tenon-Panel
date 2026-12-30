"""Create one Argon2id verifier in a new private file. Never accept a password on argv."""
import argparse
from getpass import getpass, GetPassWarning
import os
from pathlib import Path
import re
import sys
import warnings

from argon2 import PasswordHasher


def write_verifier(name: str, password: str, target: Path) -> None:
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,60}", name):
        raise ValueError("Choose 1–60 letters, digits, underscores, dots or hyphens")
    if len(password) < 16 or len(password.encode("utf-8")) > 1024 or not password.strip():
        raise ValueError("Use at least 16 characters and at most 1024 UTF-8 bytes")
    phc = PasswordHasher(time_cost=3, memory_cost=32768, parallelism=2).hash(password)
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="ascii", newline="\n") as out:
        out.write(f"{name} {phc}\n")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--username", required=True)
    cli.add_argument("--out", type=Path, required=True, help="New verifier outside the checkout")
    args = cli.parse_args()
    if not sys.stdin.isatty():
        cli.error("An interactive terminal is required")
    warnings.simplefilter("error", GetPassWarning)
    secret = getpass("New password: ")
    if secret != getpass("Repeat password: "):
        cli.error("Passwords do not match")
    try:
        write_verifier(args.username, secret, args.out)
    except (ValueError, OSError) as err:
        cli.error(str(err))
