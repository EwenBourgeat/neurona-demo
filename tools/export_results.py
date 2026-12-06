"""Construit le jeu public en liste blanche depuis un checkout de neurona."""
import argparse
import ast
from collections import defaultdict
import csv
import gzip
import json
from pathlib import Path
import re
from statistics import mean, median
import subprocess


def rows(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream)


def notebook_section(repo, filename, title):
    notebook = json.loads((repo / "notebooks" / filename).read_text())
    return next(text for cell in notebook["cells"] if cell["cell_type"] == "markdown"
                for text in ["".join(cell["source"])] if text.splitlines()[0].lstrip("# ") == title)


def model_tables(repo):
    section = notebook_section(repo, "comparaison_ia.ipynb", "Le modèle d’IA retenu : le boosting adaptatif")
    tables = []
    for block in section.split("\n\n"):
        if not block.startswith("| Modèle |"):
            continue
        lines = [line.strip().strip("|").split("|") for line in block.strip().splitlines()]
        cells = [[value.strip().replace("**", "") for value in line] for line in lines]
        tables.append(dict(headers=cells[0], rows=cells[2:]))
    fixed, adaptive = tables
    for table in (fixed, adaptive):
        assert all(len(row) == len(table["headers"]) for row in table["rows"])
    return dict(fixed=fixed, adaptive=adaptive)


def fleet_profile(repo, final):
    section = notebook_section(repo, "neurona_alstom.ipynb",
                               "Les trois tableaux statistiques : train 1, train 2 et commun")
    speed, motor = re.search(r"écart à (\d+) km/h sur ([\w-]+)", section).groups()
    step = int(re.search(r"classe de vitesse de (\d+) km/h", section)[1])
    by_speed = defaultdict(dict)
    for row in rows(final / "profils_vitesse.csv"):
        if row["voie"] == "commune" and row["homologue"] == motor and int(row["fenetres"]) >= 5:
            by_speed[int(row["classe_kmh"])][row["train"]] = 1000 * float(row["vrms_median_g"])
    curve = []
    for k in range(min(by_speed), max(by_speed) + 1, step):
        first = by_speed[k].get("lot1")
        second = by_speed[k].get("lot2")
        common = (first + second) / 2 if first is not None and second is not None else None
        curve.append(dict(speed=k, m1=first, dm2=second, fleet=common))
    point = by_speed[int(speed)]
    assert all(f"{round(point[lot])} mg" in section for lot in ("lot1", "lot2"))
    return dict(motor=motor, speed=int(speed), step=step, curve=curve)


def route_profiles(final):
    values = defaultdict(list)
    journeys = defaultdict(set)
    shock_journeys = defaultdict(set)
    extent = defaultdict(int)
    for row in rows(final / "carte.csv.gz"):
        route = row["voie"] + "-" + row["direction"]
        cell = int(row["bin"])
        extent[route] = max(extent[route], cell + 1)
        if row["reason"] == "retenue" and row["ratio"]:
            values[route, cell].append(float(row["ratio"]))
            journeys[route, cell].add((row["train"], row["leg"]))
    for row in rows(final / "shocks.csv"):
        if any(row[key] == "True" for key in ["moteur_20", "passage_20", "train_20"]):
            key = row["voie"] + "-" + row["direction"], int(row["bin"])
            shock_journeys[key].add((row["train"], row["leg"]))
    result = {}
    for route, size in sorted(extent.items()):
        result[route] = []
        for cell in range(size):
            key = route, cell
            passages = len(journeys[key])
            ratio = round(median(values[key]), 4) if passages >= 2 else None
            result[route].append([ratio, passages, len(shock_journeys[key])])
    return result


