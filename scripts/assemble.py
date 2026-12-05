#!/usr/bin/env python3
"""Inline build/libs.js, build/cities.js and src/*.js into src/page.html -> dist/index.html."""
import pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PARTS = {
    "/*LIBS*/": ROOT / "build" / "libs.js",
    "/*CITIES*/": ROOT / "build" / "cities.js",
    "/*DIAL*/": ROOT / "src" / "dial.js",
    "/*PDF*/": ROOT / "src" / "pdf.js",
    "/*APP*/": ROOT / "src" / "app.js",
}

html = (ROOT / "src" / "page.html").read_text(encoding="utf-8")
for marker, path in PARTS.items():
    if html.count(marker) != 1:
        sys.exit(f"placeholder {marker} must appear exactly once in src/page.html")
    code = path.read_text(encoding="utf-8")
    if "</script" in code.lower():
        sys.exit(f"{path} contains '</script' and cannot be inlined")
    html = html.replace(marker, code)

out = ROOT / "dist" / "index.html"
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding="utf-8")
print(f"dist/index.html: {out.stat().st_size / 1024:.0f} KiB")
