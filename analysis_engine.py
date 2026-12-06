"""Analyse chronologique des acquisitions, avec les modèles du notebook Neurona."""

from pathlib import Path
import re
import sys

import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

ROOT = Path(__file__).resolve().parent
SCIENCE = ROOT / "science"
sys.path[:0] = [str(SCIENCE), str(SCIENCE / "experiments/ft3-decouverte")]

from apprentissage import Encoder, MOTORS, fit_classic, infer_classic
from src.audit_route import Route
from src.frozen import infer, load_bundle
from src.fusion.ingestion import Acquisition, read_windows
from src.windows import COLUMNS

FIELDS = [
    "leg",
    "sensor",
    "speed",
    "delta",
    "vrms",
    "bin",
    "voie",
    "direction",
    "start",
    "stop",
]
REFERENCE = SCIENCE / "reports/final/carte.csv.gz"
TRAINS = {"lot1": "M1", "lot2": "DM2"}


def normalize(frame):
    missing = set(FIELDS) - set(frame)
    if missing:
        raise ValueError(
            "Colonnes absentes du CSV de tronçons : " + ", ".join(sorted(missing))
        )
    w = frame[FIELDS].copy()
    w["peak"] = (
        pd.to_numeric(frame["peak"], errors="raise") if "peak" in frame else np.nan
    )
    if w.empty:
        raise ValueError("Le fichier ne contient aucun tronçon exploitable.")
    for column in ("speed", "delta", "vrms", "bin", "start", "stop", "leg"):
        w[column] = pd.to_numeric(w[column], errors="coerce")
        if not np.isfinite(w[column]).all():
            raise ValueError(f"Valeur manquante ou invalide dans {column}.")
    for column in ("start", "stop", "bin", "leg"):
        if (w[column] % 1 != 0).any():
            raise ValueError(f"Valeur entière attendue dans {column}.")
        w[column] = w[column].astype("int64")
    if (
        w.bin.lt(0).any()
        or w.vrms.le(0).any()
        or not w.speed.between(20, 120).all()
        or (w.stop < w.start).any()
    ):
        raise ValueError(
            "Vérifiez les vitesses (20 à 120 km/h), les Vrms positifs et les bornes des tronçons."
        )
    w["sensor"] = (
        w.sensor.astype(str).str.upper().str.extract(r"(B\d+-TM\d+)$", expand=False)
    )
    if not w.sensor.isin(MOTORS).all():
        raise ValueError("Positions capteurs acceptées : " + ", ".join(MOTORS))
    if not w.direction.isin(["E", "O"]).all() or w.voie.isna().any():
        raise ValueError("Renseignez la voie et le sens (E ou O) de chaque tronçon.")
    if w.duplicated(["leg", "sensor", "bin", "voie", "direction"]).any():
        raise ValueError(
            "Le fichier contient des mesures en double pour le même passage."
        )
    legs = (
        w.groupby("leg")
        .agg(start=("start", "min"), stop=("stop", "max"))
        .sort_values("start")
    )
    if (legs.start <= legs.stop.cummax().shift()).any():
        raise ValueError(
            "Les passages doivent être chronologiques et leurs périodes distinctes."
        )
    w["passage"] = w.leg.map({leg: i for i, leg in enumerate(legs.index, 1)})
    w["classe"] = (w.speed // 2).astype(int)
    return w.sort_values(["passage", "sensor", "bin"]).reset_index(drop=True)


def archives():
    cols = list(set(FIELDS + ["homologue", "lot", "reason", "origin", "peak"]))
    data = pd.read_csv(REFERENCE, usecols=cols)
    data = data[data.reason.eq("retenue") & data.origin.eq(0)].copy()
    data["sensor"] = data.homologue
    return {name: normalize(data[data.lot.eq(lot)]) for lot, name in TRAINS.items()}


def load_campaign(paths, sensor_hint=None):
    if not paths or len(paths) > 5:
        raise ValueError(
            "Déposez un CSV de tronçons ou jusqu’à cinq CSV de capteurs simultanés."
        )
    header = paths[0].open(encoding="utf-8-sig")
    with header:
        first_line = header.readline(65536)
    sep = ";" if first_line.count(";") > first_line.count(",") else ","
    names = set(pd.read_csv(paths[0], sep=sep, nrows=0).columns)
    if "vrms" in names:
        if len(paths) != 1:
            raise ValueError("Importez un seul CSV de tronçons par analyse.")
        frame = pd.read_csv(paths[0], sep=sep)
        if "reason" in frame:
            frame = frame[frame.reason.eq("retenue")].copy()
        if "origin" in frame:
            frame = frame[frame.origin.eq(0)].copy()
        if "homologue" in frame:
            frame["sensor"] = frame.homologue
        trains = (
            frame["train"].dropna().astype(str).unique() if "train" in frame else []
        )
        if len(trains) > 1:
            raise ValueError(
                "Ce fichier contient plusieurs rames. Importez une rame à la fois."
            )
        return normalize(frame), str(trains[0]) if len(trains) else paths[0].stem
    motors, cars = {}, set()
    for path in paths:
        if not set(COLUMNS).issubset(pd.read_csv(path, sep=";", nrows=0).columns):
            raise ValueError(
                "Format inconnu. Utilisez les CSV capteurs Alstom ou les colonnes du fichier d’exemple."
            )
        match = re.search(r"(?:(DM\d+|M\d+)-)?(B\d+-TM\d+)$", path.stem, re.I)
        motor = match[2].upper() if match else sensor_hint if len(paths) == 1 else None
        if motor not in MOTORS:
            raise ValueError(
                f"Capteur inconnu pour {path.name}. Indiquez sa position ou conservez le suffixe B1-TM1, B1-TM2, B2-TM1 ou B2-TM2."
            )
        if motor in motors:
            raise ValueError(
                f"Deux fichiers portent la position {motor}. Importez une seule acquisition à la fois."
            )
        motors[motor] = path
        if match and match[1]:
            cars.add(match[1].upper())
    if len(cars) > 1:
        raise ValueError("Les fichiers capteurs doivent appartenir à la même rame.")
    train = next(iter(cars), "Rame importée")
    identifiers = {s: s for s in motors}
    acq = Acquisition(
        paths[0].parent,
        "import",
        train,
        motors,
        dict.fromkeys(motors, "inconnue"),
        identifiers,
        identifiers,
    )
    rules, _ = load_bundle(SCIENCE / "reports/frozen")
    common = Route(
        *(np.asarray(rules["geometry"][k]) for k in ("vertices", "distance", "core"))
    )
    try:
        w, _, _, _ = read_windows([acq], common)
    except ValueError as exc:
        raise ValueError(
            "Extraction impossible. Vérifiez la couverture GPS et la présence de passages complets. "
            + str(exc)[:280]
        ) from exc
    return normalize(w[w.origin.eq(0)]), train


def fit(source, history):
    training = pd.concat([source, history], ignore_index=True)
    encoder = Encoder(training)
    x = encoder.transform(training)
    y = training.vrms.to_numpy()
    return encoder, {
        name: fit_classic(name, x, y, source, history) for name in ("table", "boosting")
    }


class Engine:
    def __init__(self):
        self.data = archives()
        self.frozen = load_bundle(SCIENCE / "reports/frozen")
        self.cold = {}
        # Les deux démarrages à froid sont prêts avant le premier import.
        with threadpool_limits(1):
            for names in [("M1",), ("M1", "DM2")]:
                source = pd.concat(
                    [self.data[n] for n in names], ignore_index=True
                ).assign(lot="lot1")
                self.cold[names] = (source, fit(source, source.iloc[:0]))

    def analyze(self, target, label, progress):
        target = target.assign(lot="lot2")
        names = tuple(
            n for n, g in self.data.items() if g.stop.max() < target.start.min()
        )
        total = int(target.passage.max())
        skipped = 0
        if names in self.cold:
            source, cold = self.cold[names]
        elif not names:
            if total < 2:
                raise ValueError(
                    "Cette acquisition précède la référence. Deux passages sont nécessaires pour en réserver un au calage et évaluer le suivant."
                )
            source = target[target.passage.eq(1)].copy().assign(lot="lot1")
            cold = fit(source, source.iloc[:0])
            skipped = 1
        else:
            source = pd.concat([self.data[n] for n in names], ignore_index=True).assign(
                lot="lot1"
            )
            cold = fit(source, source.iloc[:0])
        predicted = []
        history = target.iloc[:0]
        for passage, current in target[target.passage.gt(skipped)].groupby(
            "passage", sort=True
        ):
            progress(
                f"Analyse du passage {passage} sur {total}",
                int(12 + 84 * (passage - 1) / total),
            )
            encoder, models = fit(source, history) if len(history) else cold
            x = encoder.transform(current)
            frame = current[FIELDS + ["passage", "peak"]].copy()
            for model in ("table", "boosting"):
                frame[model] = infer_classic(model, models[model], x, current)
                frame["erreur_" + model + "_mg"] = (
                    1000 * (frame[model] - frame.vrms).abs()
                )
            predicted.append(frame)
            history = pd.concat([history, current], ignore_index=True)
        rows = pd.concat(predicted, ignore_index=True)
        fixed = None
        if "M1" in names:
            baseline = infer(rows, *self.frozen)
            rows["attendu_fixe_M1_g"] = baseline.expected
            rows["rapport_seuil_vibration"] = baseline.zone_ratio
            rows["rapport_seuil_choc"] = baseline.shock_ratio
            fixed = dict(
                vibration=int(baseline.zone_ratio.gt(1).sum()),
                tested=int(baseline.zone_ratio.notna().sum()),
                shocks=int(baseline.shock_ratio.gt(1).sum()),
                shock_tested=int(baseline.shock_ratio.notna().sum()),
            )
        stats = (
            rows.groupby("passage")
            .agg(
                mesures=("vrms", "size"),
                table=("erreur_table_mg", "mean"),
                boosting=("erreur_boosting_mg", "mean"),
            )
            .reset_index()
        )
        scores = {m: round(float(stats[m].mean()), 2) for m in ["table", "boosting"]}
        ratios = rows.assign(ratio=rows.vrms / rows.table.where(rows.table.gt(0)))
        sectors = (
            ratios.groupby(["voie", "direction", "bin"])
            .agg(
                ratio=("ratio", "median"),
                passages=("leg", "nunique"),
                mesures=("vrms", "size"),
            )
            .reset_index()
        )
        sectors = sectors[sectors.passages.ge(2)].dropna().nlargest(8, "ratio")
        return (
            dict(
                train=label,
                reference=list(names) or ["Premier passage importé"],
                calibration=skipped,
                passages=total,
                evaluated=len(stats),
                measures=len(rows),
                sensors=int(rows.sensor.nunique()),
                scores=scores,
                fixed=fixed,
                evolution=stats.round(3).to_dict("records"),
                sectors=sectors.round(3).to_dict("records"),
            ),
            rows,
        )