def build(repo):
    final = repo / "reports/final"
    ft = repo / "experiments/ft3-decouverte"
    note = (repo / "docs/note-synthese.md").read_text()
    report = (final / "rapport.md").read_text()
    energy = (final / "energie.md").read_text()
    top = []
    for r in rows(final / "top.csv"):
        top.append(dict(rank=int(r["rank"]), route=r["voie"], direction=r["direction"],
                        start=int(r["position_m"]), end=int(r["end_m"]), zone=r["zone"] == "True",
                        shock=r["choc"] == "True", attribution=r["attribution"],
                        matches=int(r["passages"]), observed=int(r["observed_passages"]),
                        reason=r["pourquoi_inspecter"], measured=float(r["vrms"]), expected=float(r["expected"])))
    sectors = defaultdict(dict)
    for r in rows(ft / "b2_secteurs.csv"):
        if r["moitie"] == "tous" and r["sensor"].startswith("B2-"):
            sectors[int(r["secteur"])][r["sensor"]] = float(r["rapport"])
    names = {"table": "Table auto-calibrée", "boosting": "Gradient boosting", "profond": "Réseau profond"}
    horizons = defaultdict(dict)
    test_sizes = set()
    for r in rows(ft / "apprentissage_horizons.csv"):
        if r["mode"] == "conjoint" and r["modele"] in names:
            horizons[int(r["k"])][r["modele"]] = float(r["mae_mg"])
            test_sizes.add(int(r["passages"]))
    assert len(test_sizes) == 1 and all(set(h) == set(names) for h in horizons.values())
    for r in rows(ft / "apprentissage_tableau.csv"):
        for key, name in names.items():
            if r["Modèle"] == name and r["Entraînement"] == "Conjoint":
                for field, value in r.items():
                    if match := re.fullmatch(r"(\d+) passages \(mg\)", field):
                        assert abs(float(value) - horizons[int(match[1])][key]) < .000051
    # Le cycle précédent publie la même table sur le même horizon à chaque k.
    # Vérifier les passages et les budgets communs avant de réunir les séries.
    table_tests = defaultdict(dict)
    for r in rows(ft / "jumeau_horizon.csv"):
        if r["methode"] == "adapte":
            group = table_tests[int(r["anterieurs"])]
            assert r["passage_test"] not in group
            group[r["passage_test"]] = float(r["mae_mg"])
    fixed_test = set(table_tests[0])
    assert len(fixed_test) == next(iter(test_sizes))
    assert all(set(v) == fixed_test for v in table_tests.values())
    assert sorted(table_tests) == list(range(max(horizons) + 1))
    table_curve = [mean(table_tests[k].values()) for k in sorted(table_tests)]
    assert all(abs(table_curve[k] - h["table"]) < 1e-6 for k,h in horizons.items())
    axes = ast.literal_eval(re.search(r"^AXES = (\[.*\])", (repo / "src/exploration.py").read_text(), re.M)[1])
    width = int(re.search(r"franchissements de (\d+) m", note)[1])
    n, trains = re.search(r"de (\d+) passages et (\d+) train", report).groups()
    docker = re.search(r"Commande Docker sur l’hôte [^|]+\|[^|]+\| ([\d,]+) Wh", energy)[1]
    spatial = next(r for r in rows(repo / "experiments/comparatif-modeles/resultats.csv")
                   if r["plan"] == "blocs5" and r["modele"] == "boosting")
    result = dict(revision=subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip(),
                  width=width, hz=int(re.search(r"\((\d+) Hz\)", note)[1]), axes=len(axes),
                  passages=int(n), trains=int(trains), energyWh=float(docker.replace(",", ".")),
                  windows=int(re.search(r"sur les (\d+) franchissements", report)[1]),
                  minGain=float(re.search(r"seuil utile de (\d+) mg", note)[1]),
                  spatialGainMg=1000 * float(spatial["gain_mae"]), spatialBlocks=int(spatial["plis"]),
                  modelTables=model_tables(repo), fleetProfile=fleet_profile(repo, final),
                  candidates=len(top), top=top, profiles=route_profiles(final), sectors=[s for _,s in sorted(sectors.items())],
                  future=test_sizes.pop(), tableCurve=table_curve, horizons=[dict(k=k, **h) for k,h in sorted(horizons.items())])
    assert len(top) == int(next(rows(final / "top_stats.csv"))["observed"])
    assert all(len(s) == 2 for s in result["sectors"])
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "resultats.json")
    args = parser.parse_args()
    args.out.write_text(json.dumps(build(args.repo), ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
