"""
UE 5.8 Cinematic AAA FX Asset Generator & Material Upgrader
Generates high-resolution procedural VFX textures (pure Python stdlib PNG encoder)
and upgrades UE5 VFX materials with DepthFade Soft Particles, HDR Bloom, and mirror liquid sheen:
  - T_VFX_Cloud_FBM_512.png        (512x512 5-octave cauliflower billow FBM + sunlit 3D normal lighting + micro-turbulence)
  - T_VFX_Spark_Ribbon_HD.png      (256x64  razor-sharp incandescent core + wide bloom plasma tail)
  - T_VFX_Coolant_Puddle_HD.png    (512x512 iridescent dark glycol/oil sheen + rainbow thin-film meniscus ring)
  - /Game/Materials/M_VFX_VolumetricSmoke  (T_VFX_Cloud_FBM_512 + VertexColor + DepthFade Soft Particles)
  - /Game/Materials/M_VFX_HDRSpark         (T_VFX_Spark_Ribbon_HD + Additive Unlit Emissive x24.0 Bloom)
  - /Game/Materials/M_VFX_CoolantPuddle    (T_VFX_Coolant_Puddle_HD + Roughness 0.015, Specular 1.0, Metallic 0.22)
"""

import json
import math
import os
import struct
import zlib
import unreal

TEX_SRC_DIR = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\GeneratedVFXTextures"
REPORT_PATH = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\Logs\ue5_aaa_fx_report.json"

os.makedirs(TEX_SRC_DIR, exist_ok=True)
os.makedirs(os.path.dirname(REPORT_PATH), exist_ok=True)

report = {
    "status": "running",
    "textures": [],
    "materials": {},
    "errors": [],
}


# ---------------------------------------------------------------------------
# Fast deterministic value-noise permutation table (zero external deps!)
# ---------------------------------------------------------------------------
_PERM = [0] * 512
_VALS = [0.0] * 256
_seed = 1337421
for _i in range(256):
    _seed = (_seed * 1664525 + 1013904223) & 0xFFFFFFFF
    _VALS[_i] = (_seed >> 8) / 16777215.0
    _PERM[_i] = _i
for _i in range(255, 0, -1):
    _seed = (_seed * 1664525 + 1013904223) & 0xFFFFFFFF
    _j = _seed % (_i + 1)
    _PERM[_i], _PERM[_j] = _PERM[_j], _PERM[_i]
for _i in range(256):
    _PERM[_i + 256] = _PERM[_i]


def write_rgba_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # Filter type None
        raw.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def clamp01(v):
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def _vnoise(x, y):
    ix = int(math.floor(x))
    iy = int(math.floor(y))
    fx = x - ix
    fy = y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    ix0 = ix & 255
    iy0 = iy & 255
    ix1 = (ix0 + 1) & 255
    iy1 = (iy0 + 1) & 255
    p0 = _PERM[ix0]
    p1 = _PERM[ix1]
    a = _VALS[_PERM[p0 + iy0]]
    b = _VALS[_PERM[p1 + iy0]]
    c = _VALS[_PERM[p0 + iy1]]
    d = _VALS[_PERM[p1 + iy1]]
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def _fbm_billow(x, y, octaves=5):
    val = 0.0
    amp = 0.50
    freq = 1.0
    norm = 0.0
    for o in range(octaves):
        n = _vnoise(x * freq + o * 11.7, y * freq - o * 7.3)
        # Cauliflower puffy ridge billow blend
        billow = 1.0 - abs(n * 2.0 - 1.0)
        val += amp * (0.42 * n + 0.58 * (billow ** 0.85))
        norm += amp
        freq *= 2.06
        amp *= 0.50
    return val / norm


