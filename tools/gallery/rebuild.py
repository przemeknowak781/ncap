"""Rebuild the seven offline galleries from their embedded historical PNGs."""
import base64
import filecmp
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

src = Path(__file__).resolve().parent
root = src.parents[1]
published = root / 'outputs'
scratch = root / '.rec_frames'
scratch.mkdir(exist_ok=True)
run = Path(tempfile.mkdtemp(prefix='gallery-', dir=scratch))
out, work = run / 'outputs', run / 'work'
out.mkdir()
work.mkdir()
print(out, flush=True)
for path in published.glob('Etap*-pomiary.json'):
    shutil.copyfile(path, out / path.name)
for name in ['compare.html', 'before6.json']:
    shutil.copyfile(src / name, work / name)

prefixes = [('before','after'), ('stage1','stage2'), ('prev3','stage3'),
            ('stage3','final4'), (), ('before6','best6'), ('base7','best7')]
special = {
    (3,'wear'): ['stage3-fresh','stage3-worn'],
    (4,'test'): ['match50-wreck'],
    (4,'front'): ['match50-nose'],
    (5,'offset'): ['finalpair-left','finalpair-right'],
    (5,'insert'): ['finalpair-fresh','finalpair-hood'],
    (5,'wheel'): ['full5-brakes','full5-wheel'],
    (5,'fold'): ['final4-fold','full5-fold'],
    (5,'nose'): ['final4-nose','full5-nose'],
    (5,'wreck'): ['final4-wreck','full5-wreck'],
}
for stage, pair in enumerate(prefixes, 1):
    page = 'Porownanie.html' if stage == 1 else f'Etap{stage}.html'
    html = (published / page).read_text()
    marker = 'const frames='
    if marker not in html:
        sys.exit(f'Missing image data in {page}. Run git lfs pull first.')
    frames, _ = json.JSONDecoder().raw_decode(html, html.index(marker)+len(marker))
    for key, images in frames.items():
        names = special.get((stage,key), [f'{pre}-{key}' for pre in pair])
        if len(images) != len(names):
            sys.exit(f'Unexpected image count in {page} for {key}')
        for name, image in zip(names, images):
            if not name.replace('-', '').isalnum():
                sys.exit('Invalid frame name')
            (work / f'{name}.png').write_bytes(base64.b64decode(image.split(',',1)[1],validate=True))
    builder = 'build.py' if stage == 1 else f'build{stage}.py'
    subprocess.run([sys.executable, str(src / builder)], cwd=work, check=True)
    if not filecmp.cmp(out / page, published / page, shallow=False):
        sys.exit(f'{page} differs from the published gallery')
    print(page, 'OK')
