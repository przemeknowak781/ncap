import json
import math
import os
import struct
import zlib
import unreal

TEX_SRC_DIR = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\GeneratedVFXTextures"
REPORT_PATH = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\Logs\kinetic_vfx_textures_report.json"
os.makedirs(TEX_SRC_DIR, exist_ok=True)
report = {"textures": [], "materials": [], "errors": []}


def write_rgba_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # filter type None
        raw.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def clamp01(v):
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


# ---------------------------------------------------------------------------
# 1. Generate 5 crisp RGBA PNG textures (exact VFXManager.js & TrackDetail.js math!)
# ---------------------------------------------------------------------------
def generate_fbm_cloud_png(path, size=256):
    def h2(ix, iy):
        n = math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123
        return n - math.floor(n)

    def vnoise(x, y):
        ix = math.floor(x)
        iy = math.floor(y)
        fx = x - ix
        fy = y - iy
        ux = fx * fx * (3.0 - 2.0 * fx)
        uy = fy * fy * (3.0 - 2.0 * fy)
        a = h2(ix, iy)
        b = h2(ix + 1, iy)
        c = h2(ix, iy + 1)
        d = h2(ix + 1, iy + 1)
        return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy

    def fbm(x, y):
        val = 0.0
        amp = 0.52
        freq = 1.0
        for o in range(5):
            n = vnoise(x * freq + o * 7.3, y * freq - o * 5.1)
            billow = 1.0 - abs(n * 2.0 - 1.0) * 0.55
            val += amp * (0.55 * n + 0.45 * billow)
            freq *= 2.08
            amp *= 0.5
        return val

    dens = [0.0] * (size * size)
    for y in range(size):
        ny = (y / (size - 1)) * 2.0 - 1.0
        for x in range(size):
            nx = (x / (size - 1)) * 2.0 - 1.0
            r = math.hypot(nx, ny)
            nw = fbm(nx * 2.4 + 3.1, ny * 2.4 + 1.7)
            env = max(0.0, 1.0 - (min(1.25, r + (nw - 0.52) * 0.40) ** 1.95))
            # Hard-zero outer margin so billboards NEVER show square corners!
            edge_cut = clamp01((0.96 - r) / 0.24)
            detail = fbm(nx * 4.2 + 8.4, ny * 4.2 + 4.9)
            dens[y * size + x] = min(1.0, (env ** 1.15) * (0.45 + 0.72 * detail) * edge_cut)

    buf = bytearray(size * size * 4)
    # Bake 3D sunlit spherical puff + FBM billow normal shading into RGB, density into A!
    sx, sy, sz = 0.42, 0.78, 0.46
    for y in range(size):
        ym = max(0, y - 1)
        yp = min(size - 1, y + 1)
        ny = (y / (size - 1)) * 2.0 - 1.0
        for x in range(size):
            xm = max(0, x - 1)
            xp = min(size - 1, x + 1)
            nx = (x / (size - 1)) * 2.0 - 1.0
            d = dens[y * size + x]
            ddx = (dens[y * size + xp] - dens[y * size + xm]) * 2.6
            ddy = (dens[yp * size + x] - dens[ym * size + x]) * 2.6
            vx = -nx * 0.62 - ddx
            vy = -ny * 0.62 + ddy
            vz = 0.78
            inv = 1.0 / max(1e-6, math.sqrt(vx * vx + vy * vy + vz * vz))
            half_l = (vx * sx + vy * sy + vz * sz) * inv * 0.5 + 0.5
            silver = ((1.0 - d) ** 2.2) * 0.20
            lit = clamp01(0.58 + 0.42 * (half_l ** 1.3) + silver)
            cval = int(lit * 255)
            idx = (y * size + x) * 4
            buf[idx] = cval
            buf[idx + 1] = cval
            buf[idx + 2] = cval
            buf[idx + 3] = int(clamp01(d * 0.94) * 255)
    write_rgba_png(path, size, size, buf)


def generate_spark_ribbon_png(path, w=128, h=32):
    buf = bytearray(w * h * 4)
    for y in range(h):
        abs_y = abs((y / (h - 1)) * 2.0 - 1.0)
        for x in range(w):
            u = x / (w - 1)
            head_taper = ((u / 0.86) ** 0.55) if u < 0.86 else math.cos(((u - 0.86) / 0.14) * math.pi * 0.5)
            radial = max(0.0, 1.0 - abs_y / max(0.001, head_taper))
            core = (radial ** 3.2) * (math.sin(min(1.0, u * 1.08) * math.pi * 0.5) ** 0.7)
            halo = (radial ** 1.35) * 0.55 * head_taper
            inten = min(1.0, core + halo)
            idx = (y * w + x) * 4
            buf[idx] = min(255, int(255 * min(1.0, inten * 1.15)))
            buf[idx + 1] = min(255, int(255 * min(1.0, core * 0.96 + halo * 0.52)))
            buf[idx + 2] = min(255, int(255 * min(1.0, (core ** 1.5) * 0.88 + halo * 0.12)))
            buf[idx + 3] = min(255, int(255 * inten))
    write_rgba_png(path, w, h, buf)