# ---------------------------------------------------------------------------
# 1. T_VFX_Cloud_FBM_512.png (512x512 5-octave cauliflower billow FBM + 3D lighting)
# ---------------------------------------------------------------------------
def generate_cloud_fbm_512_png(path, size=512):
    dens = [0.0] * (size * size)
    inv_m1 = 2.0 / (size - 1)
    for y in range(size):
        ny = y * inv_m1 - 1.0
        row_off = y * size
        for x in range(size):
            nx = x * inv_m1 - 1.0
            r = math.hypot(nx, ny)
            if r >= 0.985:
                continue

            # Domain warp for swirling cauliflower curl
            wx = _fbm_billow(nx * 2.0 + 3.1, ny * 2.0 + 1.7, 3) - 0.5
            wy = _fbm_billow(nx * 2.0 + 8.3, ny * 2.0 + 5.2, 3) - 0.5

            # 5-octave cauliflower billow FBM
            macro = _fbm_billow(nx * 2.6 + wx * 0.72 + 4.1, ny * 2.6 + wy * 0.72 + 2.3, 5)
            # Crisp high-frequency micro-turbulence detail
            micro = _vnoise(nx * 19.5 + wx * 2.4 + 13.1, ny * 19.5 + wy * 2.4 - 9.4)
            micro2 = _vnoise(nx * 38.0 - wy * 3.1 + 2.7, ny * 38.0 + wx * 3.1 + 17.5)
            micro_turb = 0.65 * micro + 0.35 * micro2

            # Ultra-soft organic radial envelope + zeroed outer margin (zero square edges!)
            warped_r = r + (macro - 0.52) * 0.42
            env = max(0.0, 1.0 - (min(1.25, max(0.0, warped_r)) ** 1.92))
            edge_fade = clamp01((0.97 - r) / 0.28)
            edge_fade = edge_fade * edge_fade * (3.0 - 2.0 * edge_fade)

            d = (env ** 1.12) * (0.40 + 0.64 * macro + 0.14 * (micro_turb - 0.5)) * edge_fade
            dens[row_off + x] = clamp01(d)

    buf = bytearray(size * size * 4)
    # Sunlit 3D spherical puff + FBM billow normal lighting + silver-lining rim scatter
    sx, sy, sz = 0.44, 0.76, 0.48
    for y in range(size):
        ym = y - 1 if y > 0 else 0
        yp = y + 1 if y < size - 1 else size - 1
        ny = y * inv_m1 - 1.0
        row_off = y * size
        row_m = ym * size
        row_p = yp * size
        for x in range(size):
            d = dens[row_off + x]
            if d <= 0.001:
                continue
            xm = x - 1 if x > 0 else 0
            xp = x + 1 if x < size - 1 else size - 1
            nx = x * inv_m1 - 1.0

            ddx = (dens[row_off + xp] - dens[row_off + xm]) * 4.2
            ddy = (dens[row_p + x] - dens[row_m + x]) * 4.2
            vx = -nx * 0.60 - ddx
            vy = -ny * 0.60 + ddy
            vz = 0.80
            inv_len = 1.0 / max(1e-6, math.sqrt(vx * vx + vy * vy + vz * vz))
            ndotl = (vx * sx + vy * sy + vz * sz) * inv_len
            half_lambert = ndotl * 0.5 + 0.5

            # Warm sunlit top highlight + soft ambient blue-gray underside + wispy silver lining
            silver_rim = ((1.0 - d) ** 2.15) * 0.22
            shade = clamp01(0.52 + 0.48 * (half_lambert ** 1.25) + silver_rim)
            warm = clamp01(half_lambert * 0.04)

            idx = (row_off + x) * 4
            buf[idx] = min(255, int(clamp01(shade + warm) * 255))
            buf[idx + 1] = min(255, int(clamp01(shade + warm * 0.45) * 255))
            buf[idx + 2] = min(255, int(clamp01(shade - warm * 0.35 + (1.0 - half_lambert) * 0.03) * 255))
            buf[idx + 3] = min(255, int(clamp01(d * 0.95) * 255))

    write_rgba_png(path, size, size, buf)


