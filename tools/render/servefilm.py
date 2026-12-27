from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,re
from pathlib import Path
out=Path(__file__).resolve().parent
class Film(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def end_headers(self):
  self.send_header("Cache-Control","no-store");super().end_headers()
 def do_GET(self):
  if self.path.startswith('/src/main.js?'):
   s=Path('src/main.js').read_text().rstrip()
   s=s[:s.rindex('requestAnimationFrame(animate);')]+(out/'camera.js').read_text()
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers();self.wfile.write(s.encode())
  else:super().do_GET()
 def do_POST(self):
  n=int(self.headers['content-length'])
  if n>14000000:return self.send_error(400)
  data=self.rfile.read(n)
  if re.fullmatch('/(frames/[0-9]{5}|sheet[0-9]|poster).jpg',self.path):
   (out/self.path[1:]).write_bytes(data)
  elif self.path=='/log':print(data[:1500].decode(),flush=True)
  self.send_response(204);self.end_headers()
ThreadingHTTPServer(('127.0.0.1',8896),Film).serve_forever()
