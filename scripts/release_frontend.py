"""Publish a self-contained browser module graph for both GitHub Pages entry points.

Run python3 scripts/release_frontend.py after editing browser code. Use --check
to verify the committed assets. Older release directories serve cached HTML.
"""
import argparse
import hashlib
from pathlib import Path
import re
import tempfile


ROOT = Path(__file__).resolve().parents[1]
MODULES = ("app.js", "api.js", "config.js", "mac-consent.js", "passkeys.js",
           "perspective-ui.js", "perspectives.js", "revisit.js", "record-relations.js",
           "archive-cache.js", "archive-sync.js", "ontology-ui.js", "ontology-graph.js", "codex-queue.js",
           "offon-projects.js")
ENTRY = re.compile(r'(<script type="module" src=")\./(?:assets/releases/[0-9a-f]+/)?app\.js("></script>)')
STYLE = re.compile(r'(<link rel="stylesheet" href="\./style\.css)(?:\?v=[0-9a-f]+)?(">)')


def release(check):
    modules = {name: (ROOT / name).read_bytes() for name in MODULES}
    digest = hashlib.sha256()
    for name, source in sorted(modules.items()):
        digest.update(name.encode() + b"\0" + hashlib.sha256(source).digest())
    version = digest.hexdigest()[:20]
    dest = ROOT / "assets" / "releases" / version
    if not dest.exists():
        if check:
            raise SystemExit("Browser code has a new fingerprint. Run release_frontend.py.")
        dest.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
            staged = Path(temp) / version
            staged.mkdir()
            for name, source in modules.items():
                (staged / name).write_bytes(source)
            staged.rename(dest)
    if {f.name: f.read_bytes() for f in dest.iterdir()} != modules:
        raise SystemExit("The fingerprinted release differs from its source files.")

    index = ROOT / "index.html"
    script_url = "./" + (dest / "app.js").relative_to(ROOT).as_posix()
    page, count = ENTRY.subn(lambda m: m[1] + script_url + m[2], index.read_text(encoding="utf-8"))
    if count != 1:
        raise SystemExit("Expected one app.js module entry in index.html.")
    style_version = hashlib.sha256((ROOT / "style.css").read_bytes()).hexdigest()[:16]
    page, count = STYLE.subn(lambda m: m[1] + "?v=" + style_version + m[2], page)
    if count != 1:
        raise SystemExit("Expected one style.css stylesheet in index.html.")
    for entry in (index, ROOT / "mac-connect.html"):
        if entry.is_file() and entry.read_text(encoding="utf-8") == page:
            continue
        if check:
            raise SystemExit(f"{entry.name} needs the current release.")
        entry.write_text(page, encoding="utf-8")
    print(f"Frontend release {version}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    release(parser.parse_args().check)