# ---------------------------------------------------------------------------
# 2. T_VFX_Spark_Ribbon_HD.png (256x64 razor-sharp incandescent core + wide bloom plasma tail)
# ---------------------------------------------------------------------------
def generate_spark_ribbon_hd_png(path, w=256, h=64):
    buf = bytearray(w * h * 4)
    for y in range(h):
        ny = (y / (h - 1)) * 2.0 - 1.0
        abs_y = abs(ny)
        row_off = y * w
        for x in range(w):
            u = x / (w - 1)
            # Smooth leading spark head around u = 0.88, long tapered plasma wake toward u = 0
            if u < 0.88:
                head_env = (u / 0.88) ** 0.52
            else:
                head_env = math.cos(((u - 0.88) / 0.12) * math.pi * 0.5)
                head_env = max(0.0, head_env)

            # Soft zero fade at tail tip (u -> 0) and vertical borders (abs_y -> 1)
            tail_fade = clamp01(u / 0.10)
            v_fade = clamp01((1.0 - abs_y) / 0.14)

            # Razor-sharp incandescent white-gold filament core
            core_w = max(0.025, 0.24 * head_env)
            core_radial = max(0.0, 1.0 - abs_y / core_w)
            core = (core_radial ** 3.8) * (head_env ** 0.65) * tail_fade

            # Hot teardrop head hotspot
            hd = math.hypot((u - 0.86) * 5.2, ny * 2.4)
            head_hot = max(0.0, 1.0 - hd) ** 2.6

            # Wide glowing bloom plasma tail with subtle longitudinal spark striations
            striation = 0.90 + 0.10 * math.sin(u * 42.0 + ny * 9.0)
            halo_w = max(0.05, 0.96 * (0.28 + 0.72 * head_env))
            halo_radial = max(0.0, 1.0 - abs_y / halo_w)
            halo = (halo_radial ** 1.65) * 0.62 * head_env * tail_fade * striation

            inten = clamp01((core * 1.15 + head_hot * 0.95 + halo) * v_fade)
            if inten <= 0.001:
                continue

            r_col = clamp01(inten * 1.25)
            g_col = clamp01((core * 1.05 + head_hot * 0.98 + halo * 0.44) * v_fade)
            b_col = clamp01(((core ** 1.45) * 0.92 + (head_hot ** 1.2) * 0.95 + halo * 0.08) * v_fade)

            idx = (row_off + x) * 4
            buf[idx] = int(r_col * 255)
            buf[idx + 1] = int(g_col * 255)
            buf[idx + 2] = int(b_col * 255)
            buf[idx + 3] = int(inten * 255)

    write_rgba_png(path, w, h, buf)


# ---------------------------------------------------------------------------
# 3. T_VFX_Coolant_Puddle_HD.png (512x512 iridescent dark glycol/oil + rainbow meniscus ring)
# ---------------------------------------------------------------------------
def generate_coolant_puddle_hd_png(path, size=512):
    buf = bytearray(size * size * 4)
    half = (size - 1) * 0.5
    inv_rx = 1.0 / (size * 0.43)
    inv_ry = 1.0 / (size * 0.37)

    for y in range(size):
        dy = (y - half) * inv_ry
        row_off = y * size
        for x in range(size):
            dx = (x - half) * inv_rx
            r = math.hypot(dx, dy)
            if r > 1.18:
                continue

            ang = math.atan2(dy, dx)
            # Multi-lobed organic spill perimeter + fine FBM edge ripples
            lobe = (
                0.86
                + 0.095 * math.sin(3.0 * ang + 0.4)
                + 0.068 * math.cos(5.0 * ang - 1.1)
                + 0.042 * math.sin(8.0 * ang + 2.2)
                + 0.022 * math.cos(13.0 * ang + 0.7)
            )
            edge_n = (_vnoise(dx * 3.8 + 4.2, dy * 3.8 + 9.1) - 0.5) * 0.11
            rim = lobe + edge_n
            depth = rim - r
            if depth <= 0.0:
                continue

            core = clamp01(depth * 1.65)
            # Crisp surface-tension meniscus ramp (0 at outer edge -> 1 just inside)
            meniscus_alpha = clamp01(depth * 36.0)
            meniscus_alpha = meniscus_alpha * meniscus_alpha * (3.0 - 2.0 * meniscus_alpha)

            # Deep dark automotive glycol/motor oil base color (rich dark teal-charcoal core, subtle emerald coolant rim)
            base_r = 0.045 - 0.025 * core
            base_g = 0.195 - 0.135 * core
            base_b = 0.165 - 0.110 * core

            # Thin-film rainbow oil-film interference ring concentrated along the meniscus & swirling slick filaments
            swirl = _fbm_billow(dx * 3.4 + 6.5, dy * 3.4 + 2.8, 3)
            # Peak interference band right inside the meniscus (depth ~ 0.04..0.24) + subtle interior oil swirls
            meniscus_band = math.exp(-(((depth - 0.11) / 0.095) ** 2))
            swirl_band = clamp01((swirl - 0.48) * 2.4) * (0.35 + 0.45 * (1.0 - core))
            irid_strength = clamp01(meniscus_band * 0.42 + swirl_band * 0.22)

            # Physically-inspired spectral thin-film phase shift (cyan -> magenta -> gold -> emerald)
            phase = depth * 19.5 + swirl * 7.8 + ang * 0.65
            irid_r = 0.5 + 0.5 * math.cos(phase)
            irid_g = 0.5 + 0.5 * math.cos(phase + 2.0943951)
            irid_b = 0.5 + 0.5 * math.cos(phase + 4.1887902)

            # Subtle specular meniscus bead highlight right at the liquid boundary
            bead = math.exp(-(((depth - 0.028) / 0.018) ** 2)) * 0.12

            out_r = clamp01(base_r + irid_strength * (irid_r * 0.46) + bead * 0.7)
            out_g = clamp01(base_g + irid_strength * (irid_g * 0.46) + bead * 0.9)
            out_b = clamp01(base_b + irid_strength * (irid_b * 0.50) + bead * 0.95)
            out_a = clamp01(meniscus_alpha * (0.56 + 0.36 * core))

            idx = (row_off + x) * 4
            buf[idx] = int(out_r * 255)
            buf[idx + 1] = int(out_g * 255)
            buf[idx + 2] = int(out_b * 255)
            buf[idx + 3] = int(out_a * 255)

    write_rgba_png(path, size, size, buf)


