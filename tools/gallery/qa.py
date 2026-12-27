from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,base64,re
from pathlib import Path
out=Path(__file__).resolve().parent
phase=os.environ['PHASE']
class QA(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def end_headers(self):
  self.send_header("Cache-Control","no-store");super().end_headers()
 def do_GET(self):
  if "If-Modified-Since" in self.headers:del self.headers["If-Modified-Since"]
  if self.path.startswith('/src/main.js?'):
   s=Path('src/main.js').read_text().rstrip()
   s=s[:s.rindex('requestAnimationFrame(animate);')]+(out/'qa.js').read_text()
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers();self.wfile.write(s.encode())
  else:super().do_GET()
 def do_POST(self):
  n=int(self.headers['content-length'])
  if n>15000000:return self.send_error(400)
  data=self.rfile.read(n)
  if re.fullmatch('/capture/(hero|fresh|worn|brakes|cabin|inside|engine|bay|mid|fold|left|right|nose|door|high|side|doors|wreck|night|sunset|studio|tips|lamp|glass|beam|tail|broken|paint|hood|wheel)',self.path) and data.startswith(b'data:image/png;base64,'):
   (out/(phase+'-'+self.path[9:]+'.png')).write_bytes(base64.b64decode(data.split(b',')[1]))
   print(phase,self.path,flush=True)
  elif self.path=='/log':print(data[:2000],flush=True)
  self.send_response(204);self.end_headers()
ThreadingHTTPServer(('127.0.0.1',8893),QA).serve_forever()
