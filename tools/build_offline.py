"""Construit une page autonome avec les résultats, films, images et scripts de la démo."""
import argparse
import base64
import json
import mimetypes
from pathlib import Path


def build(site, output):
    assets = {}
    for path in sorted((site / "media").iterdir()):
        if path.suffix in {".mp4", ".webp"}:
            encoded = base64.b64encode(path.read_bytes()).decode("ascii")
            assets["media/" + path.name] = f"data:{mimetypes.guess_type(path)[0]};base64,{encoded}"
    payload = {
        "assets": assets,
        "json": {name: json.loads((site / name).read_text())
                 for name in ("resultats.json", "media/repere.json")},
    }
    script = (site / "demo.js").read_text()
    css = (site / "style.css").read_text()
    html = (site / "index.html").read_text()
    for path, url in assets.items():
        html = html.replace(f'src="{path}"', f'src="{url}"').replace(f'href="{path}"', f'href="{url}"')
    html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
    data = json.dumps(payload, ensure_ascii=False).replace("<", "\\u003c")
    html = html.replace('<script type="module" src="demo.js"></script>',
                        f'<script type="application/json" id="offline">{data}</script>\n<script type="module">{script}</script>')
    output.write_text(html)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(Path(__file__).resolve().parents[1], args.output)
