from pathlib import Path
import base64,json
w=Path('../work')
frames={name:['data:image/png;base64,'+base64.b64encode((w/(stage+'-'+name+'.png')).read_bytes()).decode() for stage in ['before','after']] for name in ['side','hero','doors','tips','wreck','sunset','night','studio']}
out=Path('../outputs')
(out/'Porownanie.html').write_text((w/'compare.html').read_text().replace('FRAMES_HERE',json.dumps(frames)))
