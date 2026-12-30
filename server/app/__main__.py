"""Production launch. No public HTTP listener or Flask debug server."""
import logging
from pathlib import Path
from waitress import serve
from .config import public_host
from .site import create

if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s %(message)s")
    host = public_host(Path("/etc/tenon-gateway/public-host").read_text("ascii").rstrip("\r\n"))
    site = create(Path("/etc/tenon-gateway/account.caddy"),
                  Path("/var/lib/tenon-access/sessions.sqlite3"), origin="https://" + host)
    serve(site, unix_socket="/run/tenon-access/site.sock", unix_socket_perms="660",
          threads=6, ident="Tenon", max_request_header_size=32768,
          max_request_body_size=4096, connection_limit=128, channel_timeout=35,
          clear_untrusted_proxy_headers=True, expose_tracebacks=False, url_scheme="https")
