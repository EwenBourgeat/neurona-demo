"""Serveur local de l'application Neurona."""

import os

for variable in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[variable] = "1"

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
import json
from pathlib import Path
import shutil
import tempfile
from threading import Lock
from urllib.parse import urlsplit
from uuid import uuid4
from zipfile import ZipFile, is_zipfile
import logging

from flask import Flask, abort, jsonify, request, send_file, send_from_directory
from waitress import serve

from analysis_engine import Engine, FIELDS, ROOT, SCIENCE, load_campaign

LIMIT = 10 * 1024**3
app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=LIMIT, MAX_FORM_PARTS=12)
storage = Path(
    os.environ.get("NEURONA_APP_DATA", Path.home() / ".local/share/neurona-atelier")
)
storage.mkdir(parents=True, exist_ok=True)
engine = Engine()
workers = ThreadPoolExecutor(max_workers=1)
active = {}
lock = Lock()


def saved_runs():
    results = []
    for path in storage.glob("*/result.json"):
        results.append(json.loads(path.read_text(encoding="utf-8")))
    return sorted(results, key=lambda r: r["date"], reverse=True)


def safe_name(name):
    name = Path(name.replace("\\", "/")).name
    if not name or len(name) > 240 or any(ord(c) < 32 for c in name):
        raise ValueError("Nom de fichier invalide.")
    return name


def unpack(paths, directory):
    if len(paths) == 1 and paths[0].suffix.lower() == ".zip":
        if not is_zipfile(paths[0]):
            raise ValueError("Cette archive ZIP est illisible.")
        with ZipFile(paths[0]) as z:
            csvs = [
                v
                for v in z.infolist()
                if not v.is_dir()
                and v.filename.lower().endswith(".csv")
                and not any(
                    p.startswith((".", "__MACOSX")) for p in Path(v.filename).parts
                )
            ]
            if not 1 <= len(csvs) <= 5 or sum(v.file_size for v in csvs) > LIMIT:
                raise ValueError(
                    "Le ZIP doit contenir 1 à 5 CSV d’une seule acquisition (10 Gio maximum)."
                )
            targets = []
            for item in csvs:
                target = directory / safe_name(item.filename)
                if target in targets:
                    raise ValueError("Deux CSV du ZIP ont le même nom.")
                with z.open(item) as src, target.open("xb") as dest:
                    shutil.copyfileobj(src, dest, 1024 * 1024)
                targets.append(target)
        return targets
    if not all(p.suffix.lower() == ".csv" for p in paths):
        raise ValueError("Déposez des CSV ou une seule archive ZIP.")
    return paths


def run_job(key, temp, paths, hint, example):
    def progress(message, percent):
        with lock:
            active[key].update(state="running", message=message, percent=percent)

    try:
        progress("Préparation des tronçons de 20 m", 5)
        if example:
            target = engine.data["DM2"].query("passage <= 4").copy()
            label = "DM2"
        else:
            target, label = load_campaign(unpack(paths, Path(temp.name)), hint)
        progress("Préparation des références antérieures à l’acquisition", 12)
        report, rows = engine.analyze(target, label, progress)
        report.update(
            id=key, date=datetime.now(timezone.utc).isoformat(), example=example
        )
        folder = storage / key
        folder.mkdir(exist_ok=True)
        rows.to_csv(folder / "predictions.csv", index=False, float_format="%.8g")
        output = folder / "result.tmp"
        output.write_text(
            json.dumps(report, ensure_ascii=False, allow_nan=False), encoding="utf-8"
        )
        output.replace(folder / "result.json")
        with lock:
            active.pop(key, None)
    except Exception as exc:
        logging.exception("Analyse %s interrompue", key)
        if isinstance(exc, (ValueError, UnicodeError)):
            message = str(exc)[:650]
        else:
            message = "Le calcul a échoué. Vérifiez le format des données et la couverture GPS."
        with lock:
            active[key].update(state="error", message=message, percent=0)
    finally:
        if temp is not None:
            temp.cleanup()


