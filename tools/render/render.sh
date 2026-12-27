#!/bin/bash
# Render in an isolated directory. Never overwrite the published MP4s.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
cd "$src/../.."
mode="${1:-scout}"
case "$mode" in scout|render) ;; *) echo "Usage: $0 [scout|render]" >&2; exit 2 ;; esac
mkdir -p .rec_frames
run="$(mktemp -d "$PWD/.rec_frames/run.XXXXXX")"
echo "Render directory: $run"
mkdir -p "$run/outputs" "$run/work"
cp -R "$src/film" "$src/extended" "$run/work/"
for cut in film extended; do
  dir="$run/work/$cut"
  cp "$src/servefilm.py" "$src/shoot.sh" "$dir/"
  mkdir "$dir/frames"
  if [[ "$cut" = extended ]]; then
    (cd "$dir" && python3 build.py && python3 edit.py)
  fi
  bash "$dir/shoot.sh" "$mode"
  count=858
  if [[ "$cut" = extended ]]; then count=1650; fi
  grep -qx "DONE $count" "$dir/$mode.txt"
done
if [[ "$mode" = scout ]]; then exit 0; fi

cd "$run/work"
python3 - <<'PY'
from pathlib import Path
import wave
for i in range(1650):
    frame=Path(f"frames/{i:05d}.jpg")
    source=Path('film' if i < 834 else 'extended')/frame
    if not source.is_file(): raise FileNotFoundError(source)
    if i < 834: (Path('extended')/frame).symlink_to(Path('../../film')/frame)
for i in range(834,858):
    if not Path(f"film/frames/{i:05d}.jpg").is_file(): raise FileNotFoundError(i)
PY
frameworks=(-framework AVFoundation -framework AppKit -framework CoreMedia -framework CoreVideo -framework ImageIO -framework CoreImage -framework AudioToolbox)
clang -fobjc-arc -O2 "$src/encode.m" "${frameworks[@]}" -o encode
for cut in film extended; do
  (
    cd "$cut"
    clang++ -O3 -std=c++17 foley.cpp -o foley
    ./foley
    afconvert -f m4af -d aac -b 256000 foley.wav foley.m4a
    ../encode frames render1080.mp4 30
    clang -fobjc-arc -O2 finish.m "${frameworks[@]}" -o finish
    ./finish
  )
done
cd extended
python3 - <<'PY'
from pathlib import Path
import wave
Path("clips").mkdir()
for i in range(834,1650):
    name=f"{i:05d}.jpg"
    (Path("clips")/name).symlink_to(Path("../frames")/name)
with wave.open("foley.wav","rb") as src, wave.open("extra.wav","wb") as out:
    out.setparams(src.getparams())
    src.setpos(834*1600)
    out.writeframes(src.readframes(816*1600))
PY
afconvert -f m4af -d aac -b 256000 extra.wav extra.m4a
../encode clips extra.mp4 30
clang -fobjc-arc -O2 extra.m "${frameworks[@]}" -o extra
./extra
echo "MP4: $run/outputs"
