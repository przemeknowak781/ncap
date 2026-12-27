#!/usr/bin/env python3
"""Zero-cache local HTTP server for KINETIC IMPACT + native QuickTime H.264 MP4 benchmark encoder."""
import http.server
import json
import os
import shutil
import subprocess
import sys
from urllib.parse import urlparse, parse_qs

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8877
ROOT = os.path.dirname(os.path.abspath(__file__))
FRAMES_DIR = os.path.join(ROOT, ".rec_frames")
ENCODER_BIN = os.path.join(ROOT, "tools", "frames_to_mp4")

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, format, *args):
        # Suppress noisy per-frame upload logs while keeping important requests visible
        if args and "/api/video-session/frame" in str(args[0]):
            return
        super().log_message(format, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length > 0 else b""

        if parsed.path == "/api/video-session/start":
            shutil.rmtree(FRAMES_DIR, ignore_errors=True)
            os.makedirs(FRAMES_DIR, exist_ok=True)
            self._send_json(200, {"ok": True})
            return

        if parsed.path == "/api/video-session/frame":
            idx = int(qs.get("idx", ["0"])[0])
            os.makedirs(FRAMES_DIR, exist_ok=True)
            fpath = os.path.join(FRAMES_DIR, f"frame_{idx:05d}.jpg")
            with open(fpath, "wb") as f:
                f.write(body)
            self._send_json(200, {"ok": True, "idx": idx})
            return

        if parsed.path == "/api/video-session/finish":
            fps = int(qs.get("fps", ["30"])[0])
            out_path = os.path.join(ROOT, "benchmark_showcase.mp4")
            src_m = os.path.join(ROOT, "tools", "frames_to_mp4.m")
            if not os.path.exists(ENCODER_BIN) and sys.platform == "darwin" and os.path.exists(src_m):
                subprocess.run(
                    [
                        "clang", "-fobjc-arc", "-O2", src_m,
                        "-framework", "AVFoundation", "-framework", "AppKit",
                        "-framework", "CoreMedia", "-framework", "CoreVideo", "-framework", "ImageIO",
                        "-o", ENCODER_BIN,
                    ],
                    capture_output=True,
                    text=True,
                    timeout=60,
                )
            proc = subprocess.run(
                [ENCODER_BIN, FRAMES_DIR, out_path, str(fps)],
                capture_output=True,
                text=True,
                timeout=120,
            )
            if proc.returncode != 0 or not os.path.exists(out_path):
                # Keep .rec_frames intact so host encoder can run outside sandbox cleanly
                frame_count = len([f for f in os.listdir(FRAMES_DIR) if f.endswith(".jpg")]) if os.path.exists(FRAMES_DIR) else 0
                self._send_json(200, {
                    "ok": False,
                    "framesReady": frame_count > 0,
                    "frames": frame_count,
                    "framesDir": FRAMES_DIR,
                    "error": (proc.stderr or proc.stdout).strip(),
                })
                return
            shutil.rmtree(FRAMES_DIR, ignore_errors=True)
            size = os.path.getsize(out_path)
            self._send_json(200, {
                "ok": True,
                "filename": "benchmark_showcase.mp4",
                "url": "/benchmark_showcase.mp4",
                "path": out_path,
                "bytes": size,
                "log": proc.stdout.strip(),
            })
            return

        self.send_error(404, "Not found")

if __name__ == "__main__":
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    with http.server.ThreadingHTTPServer(("", PORT), NoCacheHandler) as httpd:
        print(f"Serving KINETIC IMPACT (no-cache + H.264 encoder) on http://localhost:{PORT}", flush=True)
        httpd.serve_forever()