# ---------------------------------------------------------------------------
# Import Textures into /Game/Textures/VFX/
# ---------------------------------------------------------------------------
tex_specs = {
    "T_VFX_Cloud_FBM_512": (
        os.path.join(TEX_SRC_DIR, "T_VFX_Cloud_FBM_512.png"),
        generate_cloud_fbm_512_png,
    ),
    "T_VFX_Spark_Ribbon_HD": (
        os.path.join(TEX_SRC_DIR, "T_VFX_Spark_Ribbon_HD.png"),
        generate_spark_ribbon_hd_png,
    ),
    "T_VFX_Coolant_Puddle_HD": (
        os.path.join(TEX_SRC_DIR, "T_VFX_Coolant_Puddle_HD.png"),
        generate_coolant_puddle_hd_png,
    ),
}

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
editor_asset_lib = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary

import_tasks = []
for name, (fpath, gen_fn) in tex_specs.items():
    try:
        gen_fn(fpath)
        task = unreal.AssetImportTask()
        task.filename = fpath
        task.destination_path = "/Game/Textures/VFX"
        task.destination_name = name
        task.replace_existing = True
        task.automated = True
        task.save = True
        import_tasks.append(task)
    except Exception as exc:
        report["errors"].append(f"Failed to generate {name}: {exc}")

if import_tasks:
    asset_tools.import_asset_tasks(import_tasks)

loaded_tex = {}
for name in tex_specs:
    asset_path = f"/Game/Textures/VFX/{name}"
    tex = editor_asset_lib.load_asset(asset_path)
    if tex:
        loaded_tex[name] = tex
        report["textures"].append(asset_path)
    else:
        report["errors"].append(f"Failed to import {asset_path}")


def get_or_create_mat(mat_name):
    full_path = f"/Game/Materials/{mat_name}"
    if editor_asset_lib.does_asset_exist(full_path):
        mat = editor_asset_lib.load_asset(full_path)
        mel.delete_all_material_expressions(mat)
    else:
        mat = asset_tools.create_asset(
            mat_name,
            "/Game/Materials",
            unreal.Material,
            unreal.MaterialFactoryNew(),
        )
    return mat, full_path


