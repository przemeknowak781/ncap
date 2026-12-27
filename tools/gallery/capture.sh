set -eu
export PHASE="$1"
D="$(cd "$(dirname "$0")" && pwd)"
python3 "$D/qa.py" &
pid=$!
trap 'kill "$pid"' EXIT
sleep 0.25
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --no-first-run --disable-background-networking --user-data-dir="$D/chrome" --window-size=1280,720 --virtual-time-budget=45000 --enable-logging=stderr --dump-dom 'http://127.0.0.1:8893/?showcase=1' > "$D/$PHASE.html" 2> "$D/$PHASE.log"
