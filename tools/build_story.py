"""Injecter les deux repères publiés, puis empaqueter le même récit en HTML autonome."""
import argparse
import base64
import json
from pathlib import Path
import re


def build(site, output):
    facts = json.loads((site / "archive/resultats.json").read_text())
    page = site / "index.html"
    html = re.sub(r'<b data-fait="(width|hz)">\d*</b>',
                  lambda m: f'<b data-fait="{m[1]}">{facts[m[1]]}</b>', page.read_text())
    if html != page.read_text():
        page.write_text(html)
    if output is None:
        return
    poster = base64.b64encode((site / "film/depart.jpg").read_bytes()).decode("ascii")
    film = base64.b64encode((site / "film/travelling.mp4").read_bytes()).decode("ascii")
    css = (site / "style.css").read_text()
    script = (site / "recit.js").read_text()
    html = html.replace('href="film/depart.jpg"', f'href="data:image/jpeg;base64,{poster}"')
    html = html.replace('src="film/depart.jpg"', f'src="data:image/jpeg;base64,{poster}"')
    html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
    html = html.replace('<script type="module" src="recit.js"></script>',
                        f'<script type="application/octet-stream" id="film-autonome">{film}</script>\n<script type="module">{script}</script>')
    output.write_text(html)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline",type=Path)
    args = parser.parse_args()
    build(Path(__file__).resolve().parents[1], args.offline)