def generate_coolant_puddle_png(path, size=256):
    buf = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            dx = (x - 128.0) / 106.0
            dy = (y - 128.0) / 84.0
            ang = math.atan2(dy, dx)
            rim = 0.88 + 0.11 * math.sin(3.0 * ang) + 0.08 * math.cos(7.0 * ang) + 0.035 * math.sin(15.0 * ang + 1.4)
            depth = rim - math.hypot(dx, dy)
            if depth <= 0.0:
                continue
            core = min(1.0, depth * 1.7)
            idx = (y * size + x) * 4
            buf[idx] = int(20 - 10 * core)
            buf[idx + 1] = int(76 - 48 * core)
            buf[idx + 2] = int(68 - 40 * core)
            buf[idx + 3] = int(min(1.0, depth * 45.0) * (135 + core * 95))
    write_rgba_png(path, size, size, buf)


def generate_contact_shadow_png(path, size=256):
    buf = bytearray(size * size * 4)
    for y in range(size):
        ny = abs((y / (size - 1)) * 2.0 - 1.0)
        for x in range(size):
            nx = abs((x / (size - 1)) * 2.0 - 1.0)
            dist = math.hypot(max(0.0, nx - 0.50), max(0.0, ny - 0.40))
            a = clamp01(1.0 - dist / 0.48)
            a = a * a * (3.0 - 2.0 * a) * 0.80
            idx = (y * size + x) * 4
            buf[idx] = 0
            buf[idx + 1] = 0
            buf[idx + 2] = 0
            buf[idx + 3] = int(a * 255)
    write_rgba_png(path, size, size, buf)


def generate_hazard_stripes_png(path, size=256):
    buf = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            t = ((x + y) / 48.0) % 1.0
            is_yellow = t < 0.50
            # Subtle concrete weathering grain
            grain = 0.90 + 0.10 * math.sin(x * 0.7) * math.cos(y * 0.9)
            idx = (y * size + x) * 4
            if is_yellow:
                buf[idx] = int(242 * grain)
                buf[idx + 1] = int(176 * grain)
                buf[idx + 2] = int(16 * grain)
            else:
                buf[idx] = int(22 * grain)
                buf[idx + 1] = int(25 * grain)
                buf[idx + 2] = int(30 * grain)
            buf[idx + 3] = 255
    write_rgba_png(path, size, size, buf)


def generate_skidmark_png(path, size=128):
    buf = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            u = x / (size - 1)
            ax = abs(u * 2.0 - 1.0)
            edge = clamp01((1.0 - ax) / 0.25)
            ribs = 0.68 + 0.32 * math.cos(u * math.pi * 6.0)
            idx = (y * size + x) * 4
            buf[idx] = 14
            buf[idx + 1] = 15
            buf[idx + 2] = 18
            buf[idx + 3] = int(clamp01(edge * ribs * 0.68) * 255)
    write_rgba_png(path, size, size, buf)


tex_files = {
    "T_VFX_Cloud_FBM": (os.path.join(TEX_SRC_DIR, "T_VFX_Cloud_FBM.png"), generate_fbm_cloud_png),
    "T_VFX_Spark_Ribbon": (os.path.join(TEX_SRC_DIR, "T_VFX_Spark_Ribbon.png"), generate_spark_ribbon_png),
    "T_VFX_Coolant_Puddle": (os.path.join(TEX_SRC_DIR, "T_VFX_Coolant_Puddle.png"), generate_coolant_puddle_png),
    "T_VFX_ContactShadow": (os.path.join(TEX_SRC_DIR, "T_VFX_ContactShadow.png"), generate_contact_shadow_png),
    "T_VFX_HazardStripes": (os.path.join(TEX_SRC_DIR, "T_VFX_HazardStripes.png"), generate_hazard_stripes_png),
    "T_VFX_Skidmark": (os.path.join(TEX_SRC_DIR, "T_VFX_Skidmark.png"), generate_skidmark_png),
}

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
editor_asset_lib = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary

