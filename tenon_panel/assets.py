"""Static allowlist shared by the panel and the dependency-free launcher."""

import gzip
from pathlib import Path

WEB = Path(__file__).with_name("web")
ASSETS = {
    "/appearance.js": ("appearance.js", "text/javascript"),
    "/appearance.css": ("appearance.css", "text/css"),
    "/start.html": ("start.html", "text/html"),
    "/examples-readonly": ("index.html", "text/html"),
    "/recordings.json": ("recordings.json.gz", "application/json"),
    "/start.css": ("start.css", "text/css"),
    "/start.js": ("start.js", "text/javascript"),
    "/packages.js": ("packages.js", "text/javascript"),
    "/mathlib.js": ("mathlib.js", "text/javascript"),
    "/guide.css": ("guide.css", "text/css"),
    "/guide.js": ("guide.js", "text/javascript"),
    "/collections.css": ("collections.css", "text/css"),
    "/collections.js": ("collections.js", "text/javascript"),
    "/purge.css": ("purge.css", "text/css"),
    "/delivery.js": ("delivery.js", "text/javascript"),
    "/delivery.css": ("delivery.css", "text/css"),
    "/purge.js": ("purge.js", "text/javascript"),
    "/": ("index.html", "text/html"),
    "/amend.js": ("amend.js", "text/javascript"),
    "/references.js": ("references.js", "text/javascript"),
    "/pdf_reader.js": ("pdf_reader.js", "text/javascript"),
    "/pdfjs/cmaps/Adobe-GB1-UCS2.bcmap": ("pdfjs/cmaps/Adobe-GB1-UCS2.bcmap", "application/octet-stream"),
    "/pdfjs/pdf.min.mjs": ("pdfjs/pdf.min.mjs", "text/javascript"),
    "/pdfjs/pdf.worker.min.mjs": ("pdfjs/pdf.worker.min.mjs", "text/javascript"),
    "/reference_import.js": ("reference_import.js", "text/javascript"),
    "/references.css": ("references.css", "text/css"),
    "/panel.css": ("panel.css", "text/css"),
    "/i18n.js": ("i18n.js", "text/javascript"),
    "/locale.css": ("locale.css", "text/css"),
    "/panel.js": ("panel.js", "text/javascript"),
    "/controls.js": ("controls.js", "text/javascript"),
    "/controls.css": ("controls.css", "text/css"),
    "/search.js": ("search.js", "text/javascript"),
    "/search.css": ("search.css", "text/css"),
    "/explorer.js": ("explorer.js", "text/javascript"),
    "/ranges.js": ("ranges.js", "text/javascript"),
    "/outline.js": ("outline.js", "text/javascript"),
    "/explorer.css": ("explorer.css", "text/css"),
    "/ranges.css": ("ranges.css", "text/css"),
    "/outline.css": ("outline.css", "text/css"),
    "/budget.css": ("budget.css", "text/css"),
    "/budget.js": ("budget.js", "text/javascript"),
    "/connections.js": ("connections.js", "text/javascript"),
    "/connections.css": ("connections.css", "text/css"),
    "/models.js": ("models.js", "text/javascript"),
    "/studio.css": ("studio.css", "text/css"),
    "/studio.js": ("studio.js", "text/javascript"),
    "/workspace.css": ("workspace.css", "text/css"),
    "/presets.css": ("presets.css", "text/css"),
    "/pilot.js": ("pilot.js", "text/javascript"),
    "/suggestions.js": ("suggestions.js", "text/javascript"),
    "/quotes.js": ("quotes.js", "text/javascript"),
    "/presets.js": ("presets.js", "text/javascript"),
    "/intake.js": ("intake.js", "text/javascript"),
    "/intake_draft.js": ("intake_draft.js", "text/javascript"),
    "/projects.js": ("projects.js", "text/javascript"),
    "/projects.css": ("projects.css", "text/css"),
    "/markdown.js": ("markdown.js", "text/javascript"),
    "/math.js": ("math.js", "text/javascript"),
    "/math.css": ("math.css", "text/css"),
    "/katex/katex.min.js": ("katex/katex.min.js", "text/javascript"),
    "/katex/katex.min.css": ("katex/katex.min.css", "text/css"),
    "/splitter.js": ("splitter.js", "text/javascript"),
    "/entities.js": ("entities.js", "text/javascript"),
    "/flow.js": ("flow.js", "text/javascript"),
    "/library.js": ("library.js", "text/javascript"),
    "/library.css": ("library.css", "text/css"),
    "/model.js": ("model.js", "text/javascript"),
    "/lean.svg": ("lean.svg", "image/svg+xml"),
    "/community.svg": ("community.svg", "image/svg+xml"),
    "/codex.png": ("codex.png", "image/png"),
    "/mark.svg": ("mark.svg", "image/svg+xml"),
}
for font in (WEB / "katex" / "fonts").glob("KaTeX_*.woff2"):
    asset = "katex/fonts/" + font.name
    ASSETS["/" + asset] = (asset, "font/woff2")


def asset(path):
    file, mime = ASSETS[path]
    if path == "/recordings.json":
        return gzip.decompress((WEB.parent / "examples_data" / file).read_bytes()), mime
    return (WEB / file).read_bytes(), mime
