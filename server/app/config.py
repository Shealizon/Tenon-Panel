"""Shared validation for the HTTPS origin and the Caddy site label."""
import re

_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


def public_host(value: str) -> str:
    host = value.lower()
    labels = host.split(".")
    if (not value.isascii() or len(host) > 253 or len(labels) < 2
            or labels[-1].isdigit() or not all(_LABEL.fullmatch(label) for label in labels)):
        raise ValueError("Expected a DNS name without scheme, path, port or wildcard")
    return host
