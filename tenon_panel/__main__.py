"""Open the desktop by default. Explicit monitor arguments keep their access mode."""

import sys


def main():
    args = sys.argv[1:]
    if (
        not args
        or args[0] == "desktop"
        or any(arg in ("--no-browser", "--status", "--stop", "--version") for arg in args)
    ):
        from .launcher import main as desktop

        return desktop(args[1:] if args[:1] == ["desktop"] else args)
    from tenon_runtime.cli import main as tenon

    return tenon(["monitor", *args])


if __name__ == "__main__":
    raise SystemExit(main())