# ---------------------------------------------------------------------------
# Upgrade Materials: VolumetricSmoke (DepthFade), HDRSpark (24x Bloom), CoolantPuddle (Mirror Liquid)
# ---------------------------------------------------------------------------
try:
    # 1. /Game/Materials/M_VFX_VolumetricSmoke (Soft-Particle DepthFade + T_VFX_Cloud_FBM_512)
    mat, fp = get_or_create_mat("M_VFX_VolumetricSmoke")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -640, -140)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Cloud_FBM_512"])
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -640, 140)

    mul_col = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -320, -120)
    mel.connect_material_expressions(ts, "RGB", mul_col, "A")
    mel.connect_material_expressions(vc, "RGB", mul_col, "B")
    mel.connect_material_property(mul_col, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mul_op = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -340, 120)
    mel.connect_material_expressions(ts, "A", mul_op, "A")
    mel.connect_material_expressions(vc, "A", mul_op, "B")

    # Wire Soft-Particle DepthFade with dynamic pin-name inspection & safe fallback
    depth_fade_wired = False
    depth_fade_pin_used = None
    inspected_pins = []
    try:
        df = mel.create_material_expression(mat, unreal.MaterialExpressionDepthFade, -80, 140)
        try:
            df.set_editor_property("fade_distance_default", 45.0)
        except Exception:
            pass

        candidate_opacity_pins = []
        candidate_dist_pins = []
        if hasattr(mel, "get_material_expression_input_names"):
            try:
                raw_pins = mel.get_material_expression_input_names(df)
                inspected_pins = [str(p) for p in raw_pins]
                for p in inspected_pins:
                    pl = p.lower()
                    if "opacity" in pl:
                        candidate_opacity_pins.append(p)
                    elif "distance" in pl or "fade" in pl:
                        candidate_dist_pins.append(p)
            except Exception:
                pass

        for fallback_pin in ("Opacity", "InOpacity"):
            if fallback_pin not in candidate_opacity_pins:
                candidate_opacity_pins.append(fallback_pin)
        for fallback_dist in ("FadeDistance", "Fade Distance"):
            if fallback_dist not in candidate_dist_pins:
                candidate_dist_pins.append(fallback_dist)

        for pin_name in candidate_opacity_pins:
            if mel.connect_material_expressions(mul_op, "", df, pin_name):
                depth_fade_pin_used = pin_name
                break

        if depth_fade_pin_used is not None:
            fade_dist_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -320, 290)
            fade_dist_c.set_editor_property("r", 45.0)
            for dist_pin in candidate_dist_pins:
                if mel.connect_material_expressions(fade_dist_c, "", df, dist_pin):
                    break

            if mel.connect_material_property(df, "", unreal.MaterialProperty.MP_OPACITY):
                depth_fade_wired = True
    except Exception as df_exc:
        unreal.log_warning(f"[AAA_FX] DepthFade wiring skipped, falling back to direct opacity: {df_exc}")

    if not depth_fade_wired:
        mel.connect_material_property(mul_op, "", unreal.MaterialProperty.MP_OPACITY)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"][fp] = {
        "texture": "/Game/Textures/VFX/T_VFX_Cloud_FBM_512",
        "depth_fade_enabled": depth_fade_wired,
        "depth_fade_opacity_pin": depth_fade_pin_used,
        "inspected_depth_fade_pins": inspected_pins,
    }

    # 2. /Game/Materials/M_VFX_HDRSpark (Additive Unlit HDR Bloom x24.0 + T_VFX_Spark_Ribbon_HD)
    mat, fp = get_or_create_mat("M_VFX_HDRSpark")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -660, -100)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Spark_Ribbon_HD"])
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -660, 140)

    m1 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -380, -60)
    mel.connect_material_expressions(ts, "RGB", m1, "A")
    mel.connect_material_expressions(vc, "RGB", m1, "B")

    m2 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 20)
    mel.connect_material_expressions(m1, "", m2, "A")
    mel.connect_material_expressions(vc, "A", m2, "B")

    hdr = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -20, 20)
    hdr.set_editor_property("const_b", 24.0)
    mel.connect_material_expressions(m2, "", hdr, "A")
    mel.connect_material_property(hdr, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"][fp] = {
        "texture": "/Game/Textures/VFX/T_VFX_Spark_Ribbon_HD",
        "blend_mode": "BLEND_ADDITIVE",
        "emissive_multiplier": 24.0,
    }

    # 3. /Game/Materials/M_VFX_CoolantPuddle (Mirror-like liquid reflections + iridescent glycol/oil)
    mat, fp = get_or_create_mat("M_VFX_CoolantPuddle")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)

    # Enable surface translucency lighting mode so UE5 Lumen/SSR evaluates mirror roughness & specular reflections!
    tlm_used = None
    for tlm_name in ("TLM_SURFACE_PER_PIXEL_LIGHTING", "TLM_SURFACE"):
        if hasattr(unreal.TranslucencyLightingMode, tlm_name):
            try:
                mat.set_editor_property(
                    "translucency_lighting_mode",
                    getattr(unreal.TranslucencyLightingMode, tlm_name),
                )
                tlm_used = tlm_name
                break
            except Exception:
                pass

    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -460, -60)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Coolant_Puddle_HD"])
    mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(ts, "A", unreal.MaterialProperty.MP_OPACITY)

    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 80)
    r_c.set_editor_property("r", 0.015)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)

    s_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 160)
    s_c.set_editor_property("r", 1.0)
    mel.connect_material_property(s_c, "", unreal.MaterialProperty.MP_SPECULAR)

    m_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 240)
    m_c.set_editor_property("r", 0.22)
    mel.connect_material_property(m_c, "", unreal.MaterialProperty.MP_METALLIC)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"][fp] = {
        "texture": "/Game/Textures/VFX/T_VFX_Coolant_Puddle_HD",
        "roughness": 0.015,
        "specular": 1.0,
        "metallic": 0.22,
        "translucency_lighting_mode": tlm_used,
    }

except Exception as exc:
    report["errors"].append(f"Material wiring failed: {exc}")

report["status"] = "ok" if not report["errors"] else "error"
with open(REPORT_PATH, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)

unreal.log(f"[UE5_AAA_FX_Assets] COMPLETE: {json.dumps(report)}")
