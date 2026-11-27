"""Chatterbox TTS sidecar for Party Fowl.

Started on demand by server/voice/chatterbox.ts with voices/.venv/bin/python.
Listens on 127.0.0.1 only. Exits by itself after being idle for a while to free GPU memory.

  GET  /health                                   -> 200 "ok" once the model is loaded
  POST /synth {text, ref, exaggeration, cfg}     -> audio/wav
"""

import io
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("CHATTERBOX_PORT", "5123"))
IDLE_SECONDS = int(os.environ.get("CHATTERBOX_IDLE", "600"))

import torch  # noqa: E402
import torchaudio  # noqa: E402
from chatterbox.tts import ChatterboxTTS  # noqa: E402

device = "cuda" if torch.cuda.is_available() else "cpu"
print(f"[chatterbox] loading model on {device}...", flush=True)
model = ChatterboxTTS.from_pretrained(device=device)
# The first generation on a GPU is slow (kernel warm-up); do it now, not during a game.
model.generate("Warming up.", exaggeration=0.5, cfg_weight=0.5)
print("[chatterbox] ready", flush=True)

lock = threading.Lock()  # one generation at a time on the GPU
last_used = time.time()
current_ref = None  # the voice reference whose analysis is loaded in the model


def idle_watchdog():
    while True:
        time.sleep(30)
        if time.time() - last_used > IDLE_SECONDS:
            print("[chatterbox] idle, exiting to free GPU memory", flush=True)
            os._exit(0)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # keep the console quiet
        pass

    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok")
        else:
            self.send_error(404)

    def do_POST(self):
        global last_used, current_ref
        if self.path != "/synth":
            return self.send_error(404)
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
            text = str(body.get("text", ""))[:500]
            ref = body.get("ref") or None
            if ref and not os.path.exists(ref):
                ref = None
            exaggeration = float(body.get("exaggeration", 0.5))
            with lock:
                last_used = time.time()
                # Analyzing a reference clip is slow; only redo it when the voice changes.
                if ref and ref != current_ref:
                    model.prepare_conditionals(ref, exaggeration=exaggeration)
                    current_ref = ref
                wav = model.generate(text, exaggeration=exaggeration, cfg_weight=float(body.get("cfg", 0.5)))
                last_used = time.time()
            buf = io.BytesIO()
            torchaudio.save(buf, wav.cpu(), model.sr, format="wav")
            data = buf.getvalue()
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception as err:  # report, don't crash the sidecar
            print(f"[chatterbox] error: {err}", file=sys.stderr, flush=True)
            self.send_error(500, str(err)[:200])


threading.Thread(target=idle_watchdog, daemon=True).start()
ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