import_tasks = []
for name, (fpath, gen_fn) in tex_files.items():
    gen_fn(fpath)
    task = unreal.AssetImportTask()
    task.filename = fpath
    task.destination_path = "/Game/Textures/VFX"
    task.destination_name = name
    task.replace_existing = True
    task.automated = True
    task.save = True
    import_tasks.append(task)

asset_tools.import_asset_tasks(import_tasks)

loaded_tex = {}
for name in tex_files:
    asset_path = f"/Game/Textures/VFX/{name}"
    t = editor_asset_lib.load_asset(asset_path)
    if t:
        loaded_tex[name] = t
        report["textures"].append(asset_path)
    else:
        report["errors"].append(f"Failed to import {asset_path}")


def get_or_create_mat(name):
    full_path = f"/Game/Materials/{name}"
    if editor_asset_lib.does_asset_exist(full_path):
        mat = editor_asset_lib.load_asset(full_path)
        mel.delete_all_material_expressions(mat)
    else:
        mat = asset_tools.create_asset(name, "/Game/Materials", unreal.Material, unreal.MaterialFactoryNew())
    return mat, full_path


# ---------------------------------------------------------------------------
# 2. Wire 100%-reliable TextureSample VFX Materials (ZERO square corners!)
# ---------------------------------------------------------------------------
try:
    # M_VFX_VolumetricSmoke
    mat, fp = get_or_create_mat("M_VFX_VolumetricSmoke")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, -120)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Cloud_FBM"])
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -520, 140)

    mul_col = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, -100)
    mel.connect_material_expressions(ts, "RGB", mul_col, "A")
    mel.connect_material_expressions(vc, "RGB", mul_col, "B")
    mel.connect_material_property(mul_col, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mul_op = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 120)
    mel.connect_material_expressions(ts, "A", mul_op, "A")
    mel.connect_material_expressions(vc, "A", mul_op, "B")
    mel.connect_material_property(mul_op, "", unreal.MaterialProperty.MP_OPACITY)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)

    # M_VFX_HDRSpark (Additive HDR Emissive Plasma Ribbon!)
    mat, fp = get_or_create_mat("M_VFX_HDRSpark")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -620, -100)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Spark_Ribbon"])
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -620, 140)

    m1 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -340, -60)
    mel.connect_material_expressions(ts, "RGB", m1, "A")
    mel.connect_material_expressions(vc, "RGB", m1, "B")

    m2 = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -180, 20)
    mel.connect_material_expressions(m1, "", m2, "A")
    mel.connect_material_expressions(vc, "A", m2, "B")

    hdr = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -20, 20)
    hdr.set_editor_property("const_b", 18.0)
    mel.connect_material_expressions(m2, "", hdr, "A")
    mel.connect_material_property(hdr, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)

    # M_VFX_CoolantPuddle
    mat, fp = get_or_create_mat("M_VFX_CoolantPuddle")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)
    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, -40)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Coolant_Puddle"])
    mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(ts, "A", unreal.MaterialProperty.MP_OPACITY)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 120); r_c.set_editor_property("r", 0.03)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    s_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 200); s_c.set_editor_property("r", 1.0)
    mel.connect_material_property(s_c, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)

    # M_ContactShadow
    mat, fp = get_or_create_mat("M_ContactShadow")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)
    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, 40)
    ts.set_editor_property("texture", loaded_tex["T_VFX_ContactShadow"])
    blk = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -420, -120)
    blk.set_editor_property("constant", unreal.LinearColor(0.0, 0.0, 0.0, 1.0))
    mel.connect_material_property(blk, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.connect_material_property(ts, "A", unreal.MaterialProperty.MP_OPACITY)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)

    # M_VFX_Skidmark
    mat, fp = get_or_create_mat("M_VFX_Skidmark")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)
    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, 0)
    ts.set_editor_property("texture", loaded_tex["T_VFX_Skidmark"])
    mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(ts, "A", unreal.MaterialProperty.MP_OPACITY)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 140); r_c.set_editor_property("r", 0.78)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)

    # M_HazardBarrier_Master
    mat, fp = get_or_create_mat("M_HazardBarrier_Master")
    ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -420, -40)
    ts.set_editor_property("texture", loaded_tex["T_VFX_HazardStripes"])
    mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 120); r_c.set_editor_property("r", 0.72)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(fp)
except Exception as e:
    report["errors"].append(f"Material wiring failed: {e}")

with open(REPORT_PATH, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
unreal.log(f"[KineticVFXTextures] COMPLETE: {json.dumps(report)}")
