#!/usr/bin/env python3
"""Inline build/libs.js, build/cities.js and src/*.js into src/page.html.

  assemble.py         -> dist/index.html      single self-contained file (Claude artifact)
  assemble.py --web   -> dist-web/            installable web app (PWA): index.html, manifest,
                                              icons, offline service worker, local PDF libraries
"""
import hashlib, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = "--web" in sys.argv
PARTS = {
    "/*LIBS*/": ROOT / "build" / "libs.js",
    "/*CITIES*/": ROOT / "build" / "cities.js",
    "/*DIAL*/": ROOT / "src" / "dial.js",
    "/*PDF*/": ROOT / "src" / "pdf.js",
    "/*APP*/": ROOT / "src" / "app.js",
}
MARKERS = {"<!--WEBHEAD-->": ROOT / "web" / "head.html", "<!--WEBTAIL-->": ROOT / "web" / "tail.html"}
VENDOR = {
    "vendor/jspdf.umd.min.js": ROOT / "node_modules" / "jspdf" / "dist" / "jspdf.umd.min.js",
    "vendor/svg2pdf.umd.min.js": ROOT / "node_modules" / "svg2pdf.js" / "dist" / "svg2pdf.umd.min.js",
}

html = (ROOT / "src" / "page.html").read_text(encoding="utf-8")
for marker, path in PARTS.items():
    if html.count(marker) != 1:
        sys.exit(f"placeholder {marker} must appear exactly once in src/page.html")
    code = path.read_text(encoding="utf-8")
    if "</script" in code.lower():
        sys.exit(f"{path} contains '</script' and cannot be inlined")
    html = html.replace(marker, code)
for marker, path in MARKERS.items():
    if html.count(marker) != 1:
        sys.exit(f"marker {marker} must appear exactly once in src/page.html")
    html = html.replace(marker, path.read_text(encoding="utf-8").strip() if WEB else "")

if not WEB:
    out = ROOT / "dist" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"dist/index.html: {out.stat().st_size / 1024:.0f} KiB")
    sys.exit()

out = ROOT / "dist-web"
shutil.rmtree(out, ignore_errors=True)
(out / "vendor").mkdir(parents=True)
shutil.copytree(ROOT / "web" / "icons", out / "icons")
shutil.copy(ROOT / "web" / "manifest.webmanifest", out)
for dest, src in VENDOR.items():
    shutil.copy(src, out / dest)
(out / "index.html").write_text(html, encoding="utf-8")
(out / ".nojekyll").write_text("")
shell = ["./", "index.html", "manifest.webmanifest"] + sorted(
    str(p.relative_to(out)) for p in out.rglob("*") if p.is_file() and p.parent != out)
digest = hashlib.sha256()
for f in sorted(p for p in out.rglob("*") if p.is_file()):
    digest.update(f.read_bytes())
sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
sw = sw.replace("__VERSION__", digest.hexdigest()[:12]).replace("__SHELL__", json.dumps(shell))
(out / "sw.js").write_text(sw, encoding="utf-8")
total = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
print(f"dist-web/: {len(shell)} cached files, {total / 1024:.0f} KiB, version {digest.hexdigest()[:12]}")
