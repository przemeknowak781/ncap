import glob
import json
import os
import time
import urllib.request
from pathlib import Path

UE5_DIR = Path(__file__).resolve().parents[2]
URL = os.environ.get("UE5_MCP_URL", "http://127.0.0.1:8000/mcp")
CMD_FILE = UE5_DIR / "Saved" / "Logs" / "kinetic_cmd.txt"
FRAMES_DIR = UE5_DIR / "Saved" / "ShowcaseFrames"
UE_SHOTS_DIR = UE5_DIR / "Saved" / "Screenshots" / "WindowsEditor"
TOTAL_FRAMES = 384

session_id = None
req_id = 0


def rpc(method, params=None):
    global session_id, req_id
    req_id += 1
    payload = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
    }
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    req = urllib.request.Request(URL, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=180) as resp:
        sid = resp.headers.get("Mcp-Session-Id")
        if sid:
            session_id = sid
        body = resp.read().decode("utf-8", errors="replace")
        if body.lstrip().startswith("{"):
            return json.loads(body)
        for line in body.splitlines():
            if line.startswith("data:"):
                return json.loads(line[5:].strip())
        return {"raw": body}


def call_tool(toolset, tool_name, arguments=None):
    return rpc("tools/call", {
        "name": "call_tool",
        "arguments": {
            "toolset_name": toolset,
            "tool_name": tool_name,
            "arguments": arguments or {},
        },
    })


def main():
    rpc("initialize", {
        "protocolVersion": "2025-11-25",
        "capabilities": {},
        "clientInfo": {"name": "kinetic-hd-recorder", "version": "1.0"},
    })

    print("1) LiveCoding compile of 384-frame 6-Act Cinematic Showcase Director...", flush=True)
    lc = call_tool("LiveCodingToolset.LiveCodingToolset", "CompileLiveCoding", {})
    lc_txt = lc["result"]["content"][0]["text"]
    print("   LiveCoding:", lc_txt[:400], flush=True)
    if "Result: Success" not in lc_txt:
        raise RuntimeError(f"LiveCoding failed:\n{lc_txt}")

    # Clean stale screenshots so numbering starts cleanly at HighresScreenshot00000.png
    UE_SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    for old in glob.glob(str(UE_SHOTS_DIR / "HighresScreenshot*.png")):
        try:
            os.remove(old)
        except OSError:
            pass

    done_file = FRAMES_DIR / "done.txt"
    if done_file.exists():
        done_file.unlink()

    print("2) Starting PIE (5.5s Lumen & shader warmup)...", flush=True)
    call_tool("EditorToolset.EditorAppToolset", "StartPIE", {
        "Options": {"bSimulate": False, "WarmupSeconds": 5.5}
    })
    time.sleep(1.5)

    print(f"3) Triggering cinema_record ({TOTAL_FRAMES} Full HD 1920x1080 frames @ 24fps)...", flush=True)
    CMD_FILE.parent.mkdir(parents=True, exist_ok=True)
    CMD_FILE.write_text("cinema_record", encoding="utf-8")

    t0 = time.time()
    last_count = -1
    stall_checks = 0
    while True:
        time.sleep(5.0)
        pngs = glob.glob(str(UE_SHOTS_DIR / "HighresScreenshot*.png"))
        count = len(pngs)
        elapsed = time.time() - t0
        if count != last_count:
            rate = count / max(0.1, elapsed)
            eta = (TOTAL_FRAMES - count) / max(0.05, rate)
            print(f"   [{elapsed:5.1f}s] Rendered {count}/{TOTAL_FRAMES} Full HD 1080p frames ({rate:.2f} fps, ETA {eta:.0f}s)...", flush=True)
            last_count = count
            stall_checks = 0
        else:
            stall_checks += 1
        if done_file.exists() and count >= TOTAL_FRAMES:
            print(f"   DONE! Total rendered: {count} Full HD 1080p frames in {elapsed:.1f}s", flush=True)
            break
        if stall_checks > 18:
            print(f"   WARNING: Stalled at {count} frames after {elapsed:.1f}s, stopping capture.", flush=True)
            break

    time.sleep(1.5)
    call_tool("EditorToolset.EditorAppToolset", "StopPIE", {})
    print("4) Stopped PIE cleanly.", flush=True)


if __name__ == "__main__":
    main()
