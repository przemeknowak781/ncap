#!/bin/bash
set -eu
src="$(cd "$(dirname "$0")" && pwd)"
cd "$src/../.."
mkdir -p .rec_frames
d="$(mktemp -d "$PWD/.rec_frames/shots.XXXXXX")"
echo "$d"
cp "$src/capture.sh" "$src/qa.py" "$d/"
for name in qafinal7 qafull7; do
  cp "$src/$name.js" "$d/qa.js"
  bash "$d/capture.sh" "$name"
done
