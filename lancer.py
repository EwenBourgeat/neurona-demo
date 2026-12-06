"""Lance la station sur cet ordinateur, avec installation au premier démarrage."""

import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import urlopen
import venv
import webbrowser

root = Path(__file__).resolve().parent
url = "http://127.0.0.1:43075"
python = root / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
if sys.version_info[:2] != (3, 12):
    raise SystemExit("Lancez ce fichier avec Python 3.12.")
if not (root / "science/reports/final/carte.csv.gz").is_file():
    subprocess.run(
        ["git", "submodule", "update", "--init", "--depth", "1"], cwd=root, check=True
    )
if not python.exists():
    venv.create(root / ".venv", with_pip=True)
if subprocess.run(
    [str(python), "-c", "import sklearn, flask, waitress, codecarbon, pandas"],
    capture_output=True,
).returncode:
    subprocess.run(
        [str(python), "-m", "pip", "install", "-r", "requirements.txt"],
        cwd=root,
        check=True,
    )


def ready():
    try:
        with urlopen(url + "/api/reference", timeout=1) as response:
            return response.status == 200 and b'"trains"' in response.read(500)
    except OSError:
        return False


if ready():
    webbrowser.open(url)
else:
    service = subprocess.Popen([str(python), str(root / "server.py")], cwd=root)
    try:
        while service.poll() is None and not ready():
            time.sleep(0.25)
        if service.poll() is None:
            webbrowser.open(url)
        sys.exit(service.wait())
    except KeyboardInterrupt:
        service.terminate()
        service.wait()
