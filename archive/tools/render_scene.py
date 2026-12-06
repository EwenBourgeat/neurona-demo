"""Précalcul du film à partir de la maquette Three.js. Voir le README."""
import argparse
import base64
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
from threading import Thread
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def render(three, chrome, posters_only):
    site = Path(__file__).resolve().parents[1]
    media = site / "media"
    media.mkdir(exist_ok=True)
    source = (site.parent / "maquette/index.html").read_text()
    # La caméra et les pièces restent celles de la maquette. Le temps est ici
    # celui du film, indépendant de la vitesse de calcul de la machine.
    source = source.replace("https://cdn.jsdelivr.net/npm/three@0.165.0/", "/three/")
    source = source.replace("function boucle() {", "function boucle(t, phase, distance) {")
    first = source.index("  const dt = Math.min(horloge")
    last = source.index("  // le monde défile", first)
    source = source[:first] + """
  const k = phase, e = easeIO(k), e5 = easeIO5(k), v = 2.4;
  de = 0; vers = 1; s = distance;
  U.time.value = t; U.scroll.value = s;
""" + source[last:]
    first = source.index("  // étiquette du capteur, accrochée")
    last = source.index("} catch (err)", first)
    source = source[:first] + """
  tmp.copy(CAPTEUR_HEROS).project(camera);
  return {image: renderer.domElement.toDataURL('image/jpeg', 0.91),
          sensor: [(tmp.x + 1) / 2, (1 - tmp.y) / 2]};
}
window.frameAt = boucle;
""" + source[last:]
    with TemporaryDirectory() as working:
        folder = Path(working)
        (folder / "index.html").write_text(source)
        (folder / "assets").symlink_to(site.parent / "maquette/assets")
        (folder / "three").symlink_to(three.resolve())
        handler = functools.partial(QuietHandler, directory=folder)
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=chrome, args=["--enable-unsafe-swiftshader"])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: print(e, flush=True))
            page.goto(f"http://127.0.0.1:{server.server_port}/?q=moyen")
            page.wait_for_function("window.frameAt || document.querySelector('#erreur').textContent",timeout=120000)
            if error := page.locator("#erreur").text_content():
                raise RuntimeError(error)
            for name, phase in [("train", 0), ("capteur", 1)]:
                frame = page.evaluate("p => frameAt(0, p, 0)", phase)
                path = media / (name + ".webp")
                subprocess.run(["ffmpeg","-v","error","-y","-i","pipe:0","-c:v","libwebp","-quality","88",str(path)],
                               input=base64.b64decode(frame["image"].split(",")[1]), check=True)
                if phase:
                    (media / "repere.json").write_text(json.dumps(frame["sensor"]))
            if not posters_only:
                fps = 30
                for name, length in [("roulement", 5), ("approche", 3), ("moteur", 5)]:
                    cmd = ["ffmpeg","-y","-v","error","-f","image2pipe","-framerate",str(fps),"-i","pipe:0",
                           "-c:v","libx264","-preset","medium","-crf","25","-pix_fmt","yuv420p","-movflags","+faststart",
                           str(media / (name + ".mp4"))]
                    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
                        for i in range(fps * length):
                            time = i / fps
                            phase = i / (fps * length - 1) if name == "approche" else int(name == "moteur")
                            image = page.evaluate("args => frameAt(...args).image", [time, phase, 2.4 * time])
                            encoder.stdin.write(base64.b64decode(image.split(",")[1]))
                        encoder.stdin.close()
                        if encoder.wait():
                            raise RuntimeError(f"Encodage de {name} interrompu")
                    print(name, flush=True)
            browser.close()
        server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("three", type=Path, help="Paquet npm three@0.165.0 décompressé")
    parser.add_argument("--chrome", default="google-chrome")
    parser.add_argument("--posters-only", action="store_true")
    args = parser.parse_args()
    render(args.three, args.chrome, args.posters_only)
