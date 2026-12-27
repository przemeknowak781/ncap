set -eu
d="$(cd "$(dirname "$0")" && pwd)"
python3 "$d/servefilm.py" > "$d/$1.txt" &
pid=$!
trap 'kill "$pid"' EXIT
sleep 0.4
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --no-first-run --disable-background-networking --user-data-dir="$d/profile" --window-size=1280,800 --virtual-time-budget=900000 --enable-logging=stderr --dump-dom "http://127.0.0.1:8896/?showcase=1&mode=$1" > "$d/$1.dom" 2> "$d/$1.log"
tail -10 "$d/$1.txt"
