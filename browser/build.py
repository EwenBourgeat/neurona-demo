"""Bundle the Python analysis and its frozen data for the browser worker."""
import argparse
from pathlib import Path
import shutil
import zipfile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SCIENCE = ROOT / "science"
EXPERIMENTS = ("apprentissage", "apprentissage_gps", "apprentissage_profils",
               "apprentissage_reseaux", "jumeau", "voie_extraction", "signatures",
               "b2_extraction")


def build(destination):
    assets = destination / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(HERE / "worker.js", assets / "analysis-worker.js")
    with zipfile.ZipFile(assets / "science.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
        bundle.write(ROOT / "analysis_engine.py", "analysis_engine.py")
        bundle.write(HERE / "execution.py", "execution.py")
        for path in sorted((SCIENCE / "src").rglob("*.py")):
            source = path.read_text(encoding="utf-8")
            # These dependencies implement offline energy metering and publication
            # plots. Load them only in their command-line functions, keeping the
            # scientific calculations and their original imports otherwise intact.
            if path.name == "audit_energy.py":
                source = source.replace("from codecarbon import OfflineEmissionsTracker\n", "")
                source = source.replace("def measure(phase, notes):\n",
                                        "def measure(phase, notes):\n    from codecarbon import OfflineEmissionsTracker\n")
            elif path.name == "cold.py":
                source = source.replace("from .reporting import csv, save_alerts\n", "")
                for function in ("cold_intervals(out, result)", "publish_cold(dest, routes, p, model)"):
                    declaration = f"def {function}:\n"
                    source = source.replace(declaration, declaration + "    from .reporting import csv, save_alerts\n")
            bundle.writestr(str(path.relative_to(ROOT)), source)
        paths = [SCIENCE / "experiments/ft3-decouverte" / (name + ".py") for name in EXPERIMENTS]
        paths += list((SCIENCE / "reports/frozen").glob("*"))
        paths += [SCIENCE / "reports/final/carte.csv.gz"]
        for path in paths:
            bundle.write(path, str(path.relative_to(ROOT)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    build(parser.parse_args().destination)
