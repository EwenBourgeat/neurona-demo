"""Entrée Python du worker. Les fichiers capteurs montés restent sur l'appareil."""
import json
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

from analysis_engine import Engine, load_campaign


def archive_entries(filename):
    with ZipFile(filename) as archive:
        members = []
        seen = set()
        for entry in archive.infolist():
            path = PurePosixPath(entry.filename.replace("\\", "/"))
            if entry.is_dir() or path.suffix.lower() != ".csv":
                continue
            if any(part.startswith((".", "__MACOSX")) for part in path.parts):
                continue
            if path.name in seen:
                raise ValueError("Deux CSV du ZIP ont le même nom.")
            seen.add(path.name)
            members.append(dict(entry=entry.filename, name=path.name, size=entry.file_size))
        if not 1 <= len(members) <= 5 or sum(m["size"] for m in members) > 10 * 1024**3:
            raise ValueError("Le ZIP doit contenir 1 à 5 CSV d’une acquisition de 10 Gio maximum.")
        return json.dumps(members)


def read_member(filename, entry, write):
    with ZipFile(filename) as archive, archive.open(entry) as stream:
        while chunk := stream.read(1024 * 1024):
            write(memoryview(chunk))


def analyze(files_json, sensor, example, progress):
    if example:
        progress("Ouverture des quatre passages de DM2", 7)
        target = engine.data["DM2"].query("passage <= 4").copy()
        label = "DM2"
    else:
        progress("Extraction des tronçons de 20 m", 7)
        paths = [Path("/campagne") / name for name in json.loads(files_json)]
        target, label = load_campaign(paths, sensor or None)
    report, rows = engine.analyze(target, label, progress)
    rows.to_csv("/tmp/predictions.csv", index=False, float_format="%.8g")
    return json.dumps(report, ensure_ascii=False, allow_nan=False)


engine = Engine()
