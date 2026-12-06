"""Précalcule le même plan Three.js pour les appareils sans accélération graphique."""
import argparse
import base64
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
from threading import Thread
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def render(chrome, preview, frames, gpu, cache):
    site = Path(__file__).resolve().parents[1]
    output = site / "film"
    output.mkdir(exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Quiet,directory=str(site)))
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            flags = ["--use-gl=angle","--use-angle=gl","--ignore-gpu-blocklist","--window-position=-2000,0"] if gpu else ["--enable-unsafe-swiftshader"]
            browser = pw.chromium.launch(executable_path=chrome,headless=not gpu,args=flags)
            page = browser.new_page(viewport={"width":1280,"height":720})
            page.on("pageerror", lambda e: print(e,flush=True))
            page.goto(f"http://127.0.0.1:{server.server_port}/monde.js")
            page.set_content('<base href="/"><style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>')
            page.evaluate("""async () => {
                const {ouvrirMonde} = await import('/monde.js');
                const canvas = document.querySelector('canvas');
                const world = await ouvrirMonde(canvas);
                window.frame = p => {world.render(p);return canvas.toDataURL('image/jpeg',.91).split(',')[1];};
            }""")
            def frame(p):
                return base64.b64decode(page.evaluate("p=>frame(p)",p))
            if preview:
                preview.mkdir(exist_ok=True,parents=True)
                for i,p in enumerate([0,.17,.30,.425,.515,.66,.755,.86,1]):
                    (preview/f"{i}.jpg").write_bytes(frame(p))
            (output/"depart.jpg").write_bytes(frame(0))
            print("Aperçus prêts",flush=True)
            cache.mkdir(exist_ok=True,parents=True)
            for i in range(frames):
                f = cache / f"{i:05}.jpg"
                if not f.exists():
                    tmp = f.with_suffix(".part")
                    tmp.write_bytes(frame(i/(frames-1)))
                    tmp.replace(f)
                if i % 120 == 0: print(f"{i}/{frames}",flush=True)
            cmd = ["ffmpeg","-v","error","-y","-framerate","24","-i",str(cache/"%05d.jpg"),"-frames:v",str(frames),"-c:v","libx264",
                   "-vf","scale=960:-2","-crf","26","-preset","veryfast","-threads","4","-maxrate","900k","-bufsize","1400k","-pix_fmt","yuv420p","-g","12","-sc_threshold","0",
                   "-movflags","+faststart",str(output/"travelling.mp4")]
            subprocess.run(cmd,check=True)
            browser.close()
    finally:
        server.shutdown()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chrome",default="/usr/bin/google-chrome")
    parser.add_argument("--preview",type=Path)
    parser.add_argument("--frames",type=int,default=1368)
    parser.add_argument("--gpu",action="store_true",help="Utiliser le GPU du navigateur local")
    parser.add_argument("--cache",type=Path,help="Dossier de reprise propre à ce plan et à ce nombre d’images")
    args=parser.parse_args()
    with TemporaryDirectory() as working:
        render(args.chrome,args.preview,args.frames,args.gpu,args.cache or Path(working))
