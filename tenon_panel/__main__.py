"""Run the panel using the same options as tenon monitor."""

import sys

from tenon_runtime.cli import main as tenon


def main():
    return tenon(["monitor", *sys.argv[1:]])


if __name__ == "__main__":
    raise SystemExit(main())
