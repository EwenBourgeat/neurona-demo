"""Construit le site statique et la distribution locale sans installer de dépendances."""
import argparse
import csv
from datetime import datetime, timezone
import gzip
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parent
REVISION = "64b81f831ff72ae5ab3b427a500e4a3f217ec376"
SCIENCE_URL = f"https://codeload.github.com/EwenBourgeat/neurona/tar.gz/{REVISION}"
MOTORS = ("M1", "DM2")
FIELDS = ("leg", "sensor", "speed", "delta", "vrms", "bin", "voie", "direction", "start", "stop", "peak", "train")
MODEL_MODULES = (
    "apprentissage", "apprentissage_gps", "apprentissage_profils", "apprentissage_reseaux",
    "jumeau", "voie_extraction", "signatures", "b2_extraction",
)


def download_science(destination):
    """Le clonage Vercel peut omettre les sous-modules publics."""
    destination.mkdir()
    prefix = f"neurona-{REVISION}/"
    with urlopen(SCIENCE_URL, timeout=100) as response:
        with tarfile.open(fileobj=response, mode="r|gz") as archive:
            for entry in archive:
                if not entry.isfile() or not entry.name.startswith(prefix):
                    continue
                path = Path(entry.name[len(prefix):])
                if path.is_absolute() or ".." in path.parts:
                    raise ValueError(f"Chemin d’archive invalide : {entry.name}")
                target = destination / path
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(entry) as source, target.open("wb") as output:
                    shutil.copyfileobj(source, output)


def examples(science, out):
    with gzip.open(science / "reports/final/carte.csv.gz", "rt", encoding="utf-8", newline="") as stream:
        campaigns = {name: [] for name in MOTORS}
        for row in csv.DictReader(stream):
            if row["reason"] != "retenue" or int(row["origin"]) != 0:
                continue
            name = {"lot1": "M1", "lot2": "DM2"}[row["lot"]]
            campaigns[name].append({
                **{column: row[column] for column in FIELDS},
                "sensor": row["homologue"], "train": name,
            })
    summary = []
    for name, rows in campaigns.items():
        starts = {}
        for row in rows:
            leg, start = int(row["leg"]), int(float(row["start"]))
            starts[leg] = min(start, starts.get(leg, start))
        summary.append({
            "train": name, "passages": len(starts), "sensors": len({r["sensor"] for r in rows}),
            "measures": len(rows),
            "date": datetime.fromtimestamp(min(starts.values()) / 1000, timezone.utc).date().isoformat(),
        })
        if name == "DM2":
            first = sorted(starts, key=starts.get)[:4]
            subset = [row for row in rows if int(row["leg"]) in first]
            subset.sort(key=lambda r: (first.index(int(r["leg"])), r["sensor"], int(r["bin"])))
            with (out / "exemple.csv").open("w", encoding="utf-8", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=FIELDS)
                writer.writeheader()
                writer.writerows(subset)
    (out / "reference.json").write_text(json.dumps({"trains": summary}, ensure_ascii=False), encoding="utf-8")
    (out / "reference").mkdir(exist_ok=True)
    shutil.copyfile(science / "reports/final/carte.html", out / "reference/carte.html")


def portable(science, out):
    files = [ROOT / f for f in ("server.py", "analysis_engine.py", "lancer.py", "requirements.txt", "README.md")]
    files.extend(p for p in (ROOT / "web").iterdir() if p.is_file())
    sources = list((science / "src").rglob("*.py"))
    sources += [science / "src/fusion/reference_ia.json.gz", science / "requirements.txt",
                science / "reports/final/carte.csv.gz", science / "reports/final/carte.html"]
    sources.extend((science / "reports/frozen").glob("*"))
    sources += [science / f"experiments/ft3-decouverte/{name}.py" for name in MODEL_MODULES]
    with zipfile.ZipFile(out / "Neurona-Atelier.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(files):
            archive.write(path, "Neurona-Atelier/" + str(path.relative_to(ROOT)))
        for path in sorted(sources):
            if path.is_file():
                archive.write(path, "Neurona-Atelier/science/" + str(path.relative_to(science)))
        archive.write(out / "exemple.csv", "Neurona-Atelier/exemple/DM2-4-passages.csv")


def build(out):
    out.mkdir(parents=True, exist_ok=True)
    (out / "assets").mkdir(exist_ok=True)
    for asset in (ROOT / "web").iterdir():
        if asset.is_file() and asset.suffix != ".html":
            shutil.copyfile(asset, out / "assets" / asset.name)
    page = (ROOT / "web/index.html").read_text(encoding="utf-8")
    tag = 'data-runtime="local"'
    if page.count(tag) != 1:
        raise ValueError("Le mode d’exécution local doit être identifié dans web/index.html.")
    (out / "index.html").write_text(page.replace(tag, 'data-runtime="browser"'), encoding="utf-8")

    with tempfile.TemporaryDirectory(prefix="neurona-build-") as tmp:
        stage = Path(tmp)
        science = ROOT / "science"
        worker_root = ROOT
        if not (science / "reports/final/carte.csv.gz").is_file():
            science = stage / "science"
            download_science(science)
            shutil.copytree(ROOT / "browser", stage / "browser")
            shutil.copyfile(ROOT / "analysis_engine.py", stage / "analysis_engine.py")
            worker_root = stage
        examples(science, out)
        portable(science, out)
        subprocess.run([sys.executable, str(worker_root / "browser/build.py"), str(out)], check=True)
    for file in ("index.html", "exemple.csv", "reference.json", "reference/carte.html",
                 "assets/browser-station.js", "assets/analysis-worker.js", "assets/science.zip", "Neurona-Atelier.zip"):
        if not (out / file).is_file():
            raise ValueError(f"Ressource publique absente : {file}")
    print(f"Site prêt dans {out}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, default=ROOT / "dist")
    build(parser.parse_args().output.resolve())
