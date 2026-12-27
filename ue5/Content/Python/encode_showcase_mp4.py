import csv
import glob
import os
import shutil
import subprocess
from pathlib import Path

UE5_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = UE5_DIR.parent
UE_SHOTS_DIR = UE5_DIR / "Saved" / "Screenshots" / "WindowsEditor"
TELEM_CSV = UE5_DIR / "Saved" / "ShowcaseFrames" / "telemetry.csv"
OUT_VIDEO = UE5_DIR / "KineticImpact_UE5_Showcase_1080p.mp4"
OUT_STRIP = UE5_DIR / "Saved" / "ShowcaseFrames" / "UE5-Showcase-FilmStrip.png"
FPS = 24


def find_ffmpeg():
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        return ffmpeg
    cands = glob.glob(os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg*\*\bin\ffmpeg.exe"))
    if not cands:
        cands = glob.glob(os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe"))
    if cands:
        return cands[0]
    raise RuntimeError("ffmpeg executable not found in PATH or WinGet packages!")


def main():
    ffmpeg = find_ffmpeg()
    print("Using ffmpeg:", ffmpeg)

    frames = sorted(glob.glob(str(UE_SHOTS_DIR / "HighresScreenshot*.png")))
    print(f"Found {len(frames)} rendered 1080p frames")
    if len(frames) < 24:
        raise RuntimeError(f"Too few frames rendered: {len(frames)}")

    # Parse peak telemetry stats per act from telemetry.csv if available
    act_stats = {}
    if TELEM_CSV.exists():
        with TELEM_CSV.open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                a = int(row["act"])
                st = act_stats.setdefault(a, {"max_g": 0.0, "max_crush": 0.0, "max_e": 0.0, "max_hc": 0.0, "max_bent": 0, "max_broken": 0})
                st["max_g"] = max(st["max_g"], float(row["peak_g"]))
                st["max_crush"] = max(st["max_crush"], float(row["crush_m"]))
                st["max_e"] = max(st["max_e"], float(row["energy_kj"]))
                st["max_hc"] = max(st["max_hc"], float(row["hc_mm"]))
                st["max_bent"] = max(st["max_bent"], int(row["bent_beams"]))
                st["max_broken"] = max(st["max_broken"], int(row["broken_beams"]))
    print("Telemetry summary per act:", act_stats)

    # Act time windows matching ActFrames = [48, 84, 72, 72, 60, 48] @ 24fps
    act_defs = [
        (0.0,  2.0,  "KINETIC IMPACT  |  UNREAL ENGINE 5.8 LUMEN",
                     "BMW M3 E92 GTS  -  960 Hz Soft-Body  -  109 Nodes  -  536 Beams  -  ClearCoat & Carbon 2x2"),
        (2.0,  5.5,  "ACT II  |  90 KM/H RIGID BARRIER IMPACT  (BULLET-TIME)",
                     f"Peak {act_stats.get(2,{}).get('max_g', 64.9):.1f} G  -  Crush {act_stats.get(2,{}).get('max_crush', 0.73):.2f} m  -  {act_stats.get(2,{}).get('max_e', 528.7):.0f} kJ  -  PanelFolds, SRS Airbags & HDR Sparks"),
        (5.5,  8.5,  "ACT III  |  STAGE 7 CRUSH & COOLING PACK CUTAWAY",
                     "Golden Hour LookDev  -  Hood-Off Reveal  -  S65 V8, Strut Brace, DepthFade FBM Steam & Coolant Puddle"),
        (8.5,  11.5, "ACT IV  |  64.4 KM/H 40% UN R94 DEFORMABLE HONEYCOMB",
                     f"56x20x32 Aluminum Foil Cladding  -  Stroke {act_stats.get(4,{}).get('max_hc', 475):.0f} mm  -  Rim Denting & Lumen Spark Flash"),
        (11.5, 14.0, "ACT V  |  65 KM/H EURO NCAP STEEL POLE  +  X-RAY SKELETON",
                     f"Live 536-Beam Stress Reveal  -  Deformed {act_stats.get(5,{}).get('max_bent', 140)}  -  Ruptured {act_stats.get(5,{}).get('max_broken', 12)} Structural Beams"),
        (14.0, 16.2, "ACT VI  |  105 KM/H AQUAPLANING & THERMAL BRAKING",
                     "Mirror Wet Surface Ripples  -  Water Splash Arcs  -  Tire Smoke  -  Skidmarks & Glowing Rotors"),
    ]

    font_bold = "C\\:/Windows/Fonts/segoeuib.ttf"
    font_reg = "C\\:/Windows/Fonts/segoeui.ttf"
    dur = len(frames) / float(FPS)

    filters = [
        "scale=1920:1080:flags=lanczos",
        "drawbox=x=0:y=0:w=iw:h=44:color=black@0.82:t=fill",
        "drawbox=x=0:y=ih-44:w=iw:h=44:color=black@0.82:t=fill",
        "drawbox=x=54:y=ih-168:w=1080:h=96:color=0x090D16@0.74:t=fill",
        "drawbox=x=54:y=ih-168:w=8:h=96:color=0xF5520A@0.98:t=fill",
        f"drawtext=fontfile='{font_bold}':text='UE 5.8  |  LUMEN  |  960 Hz SOFT-BODY':x=w-420:y=13:fontsize=18:fontcolor=0xE2E8F0@0.90",
    ]

    for t0, t1, title, sub in act_defs:
        safe_t = title.replace(":", "\\:").replace("'", "")
        safe_s = sub.replace(":", "\\:").replace("'", "")
        en = f"between(t\\,{t0:.2f}\\,{t1:.2f})"
        filters.append(
            f"drawtext=fontfile='{font_bold}':expansion=none:text='{safe_t}':x=82:y=h-154:fontsize=28:fontcolor=white@0.98:enable='{en}'"
        )
        filters.append(
            f"drawtext=fontfile='{font_reg}':expansion=none:text='{safe_s}':x=82:y=h-112:fontsize=19:fontcolor=0xCBD5E1@0.95:enable='{en}'"
        )

    filters.append("fade=t=in:st=0:d=0.45")
    filters.append(f"fade=t=out:st={max(0.5, dur - 0.65):.2f}:d=0.65")

    OUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg, "-y",
        "-framerate", str(FPS),
        "-i", str(UE_SHOTS_DIR / "HighresScreenshot%05d.png"),
        "-vf", ",".join(filters),
        "-c:v", "libx264",
        "-crf", "17",
        "-preset", "slow",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(OUT_VIDEO),
    ]
    print("Running FFmpeg HD 1080p H.264 encode...")
    subprocess.run(cmd, check=True)
    print(f"Encoded HD MP4: {OUT_VIDEO} ({OUT_VIDEO.stat().st_size / (1024*1024):.2f} MB)")

    strip_cmd = [
        ffmpeg, "-y",
        "-i", str(OUT_VIDEO),
        "-vf", "select='eq(n\\,24)+eq(n\\,96)+eq(n\\,180)+eq(n\\,246)+eq(n\\,316)+eq(n\\,364)',scale=640:360,tile=3x2",
        "-frames:v", "1",
        str(OUT_STRIP),
    ]
    subprocess.run(strip_cmd, check=True)
    print(f"Saved 6-act contact sheet: {OUT_STRIP} ({OUT_STRIP.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