@app.before_request
def same_origin():
    origin = request.headers.get("Origin")
    if request.method == "POST" and origin and urlsplit(origin).netloc != request.host:
        abort(403)


@app.get("/")
def index():
    return send_from_directory(ROOT / "web", "index.html")


@app.get("/assets/<name>")
def asset(name):
    return send_from_directory(ROOT / "web", name)


@app.get("/api/reference")
def reference():
    trains = [
        dict(
            train=n,
            passages=int(w.passage.max()),
            sensors=int(w.sensor.nunique()),
            measures=len(w),
            date=datetime.fromtimestamp(float(w.start.min()) / 1000, timezone.utc)
            .date()
            .isoformat(),
        )
        for n, w in engine.data.items()
    ]
    return jsonify(trains=trains)


@app.get("/reference/carte")
def reference_map():
    return send_file(SCIENCE / "reports/final/carte.html")


@app.get("/exemple.csv")
def sample():
    frame = (
        engine.data["DM2"].query("passage <= 4")[FIELDS + ["peak"]].assign(train="DM2")
    )
    return send_file(
        BytesIO(frame.to_csv(index=False).encode()),
        mimetype="text/csv",
        as_attachment=True,
        download_name="DM2-4-passages.csv",
    )


@app.get("/api/runs")
def history():
    return jsonify(
        [
            {
                k: r[k]
                for k in ("id", "date", "train", "passages", "measures", "example")
            }
            for r in saved_runs()
        ]
    )


@app.post("/api/runs")
def submit():
    key = uuid4().hex
    temp = None
    example = request.args.get("example") == "dm2"
    paths = []
    hint = None
    try:
        if not example:
            files = request.files.getlist("files")
            hint = request.form.get("sensor") or None
            if not 1 <= len(files) <= 5:
                raise ValueError("Sélectionnez un ZIP ou 1 à 5 fichiers CSV.")
            temp = tempfile.TemporaryDirectory(prefix="neurona-import-")
            for file in files:
                target = Path(temp.name) / safe_name(file.filename or "")
                if target in paths:
                    raise ValueError("Deux fichiers portent le même nom.")
                if target.suffix.lower() not in (".csv", ".zip"):
                    raise ValueError("Formats acceptés : CSV et ZIP.")
                file.save(target, buffer_size=1024 * 1024)
                paths.append(target)
        with lock:
            active[key] = dict(
                id=key,
                state="queued",
                message="En attente du moteur d’analyse",
                percent=0,
            )
        workers.submit(run_job, key, temp, paths, hint, example)
    except (ValueError, OSError) as exc:
        if temp is not None:
            temp.cleanup()
        return jsonify(error=str(exc)), 400
    return jsonify(id=key), 202


def run_folder(key):
    if len(key) != 32 or any(c not in "0123456789abcdef" for c in key):
        abort(404)
    return storage / key


@app.get("/api/runs/<key>")
def status(key):
    folder = run_folder(key)
    with lock:
        if key in active:
            return jsonify(dict(active[key]))
    if (folder / "result.json").is_file():
        return jsonify(
            state="done", result=json.loads((folder / "result.json").read_text())
        )
    abort(404)


@app.get("/api/runs/<key>/export")
def export(key):
    folder = run_folder(key)
    if not (folder / "result.json").is_file():
        abort(404)
    return send_file(
        folder / "predictions.csv",
        as_attachment=True,
        download_name=f"neurona-{key[:8]}.csv",
    )


@app.errorhandler(413)
def too_large(error):
    return jsonify(error="La limite d’un import est de 10 Gio."), 413


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=43075)
    args = parser.parse_args()
    print(f"Neurona est prêt sur http://127.0.0.1:{args.port}", flush=True)
    serve(
        app,
        host="127.0.0.1",
        port=args.port,
        threads=6,
        max_request_body_size=LIMIT,
        channel_timeout=900,
    )
