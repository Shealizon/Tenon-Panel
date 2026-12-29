"""Exercise the regular panel handler in a disposable, project-free workspace."""

import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from tenon_panel.server import listener
from tenon_runtime import feedback


def main():
    with TemporaryDirectory() as tmp:
        home = Path(tmp).resolve()
        os.environ.update(TENON_HOME=str(home), TENON_FEEDBACK_HOME="local", TENON_CODEX="false")
        with listener(home, 0, interactive=True) as server:
            thread = Thread(target=server.serve_forever, args=(0.01,), daemon=True)
            thread.start()
            try:
                server_url = "http://127.0.0.1:" + str(server.server_port)
                subprocess.run(
                    ["node", "tests/monitor_quick_feedback.mjs"],
                    env=dict(os.environ, FEEDBACK_ORIGIN=server_url, FEEDBACK_FIXTURE=str(home)),
                    timeout=90,
                    check=True,
                )
                items = feedback.inbox(home)
                assert len(items) == 2 and [feedback.inbox(home, n)["images"] for n in (1, 2)] == [1, 0]
                assert not (home / "runs").exists()
                assert not (home / "pilot").exists()
                assert all(item["status"] == "unread" for item in items)
                print("Confirmed HTTP round-trip, 2 receipts, 1 private image, 0 projects and 0 Pilot writes")
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
