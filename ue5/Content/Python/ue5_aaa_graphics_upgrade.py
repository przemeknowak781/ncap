"""
UE 5.8 AAA Materials, Procedural PBR Textures, Sky, Volumetric Fog & Post-Processing Upgrade
for KineticImpact (BMW M3 E92 GTS Euro NCAP Crash & Driving Simulator).

Pure Python stdlib + Unreal Editor Python API (zero third-party pip packages).
Run inside UnrealEditor-Cmd.exe / UnrealEditor.exe via:
    -ExecutePythonScript="C:/Users/Shadow/.gemini/antigravity/scratch/ncap/ue5/Content/Python/ue5_aaa_graphics_upgrade.py"
"""

import json
import math
import os
import struct
import sys
import traceback
import zlib

try:
    import unreal
except ImportError:
    unreal = None

UE5_ROOT = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5"
TEX_OUT_DIR = os.path.join(UE5_ROOT, "Saved", "GeneratedAAATextures")
REPORT_PATH = os.path.join(UE5_ROOT, "Saved", "Logs", "ue5_aaa_graphics_report.json")
AAA_TEX_PKG = "/Game/Textures/AAA"
MAT_PKG = "/Game/Materials"
MAIN_MAP_PATH = "/Game/Maps/KineticImpact_Main"

os.makedirs(TEX_OUT_DIR, exist_ok=True)
os.makedirs(os.path.dirname(REPORT_PATH), exist_ok=True)


# ===========================================================================
# Pure-Python RGBA PNG Writer & Math Helpers
# ===========================================================================

def write_rgba_png(path, width, height, rgba_bytes):
    """Write an uncompressed-filter RGBA8 PNG using only Python stdlib."""
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    stride = width * 4
    mv = memoryview(rgba_bytes)
    raw = bytearray((stride + 1) * height)
    dst = 0
    for y in range(height):
        raw[dst] = 0  # PNG filter type None
        dst += 1
        src = y * stride
        raw[dst : dst + stride] = mv[src : src + stride]
        dst += stride

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def clamp01(v):
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def clamp_byte(v):
    iv = int(v)
    return 0 if iv < 0 else (255 if iv > 255 else iv)


def smoothstep(edge0, edge1, x):
    t = (x - edge0) / (edge1 - edge0) if edge1 != edge0 else 0.0
    if t <= 0.0:
        return 0.0
    if t >= 1.0:
        return 1.0
    return t * t * (3.0 - 2.0 * t)


def heightfield_to_normal_rgba(height, size, strength, wrap=True):
    """Convert a float heightfield [size*size] into a UE tangent-space normal map RGBA buffer."""
    buf = bytearray(size * size * 4)
    mask = size - 1
    is_pow2 = (size & mask) == 0
    sqrt = math.sqrt

    for y in range(size):
        if wrap:
            ym = (y - 1) & mask if is_pow2 else (y - 1) % size
            yp = (y + 1) & mask if is_pow2 else (y + 1) % size
        else:
            ym = 0 if y == 0 else y - 1
            yp = size - 1 if y == size - 1 else y + 1
        row = y * size
        row_m = ym * size
        row_p = yp * size
        out_row = row * 4

        for x in range(size):
            if wrap:
                xm = (x - 1) & mask if is_pow2 else (x - 1) % size
                xp = (x + 1) & mask if is_pow2 else (x + 1) % size
            else:
                xm = 0 if x == 0 else x - 1
                xp = size - 1 if x == size - 1 else x + 1

            dx = (height[row + xm] - height[row + xp]) * strength
            # UE5 DirectX tangent normal convention: +Y is down (Green channel inverted vs OpenGL)
            dy = (height[row_p + x] - height[row_m + x]) * strength
            inv_len = 1.0 / sqrt(dx * dx + dy * dy + 1.0)
            nx = dx * inv_len
            ny = dy * inv_len
            nz = inv_len

            idx = out_row + x * 4
            buf[idx] = clamp_byte(127.5 + 127.5 * nx)
            buf[idx + 1] = clamp_byte(127.5 + 127.5 * ny)
            buf[idx + 2] = clamp_byte(127.5 + 127.5 * nz)
            buf[idx + 3] = 255
    return buf


def make_periodic_value_noise_grid(grid_size, seed):
    """Deterministic LCG periodic value grid."""
    grid = [0.0] * (grid_size * grid_size)
    s = seed & 0x7FFFFFFF
    for i in range(grid_size * grid_size):
        s = (s * 1103515245 + 12345) & 0x7FFFFFFF
        grid[i] = (s >> 8) / 8388608.0
    return grid


def sample_periodic_grid(grid, grid_size, u, v):
    """Bilinear smoothstep sample of a periodic square grid with u, v in [0, 1)."""
    gx = (u * grid_size) % grid_size
    gy = (v * grid_size) % grid_size
    ix = int(gx)
    iy = int(gy)
    fx = gx - ix
    fy = gy - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    ix1 = (ix + 1) % grid_size
    iy1 = (iy + 1) % grid_size
    r0 = iy * grid_size
    r1 = iy1 * grid_size
    a = grid[r0 + ix]
    b = grid[r0 + ix1]
    c = grid[r1 + ix]
    d = grid[r1 + ix1]
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


# ===========================================================================
# Procedural AAA PBR Texture Generators (Pure Python Stdlib)
# ===========================================================================

def generate_car_paint_flake_normal(path, size=512):
    """
    512x512 fine automotive metallic flake + subtle orange-peel tangent normal map.
    Inspired by PaintFinish.js createClearcoatTexture() enhanced with crystalline metallic flakes.
    """
    mask = size - 1
    # 1. Smooth periodic orange-peel base (low-frequency 64x64 smoothed grid upsampled cleanly)
    coarse_n = 64
    coarse = make_periodic_value_noise_grid(coarse_n, 1977)
    tmp = [0.0] * (coarse_n * coarse_n)
    cmask = coarse_n - 1
    for _ in range(4):
        for y in range(coarse_n):
            ym = (y - 1) & cmask
            yp = (y + 1) & cmask
            r = y * coarse_n
            rm = ym * coarse_n
            rp = yp * coarse_n
            for x in range(coarse_n):
                xm = (x - 1) & cmask
                xp = (x + 1) & cmask
                tmp[r + x] = (
                    coarse[r + xm] + coarse[r + xp] + coarse[rm + x] + coarse[rp + x] + 2.0 * coarse[r + x]
                ) / 6.0
        coarse, tmp = tmp, coarse

    # 2. Compute orange-peel slope + fine metallic flake micro-facet tilt per pixel
    buf = bytearray(size * size * 4)
    inv_size = 1.0 / size
    sqrt = math.sqrt
    s = 90314159

    # Precompute coarse derivatives on 64x64 for fast bilinear interpolation
    cdx = [0.0] * (coarse_n * coarse_n)
    cdy = [0.0] * (coarse_n * coarse_n)
    for y in range(coarse_n):
        ym = (y - 1) & cmask
        yp = (y + 1) & cmask
        r = y * coarse_n
        rm = ym * coarse_n
        rp = yp * coarse_n
        for x in range(coarse_n):
            xm = (x - 1) & cmask
            xp = (x + 1) & cmask
            cdx[r + x] = (coarse[r + xm] - coarse[r + xp]) * 0.24
            cdy[r + x] = (coarse[rp + x] - coarse[rm + x]) * 0.24

    # 2x2 pixel metallic flake cells (256x256 micro-flakes across 512x512) for crisp mip stability
    flake_n = size // 2
    flake_nx = [0.0] * (flake_n * flake_n)
    flake_ny = [0.0] * (flake_n * flake_n)
    for i in range(flake_n * flake_n):
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        r1 = ((s >> 8) & 0xFFFF) / 65535.0
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        r2 = ((s >> 8) & 0xFFFF) / 65535.0
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        r3 = ((s >> 8) & 0xFFFF) / 65535.0
        # 35% of cells are bright tilted aluminum metallic flakes, 65% gentle micro-sparkle
        amp = 0.22 if r3 > 0.65 else 0.06
        ang = r1 * 6.2831853
        rad = (0.35 + 0.65 * r2) * amp
        flake_nx[i] = math.cos(ang) * rad
        flake_ny[i] = math.sin(ang) * rad

    for y in range(size):
        v = y * inv_size
        fy_row = (y >> 1) * flake_n
        gy = v * coarse_n
        iy = int(gy)
        ty = gy - iy
        iy1 = (iy + 1) & cmask
        cr0 = iy * coarse_n
        cr1 = iy1 * coarse_n
        out_row = y * size * 4

        for x in range(size):
            u = x * inv_size
            gx = u * coarse_n
            ix = int(gx)
            tx = gx - ix
            ix1 = (ix + 1) & cmask

            # Bilinear orange-peel slope
            a0 = cdx[cr0 + ix]
            b0 = cdx[cr0 + ix1]
            c0 = cdx[cr1 + ix]
            d0 = cdx[cr1 + ix1]
            opx = a0 + (b0 - a0) * tx + (c0 - a0) * ty + (a0 - b0 - c0 + d0) * tx * ty

            a1 = cdy[cr0 + ix]
            b1 = cdy[cr0 + ix1]
            c1 = cdy[cr1 + ix]
            d1 = cdy[cr1 + ix1]
            opy = a1 + (b1 - a1) * tx + (c1 - a1) * ty + (a1 - b1 - c1 + d1) * tx * ty

            fi = fy_row + (x >> 1)
            nx = opx + flake_nx[fi]
            ny = opy + flake_ny[fi]
            inv_l = 1.0 / sqrt(nx * nx + ny * ny + 1.0)

            idx = out_row + x * 4
            buf[idx] = clamp_byte(127.5 + 127.5 * nx * inv_l)
            buf[idx + 1] = clamp_byte(127.5 + 127.5 * ny * inv_l)
            buf[idx + 2] = clamp_byte(127.5 + 127.5 * inv_l)
            buf[idx + 3] = 255

    write_rgba_png(path, size, size, buf)


def generate_carbon_fiber_textures(diff_path, norm_path, size=256):
    """
    256x256 authentic 2x2 twill carbon fiber weave (Diffuse + Normal).
    8x8 full 4-tow twill repeats = 32x32 woven carbon tows across the tile.
    """
    tows_per_tile = 32
    pix_per_tow = size / float(tows_per_tile)  # 8.0 px per tow
    height = [0.0] * (size * size)
    diff = bytearray(size * size * 4)
    sin = math.sin
    pi = math.pi

    for y in range(size):
        cy_f = y / pix_per_tow
        cy = int(cy_f)
        vy = cy_f - cy  # [0..1) inside tow
        row = y * size
        out_row = row * 4

        for x in range(size):
            cx_f = x / pix_per_tow
            cx = int(cx_f)
            vx = cx_f - cx  # [0..1) inside tow

            # 2x2 Twill rule: warp (horizontal) over weft (vertical) when (cx + cy) % 4 < 2
            phase = (cx + cy) & 3
            is_warp = phase < 2

            if is_warp:
                # Horizontal tow running over 2 cells: phase 0 = left half of arch, phase 1 = right half
                along = (phase + vx) * 0.5  # [0..1] along the 2-cell over-span
                across = vy                 # [0..1] across tow width
                # Fine carbon micro-filaments running along X (varying in Y)
                filament = sin(across * pi * 10.0) * 0.045
                aniso_sheen = 1.24
            else:
                # Vertical tow running over 2 cells: phase 2 = top half, phase 3 = bottom half
                # Shift so diagonal twill runs smoothly at 45 degrees
                along = ((phase - 2) + vy) * 0.5
                across = vx
                filament = sin(across * pi * 10.0) * 0.045
                aniso_sheen = 0.78

            # Arch height profile: arched across tow width and dipping at crossover ends
            arch_along = sin(along * pi)
            arch_across = sin(across * pi)
            # Soft rounded flat-top carbon tow crown
            crown_along = arch_along ** 0.55 if arch_along > 0.0 else 0.0
            crown_across = arch_across ** 0.45 if arch_across > 0.0 else 0.0
            h = crown_along * crown_across * 0.88 + filament * crown_across

            # Crevice darkening between adjacent carbon bundles
            crevice = smoothstep(0.0, 0.16, across) * smoothstep(0.0, 0.16, 1.0 - across)
            crevice *= smoothstep(0.0, 0.12, along) * smoothstep(0.0, 0.12, 1.0 - along)

            height[row + x] = h

            # Authentic dark graphite-charcoal BMW M Performance carbon weave albedo
            # Contrast between warp/weft catches light like real anisotropic carbon fibers
            base_val = (14.0 + 28.0 * crown_along * (0.45 + 0.55 * crown_across) * aniso_sheen) * (0.45 + 0.55 * crevice)
            base_val += filament * 26.0 * crevice
            r_col = clamp_byte(base_val * 0.96)
            g_col = clamp_byte(base_val * 0.99)
            b_col = clamp_byte(base_val * 1.05)

            idx = out_row + x * 4
            diff[idx] = r_col
            diff[idx + 1] = g_col
            diff[idx + 2] = b_col
            diff[idx + 3] = 255

    norm = heightfield_to_normal_rgba(height, size, strength=2.6, wrap=True)
    write_rgba_png(diff_path, size, size, diff)
    write_rgba_png(norm_path, size, size, norm)


def generate_tire_tread_textures(diff_path, norm_path, size=512):
    """
    512x512 Michelin Pilot Sport Cup tire tread (Diffuse + Normal).
    UV layout compatible with WheelDetail.js (U = circumferential, V = cross-section profile).
    Features 3 deep circumferential water grooves, asymmetric angled curved sipes,
    heavy shoulder blocks, sidewall molding ribs, and vulcanized rubber grain.
    """
    height = [0.0] * (size * size)
    diff = bytearray(size * size * 4)
    grain_grid = make_periodic_value_noise_grid(64, 4242)
    sin = math.sin
    inv_size = 1.0 / size

    # Longitudinal main drainage groove centers in V [0..1] (matching WheelDetail.js 190, 268, 346 / 512)
    groove_vs = (0.371, 0.523, 0.676)
    groove_hw = 0.0135

    for y in range(size):
        v = y * inv_size
        row = y * size
        out_row = row * 4

        # Check main circumferential grooves
        main_groove = 1.0
        for gv in groove_vs:
            dv = abs(v - gv)
            if dv < groove_hw * 1.6:
                g = smoothstep(groove_hw * 0.55, groove_hw * 1.55, dv)
                if g < main_groove:
                    main_groove = g

        # Determine profile zone: outer/inner sidewall vs shoulder blocks vs central tread ribs
        in_tread = 0.16 <= v <= 0.84
        in_outer_shoulder = 0.16 <= v < 0.355
        in_rib_1 = 0.388 < v < 0.506
        in_rib_2 = 0.540 < v < 0.659
        in_inner_shoulder = 0.692 < v <= 0.84

        # Sidewall concentric molding ribs (near V < 0.16 or V > 0.84)
        sidewall_rib = 0.0
        if not in_tread:
            if abs(v - 0.115) < 0.008 or abs(v - 0.065) < 0.006 or abs(v - 0.885) < 0.008 or abs(v - 0.935) < 0.006:
                sidewall_rib = 0.22

        for x in range(size):
            u = x * inv_size
            # Fine vulcanized rubber micro-grain
            micro = sample_periodic_grid(grain_grid, 64, u * 4.0, v * 4.0)

            sipe_depth = 1.0
            shoulder_bevel = 1.0

            if in_outer_shoulder:
                # Heavy Michelin Sport Cup outer shoulder blocks with curved angled water channels
                t_sh = (v - 0.16) / 0.195
                phase = (u * 24.0 + 0.52 * (t_sh ** 1.25)) % 1.0
                sipe_depth = smoothstep(0.035, 0.11, phase) * smoothstep(0.035, 0.11, 1.0 - phase)
                # Secondary fine traction micro-sipe in middle of block
                mid_sipe = abs(phase - 0.5)
                if t_sh > 0.28:
                    sipe_depth *= 0.62 + 0.38 * smoothstep(0.015, 0.045, mid_sipe)
                shoulder_bevel = smoothstep(0.16, 0.21, v)
            elif in_rib_1:
                # Asymmetric angled rib sipes sweeping toward central groove
                t_r = (v - 0.388) / 0.118
                phase = (u * 24.0 + 0.42 + 0.38 * t_r) % 1.0
                sipe_depth = smoothstep(0.03, 0.095, phase) * smoothstep(0.03, 0.095, 1.0 - phase)
            elif in_rib_2:
                # Opposing chevron semi-slick notch rib
                t_r = (v - 0.540) / 0.119
                phase = (u * 24.0 + 0.15 - 0.36 * t_r) % 1.0
                sipe_depth = smoothstep(0.03, 0.095, phase) * smoothstep(0.03, 0.095, 1.0 - phase)
            elif in_inner_shoulder:
                # Inner wet-drainage shoulder blocks (sweeping opposite to outer shoulder)
                t_sh = (0.84 - v) / 0.148
                phase = (u * 24.0 + 0.25 + 0.48 * (t_sh ** 1.2)) % 1.0
                sipe_depth = smoothstep(0.04, 0.12, phase) * smoothstep(0.04, 0.12, 1.0 - phase)
                shoulder_bevel = smoothstep(0.84, 0.79, v)
            else:
                # Sidewall knurled aero/branding band
                knurl = 0.0
                if (0.072 < v < 0.108) or (0.892 < v < 0.928):
                    knurl = 0.08 * (0.5 + 0.5 * sin(u * 6.2831853 * 160.0))
                sipe_depth = 0.55 + sidewall_rib + knurl

            if in_tread:
                block_h = main_groove * (0.28 + 0.72 * sipe_depth) * (0.65 + 0.35 * shoulder_bevel)
                h = block_h * 0.90 + micro * 0.08
                # Scrubbed semi-slick contact rubber is slightly lighter dusty charcoal than deep grooves
                scrub = 1.0 + 0.16 * smoothstep(0.22, 0.38, v) * smoothstep(0.78, 0.62, v)
                shade = (11.0 + 28.0 * block_h * scrub) + (micro - 0.5) * 6.0
            else:
                h = 0.52 * sipe_depth + micro * 0.04
                shade = 17.0 + 13.0 * sipe_depth + (micro - 0.5) * 4.0

            height[row + x] = h

            idx = out_row + x * 4
            diff[idx] = clamp_byte(shade * 0.98)
            diff[idx + 1] = clamp_byte(shade * 0.99)
            diff[idx + 2] = clamp_byte(shade * 1.05)
            diff[idx + 3] = 255

    norm = heightfield_to_normal_rgba(height, size, strength=4.2, wrap=True)
    write_rgba_png(diff_path, size, size, diff)
    write_rgba_png(norm_path, size, size, norm)


def generate_brake_rotor_textures(diff_path, norm_path, size=512):
    """
    512x512 BMW M Compound cross-drilled ventilated brake rotor (Diffuse + Normal).
    Features dark anodized center hat with 5 lug recesses, concentric radial lathe-brushed
    cast-iron friction track, and 12 spiral arcs of 3 chamfered cross-drilled cooling holes.
    """
    height = [0.0] * (size * size)
    diff = bytearray(size * size * 4)
    inv_size = 1.0 / size
    hypot = math.hypot
    atan2 = math.atan2
    cos = math.cos
    sin = math.sin
    pi = math.pi
    two_pi = 2.0 * pi

    # Precompute cross-drilled ventilation hole centers (12 swept spiral arms x 3 holes = 36 holes)
    holes = []
    hole_radii = (0.258, 0.335, 0.412)
    hole_ang_offsets = (0.0, 0.135, 0.295)
    for arm in range(12):
        base_a = (arm / 12.0) * two_pi
        for j in range(3):
            hr = hole_radii[j]
            ha = base_a + hole_ang_offsets[j]
            holes.append((hr * cos(ha), hr * sin(ha)))

    # 5 BMW wheel lug bolt recesses on the rotor hat
    lugs = []
    for k in range(5):
        la = (k / 5.0) * two_pi
        lugs.append((0.128 * cos(la), 0.128 * sin(la)))

    hole_r = 0.0145
    hole_bevel = 0.022
    lug_r = 0.020

    # Precompute radial brushed lathe grooves as a 1D LUT indexed by quantized radius
    lut_n = 512
    brush_lut = [0.0] * lut_n
    s = 7712345
    for i in range(lut_n):
        s = (s * 1103515245 + 12345) & 0x7FFFFFFF
        rnd = ((s >> 8) & 0xFFFF) / 65535.0
        # Fine concentric turning rings + subtle harmonic pad wear bands
        brush_lut[i] = (
            0.55 * sin(i * 1.45)
            + 0.30 * sin(i * 3.1 + 1.2)
            + 0.45 * (rnd - 0.5)
        )

    for y in range(size):
        dy = (y + 0.5) * inv_size - 0.5
        row = y * size
        out_row = row * 4

        for x in range(size):
            dx = (x + 0.5) * inv_size - 0.5
            r = hypot(dx, dy)
            ang = atan2(dy, dx)

            if r < 0.055:
                # Center hub bore
                h = 0.15
                cr, cg, cb = 24.0, 26.0, 30.0
            elif r < 0.205:
                # Dark gunmetal anodized aluminum rotor hat + 5 lug bolts
                hat_lip = smoothstep(0.185, 0.205, r)
                h = 0.72 - 0.22 * hat_lip
                cr, cg, cb = 46.0, 49.0, 55.0
                for lx, ly in lugs:
                    ld = hypot(dx - lx, dy - ly)
                    if ld < lug_r * 1.3:
                        lt = smoothstep(lug_r * 0.7, lug_r * 1.25, ld)
                        h *= 0.45 + 0.55 * lt
                        cr *= 0.45 + 0.55 * lt
                        cg *= 0.45 + 0.55 * lt
                        cb *= 0.45 + 0.55 * lt
                        break
            elif r <= 0.482:
                # Swept cast-iron brushed friction track
                lut_i = int(r * (lut_n * 2.0)) % lut_n
                brush = brush_lut[lut_i]
                # Subtle angular variation from brake pad transfer film
                pad_var = 0.94 + 0.06 * sin(ang * 5.0 + r * 12.0)

                # Inner and outer chamfered step edges of the swept disc
                edge_in = smoothstep(0.205, 0.218, r)
                edge_out = smoothstep(0.482, 0.468, r)
                disc_mask = edge_in * edge_out

                h = 0.80 * disc_mask + brush * 0.045
                metal = (176.0 + brush * 22.0) * pad_var * (0.55 + 0.45 * disc_mask)
                cr = metal * 0.97
                cg = metal * 0.99
                cb = metal * 1.04

                # Check cross-drilled cooling holes (bounding band fast-reject)
                if 0.23 <= r <= 0.44:
                    for hx, hy in holes:
                        ddx = dx - hx
                        if -hole_bevel <= ddx <= hole_bevel:
                            ddy = dy - hy
                            if -hole_bevel <= ddy <= hole_bevel:
                                hd = hypot(ddx, ddy)
                                if hd < hole_bevel:
                                    t_hole = smoothstep(hole_r * 0.72, hole_bevel, hd)
                                    # Dark drilled bore + crisp metallic chamfer rim
                                    h *= t_hole
                                    chamfer_hl = 1.15 if (hole_r * 0.9 < hd < hole_bevel) else 1.0
                                    cr = (14.0 * (1.0 - t_hole) + cr * t_hole) * chamfer_hl
                                    cg = (15.0 * (1.0 - t_hole) + cg * t_hole) * chamfer_hl
                                    cb = (18.0 * (1.0 - t_hole) + cb * t_hole) * chamfer_hl
                                    break
            else:
                # Outer ventilated rotor fin rim
                vane = 0.5 + 0.5 * sin(ang * 36.0)
                h = 0.35 + 0.12 * vane
                cr = 48.0 + 18.0 * vane
                cg = 50.0 + 18.0 * vane
                cb = 56.0 + 18.0 * vane

            height[row + x] = h
            idx = out_row + x * 4
            diff[idx] = clamp_byte(cr)
            diff[idx + 1] = clamp_byte(cg)
            diff[idx + 2] = clamp_byte(cb)
            diff[idx + 3] = 255

    norm = heightfield_to_normal_rgba(height, size, strength=4.0, wrap=False)
    write_rgba_png(diff_path, size, size, diff)
    write_rgba_png(norm_path, size, size, norm)


def generate_windshield_crack_texture(path, size=512):
    """
    512x512 realistic laminated safety-glass radial + concentric spiderweb crack PNG.
    R = crisp white fracture lines, G = PVB laminated frost core halo,
    B = combined opacity/roughness fracture mask, A = soft alpha falloff.
    """
    crack_line = [0.0] * (size * size)
    frost_buf = [0.0] * (size * size)

    # Impact origin slightly off-center (driver-side impact point looks organic, not synthetic!)
    cx = size * 0.46
    cy = size * 0.54
    max_r = size * 0.48

    def draw_segment(x0, y0, x1, y1, width, intensity):
        dx = x1 - x0
        dy = y1 - y0
        steps = max(1, int(math.hypot(dx, dy) * 1.5))
        r_pad = int(width) + 2
        for st in range(steps + 1):
            t = st / float(steps)
            px = x0 + dx * t
            py = y0 + dy * t
            ix = int(px)
            iy = int(py)
            y_lo = max(0, iy - r_pad)
            y_hi = min(size - 1, iy + r_pad)
            x_lo = max(0, ix - r_pad)
            x_hi = min(size - 1, ix + r_pad)
            for yy in range(y_lo, y_hi + 1):
                ddy = yy - py
                row = yy * size
                for xx in range(x_lo, x_hi + 1):
                    d = math.hypot(xx - px, ddy)
                    if d < width:
                        val = intensity * (1.0 - d / width)
                        if val > crack_line[row + xx]:
                            crack_line[row + xx] = val

    # Deterministic PRNG
    s = 20260904
    def rnd():
        nonlocal s
        s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
        return ((s >> 8) & 0xFFFFFF) / 16777216.0

    # 1. Generate 34 jagged radial fracture rays radiating outward from impact bullseye
    num_rays = 34
    ray_angles = sorted([(i / float(num_rays) + (rnd() - 0.5) * 0.018) * 6.2831853 for i in range(num_rays)])
    ray_paths = []  # store (radius, x, y) along each ray so concentric rings snap cleanly!

    for idx_r, base_a in enumerate(ray_angles):
        is_major = (idx_r % 3 == 0)
        ray_len = max_r * (0.72 + 0.28 * rnd()) if is_major else max_r * (0.38 + 0.46 * rnd())
        segs = 14
        pts = [(0.0, cx, cy)]
        cur_x, cur_y = cx, cy
        cur_a = base_a
        for seg in range(1, segs + 1):
            rad = ray_len * (seg / float(segs))
            cur_a += (rnd() - 0.5) * 0.085
            nx = cx + math.cos(cur_a) * rad
            ny = cy + math.sin(cur_a) * rad
            fall = 1.0 - (seg / float(segs)) * 0.55
            w = (2.1 if is_major else 1.35) * (0.55 + 0.55 * fall)
            draw_segment(cur_x, cur_y, nx, ny, w, min(1.0, 0.95 * fall + 0.2))
            pts.append((rad, nx, ny))
            # Occasional secondary hairline fork
            if is_major and seg in (4, 8) and rnd() > 0.35:
                fa = cur_a + (0.28 if rnd() > 0.5 else -0.28)
                fx = nx + math.cos(fa) * (max_r * 0.16)
                fy = ny + math.sin(fa) * (max_r * 0.16)
                draw_segment(nx, ny, fx, fy, 1.15, 0.72)
            cur_x, cur_y = nx, ny
        ray_paths.append(pts)

    # 2. Concentric spiderweb rings snapping between adjacent radial fracture rays
    ring_radii = [
        0.045, 0.085, 0.13, 0.18, 0.235, 0.295, 0.36, 0.43, 0.51, 0.60, 0.70, 0.81
    ]
    def sample_ray_at(pts, target_r):
        if target_r > pts[-1][0]:
            return None
        for j in range(1, len(pts)):
            r0, x0, y0 = pts[j - 1]
            r1, x1, y1 = pts[j]
            if r0 <= target_r <= r1:
                t = (target_r - r0) / max(1e-6, r1 - r0)
                return (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
        return None

    for ri, rr_frac in enumerate(ring_radii):
        base_rr = rr_frac * max_r
        for i in range(num_rays):
            if ri > 4 and rnd() > 0.74:
                continue  # Organic partial outer spiderweb rings
            r_j0 = base_rr * (0.90 + 0.20 * rnd())
            r_j1 = base_rr * (0.90 + 0.20 * rnd())
            p0 = sample_ray_at(ray_paths[i], r_j0)
            p1 = sample_ray_at(ray_paths[(i + 1) % num_rays], r_j1)
            if p0 and p1:
                fade = 1.0 - rr_frac * 0.50
                w = (1.65 if ri < 5 else 1.2) * (0.7 + 0.3 * fade)
                draw_segment(p0[0], p0[1], p1[0], p1[1], w, 0.88 * fade)

    # 3. Compose RGBA with milky laminated PVB interlayer frost halo near impact bullseye
    buf = bytearray(size * size * 4)
    inv_max_r = 1.0 / max_r
    for y in range(size):
        dy = y - cy
        row = y * size
        out_row = row * 4
        for x in range(size):
            dx = x - cx
            rn = math.hypot(dx, dy) * inv_max_r
            cl = clamp01(crack_line[row + x])

            # Dense milky crushed-glass bullseye + subtle stress halo
            core_frost = smoothstep(0.32, 0.0, rn) * 0.82 + smoothstep(0.68, 0.08, rn) * 0.22
            # Soft radial boundary cut so edges never show hard UV seams
            edge_fade = smoothstep(1.04, 0.78, rn)
            line_out = clamp01(cl * edge_fade)
            frost_out = clamp01((core_frost + cl * 0.35) * edge_fade)
            combined = clamp01(max(line_out, frost_out * 0.78))

            idx = out_row + x * 4
            buf[idx] = clamp_byte(line_out * 255.0)
            buf[idx + 1] = clamp_byte(frost_out * 255.0)
            buf[idx + 2] = clamp_byte(combined * 255.0)
            buf[idx + 3] = clamp_byte(combined * 255.0)

    write_rgba_png(path, size, size, buf)


def generate_asphalt_macro_wear_texture(path, size=512):
    """
    512x512 seamlessly tileable multi-scale asphalt macro weathering texture.
    R = large-scale albedo weathering patches (eliminates tiling repetition)
    G = roughness modulation (polished wheel-track sheen vs rough aggregate)
    B = dark bitumen tar-seal crack veins
    """
    g8 = make_periodic_value_noise_grid(8, 101)
    g16 = make_periodic_value_noise_grid(16, 202)
    g32 = make_periodic_value_noise_grid(32, 303)
    g64 = make_periodic_value_noise_grid(64, 404)

    buf = bytearray(size * size * 4)
    inv_size = 1.0 / size

    for y in range(size):
        v = y * inv_size
        out_row = y * size * 4
        for x in range(size):
            u = x * inv_size
            n1 = sample_periodic_grid(g8, 8, u, v)
            n2 = sample_periodic_grid(g16, 16, u, v)
            n3 = sample_periodic_grid(g32, 32, u, v)
            n4 = sample_periodic_grid(g64, 64, u, v)

            # Multi-scale organic weathering patches
            macro_albedo = clamp01(0.50 * n1 + 0.28 * n2 + 0.14 * n3 + 0.08 * n4)

            # Roughness variation (slightly offset phase so shiny bitumen patches don't match 1:1)
            r1 = sample_periodic_grid(g8, 8, (u + 0.37) % 1.0, (v + 0.61) % 1.0)
            r2 = sample_periodic_grid(g32, 32, (u + 0.19) % 1.0, (v + 0.83) % 1.0)
            macro_rough = clamp01(0.62 * r1 + 0.38 * r2)

            # Sparse ridged-noise bitumen tar-seal snake cracks
            ridge_src = sample_periodic_grid(g16, 16, (u + 0.11 * n2) % 1.0, (v + 0.11 * n3) % 1.0)
            dist_from_mid = abs(ridge_src - 0.5)
            tar_vein = smoothstep(0.022, 0.003, dist_from_mid) * smoothstep(0.35, 0.68, n1)

            idx = out_row + x * 4
            buf[idx] = clamp_byte(macro_albedo * 255.0)
            buf[idx + 1] = clamp_byte(macro_rough * 255.0)
            buf[idx + 2] = clamp_byte(tar_vein * 255.0)
            buf[idx + 3] = 255

    write_rgba_png(path, size, size, buf)


def generate_water_ripple_normal(path, size=256):
    """
    256x256 seamlessly tileable capillary water ripple tangent normal map
    for dual-panner reflection animation on M_WetSurface_Master.
    """
    height = [0.0] * (size * size)
    inv_size = 1.0 / size
    sin = math.sin
    cos = math.cos
    two_pi = 2.0 * math.pi

    # Integer wave-vector harmonics guarantee 100% seamless periodic tiling!
    waves = (
        (2.0, 1.0, 0.32, 0.4),
        (-1.0, 3.0, 0.26, 1.7),
        (3.0, -2.0, 0.18, 2.9),
        (5.0, 2.0, 0.12, 0.8),
        (-4.0, 5.0, 0.09, 4.1),
        (7.0, -4.0, 0.06, 2.2),
        (-6.0, -7.0, 0.045, 5.0),
    )

    for y in range(size):
        v = y * inv_size * two_pi
        row = y * size
        for x in range(size):
            u = x * inv_size * two_pi
            h = 0.0
            for kx, ky, amp, ph in waves:
                h += amp * sin(kx * u + ky * v + ph)
            # Subtle crossed swell
            h += 0.08 * cos(4.0 * u - 3.0 * v + 1.1)
            height[row + x] = h

    norm = heightfield_to_normal_rgba(height, size, strength=1.8, wrap=True)
    write_rgba_png(path, size, size, norm)


def generate_honeycomb_brushed_normal(path, size=256):
    """
    256x256 seamlessly tileable corrugated aluminum foil + directional brushed grain normal map
    for UN R94 deformable honeycomb barrier (M_Honeycomb_Master).
    """
    height = [0.0] * (size * size)
    inv_size = 1.0 / size
    two_pi = 2.0 * math.pi
    sin = math.sin
    cos = math.cos
    g32 = make_periodic_value_noise_grid(32, 888)

    for y in range(size):
        v = y * inv_size
        row = y * size
        # Fine horizontal brushed aluminum streaks
        streak = sin(v * two_pi * 48.0) * 0.08 + sin(v * two_pi * 19.0 + 1.3) * 0.06
        for x in range(size):
            u = x * inv_size
            # Hexagonal-inspired foil corrugation ribs + crinkled foil facets
            hx = u * 16.0
            hy = v * 16.0
            rib1 = abs(sin((hx + hy * 0.5) * math.pi))
            rib2 = abs(sin((hx - hy * 0.5) * math.pi))
            foil_cell = min(rib1, rib2)
            crinkle = sample_periodic_grid(g32, 32, u, v)
            height[row + x] = foil_cell * 0.55 + streak + crinkle * 0.18

    norm = heightfield_to_normal_rgba(height, size, strength=2.2, wrap=True)
    write_rgba_png(path, size, size, norm)


def generate_all_textures(report):
    """Generate all procedural AAA PNG textures to disk and return metadata map."""
    specs = {}

    def run_gen(label, fn, *args):
        try:
            fn(*args)
            report["generated_pngs"].append(label)
        except Exception as exc:
            report["errors"].append(f"PNG generation {label} failed: {exc}")

    p_flake = os.path.join(TEX_OUT_DIR, "T_CarPaint_FlakeNormal.png")
    run_gen("T_CarPaint_FlakeNormal", generate_car_paint_flake_normal, p_flake, 512)
    specs["T_CarPaint_FlakeNormal"] = {"path": p_flake, "kind": "normal", "wrap": True}

    p_cf_d = os.path.join(TEX_OUT_DIR, "T_CarbonFiber_Diffuse.png")
    p_cf_n = os.path.join(TEX_OUT_DIR, "T_CarbonFiber_Normal.png")
    run_gen("T_CarbonFiber_Diffuse+Normal", generate_carbon_fiber_textures, p_cf_d, p_cf_n, 256)
    specs["T_CarbonFiber_Diffuse"] = {"path": p_cf_d, "kind": "color", "wrap": True}
    specs["T_CarbonFiber_Normal"] = {"path": p_cf_n, "kind": "normal", "wrap": True}

    p_tire_d = os.path.join(TEX_OUT_DIR, "T_TireTread_Diffuse.png")
    p_tire_n = os.path.join(TEX_OUT_DIR, "T_TireTread_Normal.png")
    run_gen("T_TireTread_Diffuse+Normal", generate_tire_tread_textures, p_tire_d, p_tire_n, 512)
    specs["T_TireTread_Diffuse"] = {"path": p_tire_d, "kind": "color", "wrap": True}
    specs["T_TireTread_Normal"] = {"path": p_tire_n, "kind": "normal", "wrap": True}

    p_rot_d = os.path.join(TEX_OUT_DIR, "T_BrakeRotor_Diffuse.png")
    p_rot_n = os.path.join(TEX_OUT_DIR, "T_BrakeRotor_Normal.png")
    run_gen("T_BrakeRotor_Diffuse+Normal", generate_brake_rotor_textures, p_rot_d, p_rot_n, 512)
    specs["T_BrakeRotor_Diffuse"] = {"path": p_rot_d, "kind": "color", "wrap": False}
    specs["T_BrakeRotor_Normal"] = {"path": p_rot_n, "kind": "normal", "wrap": False}

    p_crack = os.path.join(TEX_OUT_DIR, "T_VFX_WindshieldCrack.png")
    run_gen("T_VFX_WindshieldCrack", generate_windshield_crack_texture, p_crack, 512)
    specs["T_VFX_WindshieldCrack"] = {"path": p_crack, "kind": "linear", "wrap": False}

    p_wear = os.path.join(TEX_OUT_DIR, "T_Asphalt_MacroWear.png")
    run_gen("T_Asphalt_MacroWear", generate_asphalt_macro_wear_texture, p_wear, 512)
    specs["T_Asphalt_MacroWear"] = {"path": p_wear, "kind": "linear", "wrap": True}

    p_rip = os.path.join(TEX_OUT_DIR, "T_Water_RippleNormal.png")
    run_gen("T_Water_RippleNormal", generate_water_ripple_normal, p_rip, 256)
    specs["T_Water_RippleNormal"] = {"path": p_rip, "kind": "normal", "wrap": True}

    p_hc = os.path.join(TEX_OUT_DIR, "T_Honeycomb_BrushedNormal.png")
    run_gen("T_Honeycomb_BrushedNormal", generate_honeycomb_brushed_normal, p_hc, 256)
    specs["T_Honeycomb_BrushedNormal"] = {"path": p_hc, "kind": "normal", "wrap": True}

    return specs


# ===========================================================================
# UE 5.8 Crash-Proof Property & Material Graph Helpers
# ===========================================================================

def safe_set_prop(obj, prop_name, value, report=None, ctx=""):
    try:
        obj.set_editor_property(prop_name, value)
        return True
    except Exception as exc:
        if report is not None:
            report["skipped"].append(f"{ctx}.{prop_name}: {exc}")
        return False


def get_enum_member(enum_cls, candidate_names, report=None, ctx=""):
    for name in candidate_names:
        val = getattr(enum_cls, name, None)
        if val is not None:
            return val
    if report is not None:
        report["skipped"].append(f"{ctx}: none of {candidate_names} found on {enum_cls}")
    return None


def configure_texture_sampler(sample_node, tex, force_normal=False, report=None, ctx=""):
    sample_node.set_editor_property("texture", tex)
    try:
        cs = tex.get_editor_property("compression_settings")
        is_srgb = tex.get_editor_property("srgb")
        tc_norm = getattr(unreal.TextureCompressionSettings, "TC_NORMALMAP", None)
        if force_normal or (tc_norm is not None and cs == tc_norm):
            stype = unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL
        elif not is_srgb:
            stype = unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR
        else:
            stype = unreal.MaterialSamplerType.SAMPLERTYPE_COLOR
        sample_node.set_editor_property("sampler_type", stype)
    except Exception as exc:
        if report is not None:
            report["skipped"].append(f"{ctx}.sampler_type: {exc}")


def connect_normal_blend_with_flat(mel, mat, normal_node, strength_expr_or_const, x, y):
    """Lerp between flat tangent normal (0,0,1) and normal_node, then normalize."""
    flat_n = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, x - 180, y - 60)
    flat_n.set_editor_property("constant", unreal.LinearColor(0.0, 0.0, 1.0, 1.0))

    lerp_n = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, x, y)
    mel.connect_material_expressions(flat_n, "", lerp_n, "A")
    mel.connect_material_expressions(normal_node, "", lerp_n, "B")
    if isinstance(strength_expr_or_const, (int, float)):
        lerp_n.set_editor_property("const_alpha", float(strength_expr_or_const))
    else:
        mel.connect_material_expressions(strength_expr_or_const, "", lerp_n, "Alpha")

    norm_n = mel.create_material_expression(mat, unreal.MaterialExpressionNormalize, x + 160, y)
    mel.connect_material_expressions(lerp_n, "", norm_n, "")
    return norm_n


def wire_clearcoat_bottom_normal(mel, mat, normal_expr, x, y, report, ctx):
    """Connect dual-normal ClearCoat bottom-coat normal if UE 5.8 exposes the expression."""
    cc_cls = getattr(unreal, "MaterialExpressionClearCoatNormalCustomOutput", None)
    if cc_cls is None:
        report["skipped"].append(f"{ctx}: MaterialExpressionClearCoatNormalCustomOutput unavailable")
        return False
    try:
        cc_out = mel.create_material_expression(mat, cc_cls, x, y)
        mel.connect_material_expressions(normal_expr, "", cc_out, "")
        return True
    except Exception as exc:
        report["skipped"].append(f"{ctx}.ClearCoatBottomNormal: {exc}")
        return False


# ===========================================================================
# Main UE 5.8 AAA Upgrade Pipeline
# ===========================================================================

def run_ue5_upgrade(report):
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    eal = unreal.EditorAssetLibrary
    mel = unreal.MaterialEditingLibrary

    # -----------------------------------------------------------------------
    # 1. Generate & Import Procedural AAA PBR Textures into /Game/Textures/AAA
    # -----------------------------------------------------------------------
    tex_specs = generate_all_textures(report)
    import_tasks = []
    for name, info in tex_specs.items():
        if not os.path.exists(info["path"]):
            continue
        task = unreal.AssetImportTask()
        task.filename = info["path"]
        task.destination_path = AAA_TEX_PKG
        task.destination_name = name
        task.replace_existing = True
        task.automated = True
        task.save = True
        import_tasks.append(task)

    if import_tasks:
        asset_tools.import_asset_tasks(import_tasks)

    tex = {}
    ta_wrap = getattr(unreal.TextureAddress, "TA_WRAP", None)
    ta_clamp = getattr(unreal.TextureAddress, "TA_CLAMP", None)
    tc_normal = getattr(unreal.TextureCompressionSettings, "TC_NORMALMAP", None)
    tc_default = getattr(unreal.TextureCompressionSettings, "TC_DEFAULT", None)

    for name, info in tex_specs.items():
        asset_path = f"{AAA_TEX_PKG}/{name}"
        t = eal.load_asset(asset_path)
        if not t:
            report["errors"].append(f"Failed to load imported texture {asset_path}")
            continue
        kind = info["kind"]
        if kind == "normal":
            if tc_normal is not None:
                safe_set_prop(t, "compression_settings", tc_normal, report, name)
            safe_set_prop(t, "srgb", False, report, name)
        elif kind == "linear":
            if tc_default is not None:
                safe_set_prop(t, "compression_settings", tc_default, report, name)
            safe_set_prop(t, "srgb", False, report, name)
        else:
            safe_set_prop(t, "srgb", True, report, name)

        addr = ta_wrap if info.get("wrap", True) else ta_clamp
        if addr is not None:
            safe_set_prop(t, "address_x", addr, report, name)
            safe_set_prop(t, "address_y", addr, report, name)

        try:
            t.update_resource()
        except Exception:
            pass
        eal.save_loaded_asset(t)
        tex[name] = t
        report["textures"].append(asset_path)

    # Dynamic MaterialProperty lookups (crash-proof across UE 5.x revisions)
    MP_BASE_COLOR = unreal.MaterialProperty.MP_BASE_COLOR
    MP_METALLIC = unreal.MaterialProperty.MP_METALLIC
    MP_SPECULAR = unreal.MaterialProperty.MP_SPECULAR
    MP_ROUGHNESS = unreal.MaterialProperty.MP_ROUGHNESS
    MP_NORMAL = unreal.MaterialProperty.MP_NORMAL
    MP_OPACITY = unreal.MaterialProperty.MP_OPACITY
    MP_EMISSIVE = unreal.MaterialProperty.MP_EMISSIVE_COLOR
    MP_CLEAR_COAT = get_enum_member(unreal.MaterialProperty, ["MP_CUSTOM_DATA0"], report, "MP_CLEAR_COAT")
    MP_CLEAR_COAT_ROUGH = get_enum_member(unreal.MaterialProperty, ["MP_CUSTOM_DATA1"], report, "MP_CLEAR_COAT_ROUGH")
    MP_ANISOTROPY = get_enum_member(unreal.MaterialProperty, ["MP_ANISOTROPY"], report, "MP_ANISOTROPY")
    MSM_CLEAR_COAT = get_enum_member(unreal.MaterialShadingModel, ["MSM_CLEAR_COAT"], report, "MSM_CLEAR_COAT")

    def get_or_create_mat(name):
        full_path = f"{MAT_PKG}/{name}"
        if eal.does_asset_exist(full_path):
            mat = eal.load_asset(full_path)
            mel.delete_all_material_expressions(mat)
        else:
            mat = asset_tools.create_asset(name, MAT_PKG, unreal.Material, unreal.MaterialFactoryNew())
        return mat, full_path

    def finalize_mat(mat, full_path):
        mel.recompile_material(mat)
        eal.save_loaded_asset(mat)
        report["materials"].append(full_path)

    # -----------------------------------------------------------------------
    # 2. M_CarPaint_Master (Dual-Lobe ClearCoat BMW M3 GTS Fire Orange + Stage 7 Damage!)
    #    VertexColor: R = aDamage, G = aScrape, B = aFold * 0.5 + 0.5
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_CarPaint_Master")
        safe_set_prop(mat, "two_sided", True, report, "M_CarPaint_Master")
        if MSM_CLEAR_COAT is not None:
            safe_set_prop(mat, "shading_model", MSM_CLEAR_COAT, report, "M_CarPaint_Master")

        def add(cls, x, y):
            return mel.create_material_expression(mat, cls, x, y)

        base_param = add(unreal.MaterialExpressionVectorParameter, -1200, -340)
        base_param.set_editor_property("parameter_name", "BaseColor")
        base_param.set_editor_property("default_value", unreal.LinearColor(0.95, 0.20, 0.015, 1.0))

        vc = add(unreal.MaterialExpressionVertexColor, -1200, 40)

        # Decode signed crease vFold = B * 2.0 - 1.0
        fold_mul2 = add(unreal.MaterialExpressionMultiply, -980, 120)
        fold_mul2.set_editor_property("const_b", 2.0)
        mel.connect_material_expressions(vc, "B", fold_mul2, "A")

        fold_signed = add(unreal.MaterialExpressionSubtract, -820, 120)
        fold_signed.set_editor_property("const_b", 1.0)
        mel.connect_material_expressions(fold_mul2, "", fold_signed, "A")

        # Valley darkening: (1 - 0.26 * aDamage) * (1 - 0.42 * saturate(-vFold))
        neg_fold = add(unreal.MaterialExpressionMultiply, -640, 40)
        neg_fold.set_editor_property("const_b", -1.0)
        mel.connect_material_expressions(fold_signed, "", neg_fold, "A")

        valley_sat = add(unreal.MaterialExpressionSaturate, -480, 40)
        mel.connect_material_expressions(neg_fold, "", valley_sat, "")

        valley_scale = add(unreal.MaterialExpressionMultiply, -340, 40)
        valley_scale.set_editor_property("const_b", 0.42)
        mel.connect_material_expressions(valley_sat, "", valley_scale, "A")

        valley_keep = add(unreal.MaterialExpressionOneMinus, -200, 40)
        mel.connect_material_expressions(valley_scale, "", valley_keep, "")

        dmg_scale = add(unreal.MaterialExpressionMultiply, -640, -100)
        dmg_scale.set_editor_property("const_b", 0.26)
        mel.connect_material_expressions(vc, "R", dmg_scale, "A")

        dmg_keep = add(unreal.MaterialExpressionOneMinus, -460, -100)
        mel.connect_material_expressions(dmg_scale, "", dmg_keep, "")

        paint_atten = add(unreal.MaterialExpressionMultiply, -200, -140)
        mel.connect_material_expressions(dmg_keep, "", paint_atten, "A")
        mel.connect_material_expressions(valley_keep, "", paint_atten, "B")

        shaded_paint = add(unreal.MaterialExpressionMultiply, -40, -260)
        mel.connect_material_expressions(base_param, "", shaded_paint, "A")
        mel.connect_material_expressions(paint_atten, "", shaded_paint, "B")

        # Crest primer/bare-steel chipping: saturate((vFold - 0.35) * 1.695)
        crest_sub = add(unreal.MaterialExpressionSubtract, -640, 220)
        crest_sub.set_editor_property("const_b", 0.35)
        mel.connect_material_expressions(fold_signed, "", crest_sub, "A")

        crest_div = add(unreal.MaterialExpressionMultiply, -480, 220)
        crest_div.set_editor_property("const_b", 1.695)
        mel.connect_material_expressions(crest_sub, "", crest_div, "A")

        crest_chip = add(unreal.MaterialExpressionSaturate, -320, 220)
        mel.connect_material_expressions(crest_div, "", crest_chip, "")

        primer_col = add(unreal.MaterialExpressionConstant3Vector, -200, -400)
        primer_col.set_editor_property("constant", unreal.LinearColor(0.24, 0.25, 0.27, 1.0))

        paint_with_chip = add(unreal.MaterialExpressionLinearInterpolate, 120, -260)
        mel.connect_material_expressions(shaded_paint, "", paint_with_chip, "A")
        mel.connect_material_expressions(primer_col, "", paint_with_chip, "B")
        mel.connect_material_expressions(crest_chip, "", paint_with_chip, "Alpha")

        # Exposed brushed bare steel: max(aScrape, crest_chip * 0.55)
        steel_col = add(unreal.MaterialExpressionConstant3Vector, 40, -420)
        steel_col.set_editor_property("constant", unreal.LinearColor(0.64, 0.67, 0.72, 1.0))

        chip_half = add(unreal.MaterialExpressionMultiply, -180, 280)
        chip_half.set_editor_property("const_b", 0.55)
        mel.connect_material_expressions(crest_chip, "", chip_half, "A")

        scrape_alpha = add(unreal.MaterialExpressionMax, -20, 220)
        mel.connect_material_expressions(vc, "G", scrape_alpha, "A")
        mel.connect_material_expressions(chip_half, "", scrape_alpha, "B")

        front_col = add(unreal.MaterialExpressionLinearInterpolate, 300, -260)
        mel.connect_material_expressions(paint_with_chip, "", front_col, "A")
        mel.connect_material_expressions(steel_col, "", front_col, "B")
        mel.connect_material_expressions(scrape_alpha, "", front_col, "Alpha")

        # TwoSidedSign dark primer underside (< 0 -> dark primer 0.07, 0.08, 0.10)
        two_sided = add(unreal.MaterialExpressionTwoSidedSign, 180, -40)
        is_front = add(unreal.MaterialExpressionSaturate, 340, -40)
        mel.connect_material_expressions(two_sided, "", is_front, "")

        underside_col = add(unreal.MaterialExpressionConstant3Vector, 300, -440)
        underside_col.set_editor_property("constant", unreal.LinearColor(0.07, 0.08, 0.10, 1.0))

        final_col = add(unreal.MaterialExpressionLinearInterpolate, 540, -260)
        mel.connect_material_expressions(underside_col, "", final_col, "A")
        mel.connect_material_expressions(front_col, "", final_col, "B")
        mel.connect_material_expressions(is_front, "", final_col, "Alpha")
        mel.connect_material_property(final_col, "", MP_BASE_COLOR)

        # Metallic: 0.42 metallic Fire Orange basecoat -> 0.96 brushed steel, 0.12 underside
        front_met = add(unreal.MaterialExpressionLinearInterpolate, 300, 100)
        front_met.set_editor_property("const_a", 0.42)
        front_met.set_editor_property("const_b", 0.96)
        mel.connect_material_expressions(scrape_alpha, "", front_met, "Alpha")

        final_met = add(unreal.MaterialExpressionLinearInterpolate, 540, 100)
        final_met.set_editor_property("const_a", 0.12)
        mel.connect_material_expressions(front_met, "", final_met, "B")
        mel.connect_material_expressions(is_front, "", final_met, "Alpha")
        mel.connect_material_property(final_met, "", MP_METALLIC)

        # Basecoat Roughness under ClearCoat: 0.16 rich metallic glow -> 0.48 scuffed steel, 0.84 underside
        front_rough = add(unreal.MaterialExpressionLinearInterpolate, 300, 240)
        front_rough.set_editor_property("const_a", 0.16)
        front_rough.set_editor_property("const_b", 0.48)
        mel.connect_material_expressions(scrape_alpha, "", front_rough, "Alpha")

        final_rough = add(unreal.MaterialExpressionLinearInterpolate, 540, 240)
        final_rough.set_editor_property("const_a", 0.84)
        mel.connect_material_expressions(front_rough, "", final_rough, "B")
        mel.connect_material_expressions(is_front, "", final_rough, "Alpha")
        mel.connect_material_property(final_rough, "", MP_ROUGHNESS)

        spec = add(unreal.MaterialExpressionConstant, 540, 360)
        spec.set_editor_property("r", 0.95)
        mel.connect_material_property(spec, "", MP_SPECULAR)

        # Intact paint mask: (1 - scrape_alpha) * is_front -> ClearCoat = 1.0 intact -> 0.0 scraped/chipped/underside!
        intact_front = add(unreal.MaterialExpressionOneMinus, 200, 460)
        mel.connect_material_expressions(scrape_alpha, "", intact_front, "")

        intact_mask = add(unreal.MaterialExpressionMultiply, 380, 460)
        mel.connect_material_expressions(intact_front, "", intact_mask, "A")
        mel.connect_material_expressions(is_front, "", intact_mask, "B")

        if MP_CLEAR_COAT is not None:
            mel.connect_material_property(intact_mask, "", MP_CLEAR_COAT)

        if MP_CLEAR_COAT_ROUGH is not None:
            # Ultra-glossy showroom lacquer (0.035) scuffing gently on damaged areas (0.42)
            cc_rough = add(unreal.MaterialExpressionLinearInterpolate, 540, 560)
            cc_rough.set_editor_property("const_a", 0.035)
            cc_rough.set_editor_property("const_b", 0.42)
            mel.connect_material_expressions(vc, "R", cc_rough, "Alpha")
            mel.connect_material_property(cc_rough, "", MP_CLEAR_COAT_ROUGH)

        # Fine metallic flake normal on intact paint (dual-normal ClearCoat bottom coat + ultra-subtle topcoat)
        flake_tex = tex.get("T_CarPaint_FlakeNormal")
        if flake_tex:
            uv_flk = add(unreal.MaterialExpressionTextureCoordinate, -420, 680)
            safe_set_prop(uv_flk, "u_tiling", 14.0, report, "M_CarPaint_Master.uv_flk")
            safe_set_prop(uv_flk, "v_tiling", 14.0, report, "M_CarPaint_Master.uv_flk")

            s_flk = add(unreal.MaterialExpressionTextureSample, -220, 680)
            configure_texture_sampler(s_flk, flake_tex, force_normal=True, report=report, ctx="M_CarPaint_Master")
            mel.connect_material_expressions(uv_flk, "", s_flk, "UVs")

            # Bottom metallic flake strength: 0.24 on intact paint -> 0.0 on bare steel / underside
            flk_str_bottom = add(unreal.MaterialExpressionMultiply, 140, 620)
            flk_str_bottom.set_editor_property("const_b", 0.24)
            mel.connect_material_expressions(intact_mask, "", flk_str_bottom, "A")
            bottom_norm = connect_normal_blend_with_flat(mel, mat, s_flk, flk_str_bottom, 340, 740)
            has_dual_normal = wire_clearcoat_bottom_normal(
                mel, mat, bottom_norm, 600, 740, report, "M_CarPaint_Master"
            )

            # Top clearcoat normal: whisper-subtle 0.045 automotive lacquer depth (0.14 if single-normal fallback)
            flk_str_top = add(unreal.MaterialExpressionMultiply, 140, 820)
            flk_str_top.set_editor_property("const_b", 0.045 if has_dual_normal else 0.14)
            mel.connect_material_expressions(intact_mask, "", flk_str_top, "A")
            top_norm = connect_normal_blend_with_flat(mel, mat, s_flk, flk_str_top, 340, 900)
            mel.connect_material_property(top_norm, "", MP_NORMAL)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_CarPaint_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 3. M_CarbonFiber_Master (ClearCoat Glossy 2x2 Twill Carbon Fiber)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_CarbonFiber_Master")
        if MSM_CLEAR_COAT is not None:
            safe_set_prop(mat, "shading_model", MSM_CLEAR_COAT, report, "M_CarbonFiber_Master")

        uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -640, 0)
        safe_set_prop(uv, "u_tiling", 10.0, report, "M_CarbonFiber_Master.uv")
        safe_set_prop(uv, "v_tiling", 10.0, report, "M_CarbonFiber_Master.uv")

        cf_diff = tex.get("T_CarbonFiber_Diffuse")
        cf_norm = tex.get("T_CarbonFiber_Normal")

        if cf_diff:
            s_d = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -340, -140)
            configure_texture_sampler(s_d, cf_diff, report=report, ctx="M_CarbonFiber_Master.diff")
            mel.connect_material_expressions(uv, "", s_d, "UVs")
            mel.connect_material_property(s_d, "RGB", MP_BASE_COLOR)

        if cf_norm:
            s_n = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -340, 120)
            configure_texture_sampler(s_n, cf_norm, force_normal=True, report=report, ctx="M_CarbonFiber_Master.norm")
            mel.connect_material_expressions(uv, "", s_n, "UVs")
            # Under-resin carbon fiber weave normal goes into ClearCoat bottom normal; smooth glossy resin on top!
            has_dual = wire_clearcoat_bottom_normal(mel, mat, s_n, 40, 260, report, "M_CarbonFiber_Master")
            top_n = connect_normal_blend_with_flat(mel, mat, s_n, 0.14 if has_dual else 0.72, -40, 100)
            mel.connect_material_property(top_n, "", MP_NORMAL)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, -20)
        c_met.set_editor_property("r", 0.20)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 40)
        c_rgh.set_editor_property("r", 0.24)
        mel.connect_material_property(c_rgh, "", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 100)
        c_spc.set_editor_property("r", 0.88)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        if MP_CLEAR_COAT is not None:
            c_cc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 180)
            c_cc.set_editor_property("r", 1.0)
            mel.connect_material_property(c_cc, "", MP_CLEAR_COAT)
        if MP_CLEAR_COAT_ROUGH is not None:
            c_ccr = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 240)
            c_ccr.set_editor_property("r", 0.045)
            mel.connect_material_property(c_ccr, "", MP_CLEAR_COAT_ROUGH)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_CarbonFiber_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 4. M_Tire_Master (Michelin Pilot Sport Cup Rubber + Tread & Sidewall)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_Tire_Master")
        uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -640, 0)

        tire_d = tex.get("T_TireTread_Diffuse")
        tire_n = tex.get("T_TireTread_Normal")

        if tire_d:
            s_d = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -340, -120)
            configure_texture_sampler(s_d, tire_d, report=report, ctx="M_Tire_Master.diff")
            mel.connect_material_expressions(uv, "", s_d, "UVs")
            mel.connect_material_property(s_d, "RGB", MP_BASE_COLOR)

            # Derive vulcanized rubber roughness: matte dusty grooves (0.93) -> scrubbed semi-slick blocks (0.72)
            r_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -60, 40)
            r_lerp.set_editor_property("const_a", 0.93)
            r_lerp.set_editor_property("const_b", 0.72)
            r_scale = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -200, 60)
            r_scale.set_editor_property("const_b", 4.5)
            mel.connect_material_expressions(s_d, "G", r_scale, "A")
            r_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -140, 60)
            mel.connect_material_expressions(r_scale, "", r_sat, "")
            mel.connect_material_expressions(r_sat, "", r_lerp, "Alpha")
            mel.connect_material_property(r_lerp, "", MP_ROUGHNESS)

        if tire_n:
            s_n = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -340, 180)
            configure_texture_sampler(s_n, tire_n, force_normal=True, report=report, ctx="M_Tire_Master.norm")
            mel.connect_material_expressions(uv, "", s_n, "UVs")
            mel.connect_material_property(s_n, "", MP_NORMAL)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, -20)
        c_met.set_editor_property("r", 0.02)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 120)
        c_spc.set_editor_property("r", 0.36)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_Tire_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 5. M_BrakeRotor_Master (Cross-Drilled Brushed Steel + BrakeHeat Thermal Glow!)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_BrakeRotor_Master")
        uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -760, 0)

        rot_d = tex.get("T_BrakeRotor_Diffuse")
        rot_n = tex.get("T_BrakeRotor_Normal")

        heat_param = mel.create_material_expression(mat, unreal.MaterialExpressionScalarParameter, -640, 340)
        heat_param.set_editor_property("parameter_name", "BrakeHeat")
        heat_param.set_editor_property("default_value", 0.0)

        heat_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, -460, 340)
        mel.connect_material_expressions(heat_param, "", heat_sat, "")

        # Quadratic thermal ramp: subtle dark cherry at moderate braking -> vivid HDR cherry-orange on hard panic stop!
        heat_sq = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -320, 340)
        mel.connect_material_expressions(heat_sat, "", heat_sq, "A")
        mel.connect_material_expressions(heat_sat, "", heat_sq, "B")

        glow_col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -360, 460)
        glow_col.set_editor_property("constant", unreal.LinearColor(5.5, 0.72, 0.06, 1.0))

        if rot_d:
            s_d = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, -140)
            configure_texture_sampler(s_d, rot_d, report=report, ctx="M_BrakeRotor_Master.diff")
            mel.connect_material_expressions(uv, "", s_d, "UVs")
            mel.connect_material_property(s_d, "RGB", MP_BASE_COLOR)

            # Mask swept steel friction ring (bright in Diffuse.R) vs dark anodized hat & drilled holes
            ring_sub = mel.create_material_expression(mat, unreal.MaterialExpressionSubtract, -280, 120)
            ring_sub.set_editor_property("const_b", 0.28)
            mel.connect_material_expressions(s_d, "R", ring_sub, "A")
            ring_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 120)
            ring_mul.set_editor_property("const_b", 2.8)
            mel.connect_material_expressions(ring_sub, "", ring_mul, "A")
            ring_mask = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, 0, 120)
            mel.connect_material_expressions(ring_mul, "", ring_mask, "")

            # Roughness: 0.56 dark hat -> 0.22 brushed machined rotor ring
            r_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 160, 60)
            r_lerp.set_editor_property("const_a", 0.56)
            r_lerp.set_editor_property("const_b", 0.22)
            mel.connect_material_expressions(ring_mask, "", r_lerp, "Alpha")
            mel.connect_material_property(r_lerp, "", MP_ROUGHNESS)

            # Emissive = glow_col * heat_sq * ring_mask
            heat_masked = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -120, 340)
            mel.connect_material_expressions(heat_sq, "", heat_masked, "A")
            mel.connect_material_expressions(ring_mask, "", heat_masked, "B")

            emissive_out = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 120, 380)
            mel.connect_material_expressions(glow_col, "", emissive_out, "A")
            mel.connect_material_expressions(heat_masked, "", emissive_out, "B")
            mel.connect_material_property(emissive_out, "", MP_EMISSIVE)
        else:
            emissive_out = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 0, 380)
            mel.connect_material_expressions(glow_col, "", emissive_out, "A")
            mel.connect_material_expressions(heat_sq, "", emissive_out, "B")
            mel.connect_material_property(emissive_out, "", MP_EMISSIVE)

        if rot_n:
            s_n = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -480, 140)
            configure_texture_sampler(s_n, rot_n, force_normal=True, report=report, ctx="M_BrakeRotor_Master.norm")
            mel.connect_material_expressions(uv, "", s_n, "UVs")
            mel.connect_material_property(s_n, "", MP_NORMAL)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, 160, -40)
        c_met.set_editor_property("r", 0.92)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, 160, 160)
        c_spc.set_editor_property("r", 0.90)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_BrakeRotor_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 6. M_Caliper_Master (ClearCoat Glossy BMW M Red rgb(0.82, 0.04, 0.03))
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_Caliper_Master")
        if MSM_CLEAR_COAT is not None:
            safe_set_prop(mat, "shading_model", MSM_CLEAR_COAT, report, "M_Caliper_Master")

        col_p = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -320, -140)
        col_p.set_editor_property("parameter_name", "BaseColor")
        col_p.set_editor_property("default_value", unreal.LinearColor(0.82, 0.04, 0.03, 1.0))
        mel.connect_material_property(col_p, "", MP_BASE_COLOR)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -180, -20)
        c_met.set_editor_property("r", 0.42)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -180, 60)
        c_rgh.set_editor_property("r", 0.18)
        mel.connect_material_property(c_rgh, "", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -180, 140)
        c_spc.set_editor_property("r", 0.92)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        if MP_CLEAR_COAT is not None:
            c_cc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -180, 220)
            c_cc.set_editor_property("r", 1.0)
            mel.connect_material_property(c_cc, "", MP_CLEAR_COAT)
        if MP_CLEAR_COAT_ROUGH is not None:
            c_ccr = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -180, 300)
            c_ccr.set_editor_property("r", 0.055)
            mel.connect_material_property(c_ccr, "", MP_CLEAR_COAT_ROUGH)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_Caliper_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 7. M_CarGlass_Master (Lumen Surface Translucency Reflections + Fresnel + Spiderweb Crack)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_CarGlass_Master")
        safe_set_prop(mat, "blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT, report, "M_CarGlass_Master")
        safe_set_prop(mat, "two_sided", True, report, "M_CarGlass_Master")

        tlm = get_enum_member(
            unreal.TranslucencyLightingMode,
            ["TLM_SURFACE_PER_PIXEL_LIGHTING", "TLM_SURFACE"],
            report,
            "M_CarGlass_Master.translucency_lighting_mode",
        )
        if tlm is not None:
            safe_set_prop(mat, "translucency_lighting_mode", tlm, report, "M_CarGlass_Master")

        def add(cls, x, y):
            return mel.create_material_expression(mat, cls, x, y)

        glass_col = add(unreal.MaterialExpressionVectorParameter, -780, -260)
        glass_col.set_editor_property("parameter_name", "BaseColor")
        glass_col.set_editor_property("default_value", unreal.LinearColor(0.04, 0.07, 0.11, 1.0))

        fracture = add(unreal.MaterialExpressionScalarParameter, -780, 80)
        fracture.set_editor_property("parameter_name", "Fracture")
        fracture.set_editor_property("default_value", 0.0)

        fresnel = add(unreal.MaterialExpressionFresnel, -520, 260)
        safe_set_prop(fresnel, "exponent", 4.2, report, "M_CarGlass_Master.fresnel")
        safe_set_prop(fresnel, "base_reflect_fraction", 0.08, report, "M_CarGlass_Master.fresnel")

        crack_tex = tex.get("T_VFX_WindshieldCrack")
        if crack_tex:
            s_crack = add(unreal.MaterialExpressionTextureSample, -780, -60)
            configure_texture_sampler(s_crack, crack_tex, report=report, ctx="M_CarGlass_Master.crack")

            crack_mul = add(unreal.MaterialExpressionMultiply, -480, -40)
            mel.connect_material_expressions(s_crack, "B", crack_mul, "A")
            mel.connect_material_expressions(fracture, "", crack_mul, "B")

            crack_boost = add(unreal.MaterialExpressionMultiply, -340, -40)
            crack_boost.set_editor_property("const_b", 1.35)
            mel.connect_material_expressions(crack_mul, "", crack_boost, "A")

            crack_mask = add(unreal.MaterialExpressionSaturate, -200, -40)
            mel.connect_material_expressions(crack_boost, "", crack_mask, "")

            # Crisp sunlit glint along sharp spiderweb lines (R channel)
            line_mul = add(unreal.MaterialExpressionMultiply, -480, -160)
            mel.connect_material_expressions(s_crack, "R", line_mul, "A")
            mel.connect_material_expressions(fracture, "", line_mul, "B")

            glint_col = add(unreal.MaterialExpressionConstant3Vector, -480, -340)
            glint_col.set_editor_property("constant", unreal.LinearColor(0.14, 0.18, 0.22, 1.0))

            glint_em = add(unreal.MaterialExpressionMultiply, -180, -240)
            mel.connect_material_expressions(glint_col, "", glint_em, "A")
            mel.connect_material_expressions(line_mul, "", glint_em, "B")
            mel.connect_material_property(glint_em, "", MP_EMISSIVE)
        else:
            crack_mask = add(unreal.MaterialExpressionSaturate, -200, -40)
            mel.connect_material_expressions(fracture, "", crack_mask, "")

        ice_col = add(unreal.MaterialExpressionConstant3Vector, -320, -400)
        ice_col.set_editor_property("constant", unreal.LinearColor(0.88, 0.94, 0.98, 1.0))

        final_gcol = add(unreal.MaterialExpressionLinearInterpolate, 60, -260)
        mel.connect_material_expressions(glass_col, "", final_gcol, "A")
        mel.connect_material_expressions(ice_col, "", final_gcol, "B")
        mel.connect_material_expressions(crack_mask, "", final_gcol, "Alpha")
        mel.connect_material_property(final_gcol, "", MP_BASE_COLOR)

        # Grazing Fresnel opacity boost (0.28 straight-on cabin view -> 0.80 sky-mirror at grazing angles -> 0.94 cracked)
        intact_op = add(unreal.MaterialExpressionLinearInterpolate, -200, 260)
        intact_op.set_editor_property("const_a", 0.28)
        intact_op.set_editor_property("const_b", 0.80)
        mel.connect_material_expressions(fresnel, "", intact_op, "Alpha")

        final_op = add(unreal.MaterialExpressionLinearInterpolate, 60, 140)
        final_op.set_editor_property("const_b", 0.94)
        mel.connect_material_expressions(intact_op, "", final_op, "A")
        mel.connect_material_expressions(crack_mask, "", final_op, "Alpha")
        mel.connect_material_property(final_op, "", MP_OPACITY)

        # Metallic subtle Fresnel reflection boost (0.08 -> 0.26 grazing, 0.0 on cracked frost)
        fres_met = add(unreal.MaterialExpressionLinearInterpolate, -200, 400)
        fres_met.set_editor_property("const_a", 0.08)
        fres_met.set_editor_property("const_b", 0.26)
        mel.connect_material_expressions(fresnel, "", fres_met, "Alpha")

        final_met = add(unreal.MaterialExpressionLinearInterpolate, 60, 320)
        final_met.set_editor_property("const_b", 0.0)
        mel.connect_material_expressions(fres_met, "", final_met, "A")
        mel.connect_material_expressions(crack_mask, "", final_met, "Alpha")
        mel.connect_material_property(final_met, "", MP_METALLIC)

        # Roughness: 0.02 crystal-clear automotive glass -> 0.65 frosted spiderweb
        final_gr = add(unreal.MaterialExpressionLinearInterpolate, 60, 440)
        final_gr.set_editor_property("const_a", 0.02)
        final_gr.set_editor_property("const_b", 0.65)
        mel.connect_material_expressions(crack_mask, "", final_gr, "Alpha")
        mel.connect_material_property(final_gr, "", MP_ROUGHNESS)

        spec_g = add(unreal.MaterialExpressionConstant, 60, 560)
        spec_g.set_editor_property("r", 1.0)
        mel.connect_material_property(spec_g, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_CarGlass_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 8. M_Asphalt_Master (Poly Haven PBR + Multi-Scale TextureSample MacroWear, ZERO Custom nodes!)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_Asphalt_Master")
        diff_tex = eal.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Diffuse")
        norm_tex = eal.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Normal")
        rough_tex = eal.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Roughness")
        wear_tex = tex.get("T_Asphalt_MacroWear")

        uv_detail = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, 0)
        uv_macro = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, -280)
        safe_set_prop(uv_macro, "u_tiling", 0.13, report, "M_Asphalt_Master.uv_macro")
        safe_set_prop(uv_macro, "v_tiling", 0.13, report, "M_Asphalt_Master.uv_macro")

        s_wear = None
        if wear_tex:
            s_wear = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -660, -300)
            configure_texture_sampler(s_wear, wear_tex, report=report, ctx="M_Asphalt_Master.wear")
            mel.connect_material_expressions(uv_macro, "", s_wear, "UVs")

        if diff_tex:
            s_diff = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -660, -40)
            configure_texture_sampler(s_diff, diff_tex, report=report, ctx="M_Asphalt_Master.diff")
            mel.connect_material_expressions(uv_detail, "", s_diff, "UVs")

            if s_wear:
                # Macro albedo variation (0.72..1.14) + subtle dark bitumen tar-seal veins (B channel)
                w_alb = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -360, -280)
                w_alb.set_editor_property("const_a", 0.72)
                w_alb.set_editor_property("const_b", 1.14)
                mel.connect_material_expressions(s_wear, "R", w_alb, "Alpha")

                tar_dark = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -360, -140)
                tar_dark.set_editor_property("const_a", 1.0)
                tar_dark.set_editor_property("const_b", 0.32)
                mel.connect_material_expressions(s_wear, "B", tar_dark, "Alpha")

                w_combined = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -180, -220)
                mel.connect_material_expressions(w_alb, "", w_combined, "A")
                mel.connect_material_expressions(tar_dark, "", w_combined, "B")

                col_out = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, 20, -100)
                mel.connect_material_expressions(s_diff, "RGB", col_out, "A")
                mel.connect_material_expressions(w_combined, "", col_out, "B")
                mel.connect_material_property(col_out, "", MP_BASE_COLOR)
            else:
                mel.connect_material_property(s_diff, "RGB", MP_BASE_COLOR)

        if norm_tex:
            s_norm = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -660, 200)
            configure_texture_sampler(s_norm, norm_tex, force_normal=True, report=report, ctx="M_Asphalt_Master.norm")
            mel.connect_material_expressions(uv_detail, "", s_norm, "UVs")
            mel.connect_material_property(s_norm, "", MP_NORMAL)

        if rough_tex:
            s_rough = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -660, 420)
            configure_texture_sampler(s_rough, rough_tex, report=report, ctx="M_Asphalt_Master.rough")
            mel.connect_material_expressions(uv_detail, "", s_rough, "UVs")
            if s_wear:
                r_mod = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -360, 400)
                r_mod.set_editor_property("const_a", 0.80)
                r_mod.set_editor_property("const_b", 1.18)
                mel.connect_material_expressions(s_wear, "G", r_mod, "Alpha")

                r_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -140, 420)
                mel.connect_material_expressions(s_rough, "R", r_mul, "A")
                mel.connect_material_expressions(r_mod, "", r_mul, "B")

                # Bitumen tar veins are slightly glossier (0.35 roughness)
                r_tar = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, 20, 420)
                r_tar.set_editor_property("const_b", 0.35)
                mel.connect_material_expressions(r_mul, "", r_tar, "A")
                mel.connect_material_expressions(s_wear, "B", r_tar, "Alpha")

                r_sat = mel.create_material_expression(mat, unreal.MaterialExpressionSaturate, 180, 420)
                mel.connect_material_expressions(r_tar, "", r_sat, "")
                mel.connect_material_property(r_sat, "", MP_ROUGHNESS)
            else:
                mel.connect_material_property(s_rough, "R", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, 180, 560)
        c_spc.set_editor_property("r", 0.56)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_Asphalt_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 9. M_Concrete_Master (Poly Haven PBR Concrete + Macro Weathering)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_Concrete_Master")
        diff_tex = eal.load_asset("/Game/Textures/PBR/Concrete/T_Concrete_Diffuse")
        norm_tex = eal.load_asset("/Game/Textures/PBR/Concrete/T_Concrete_Normal")
        rough_tex = eal.load_asset("/Game/Textures/PBR/Concrete/T_Concrete_Roughness")
        wear_tex = tex.get("T_Asphalt_MacroWear")

        uv_det = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -860, 0)
        uv_mac = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -860, -240)
        safe_set_prop(uv_mac, "u_tiling", 0.21, report, "M_Concrete_Master.uv_mac")
        safe_set_prop(uv_mac, "v_tiling", 0.21, report, "M_Concrete_Master.uv_mac")

        s_wear = None
        if wear_tex:
            s_wear = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -600, -260)
            configure_texture_sampler(s_wear, wear_tex, report=report, ctx="M_Concrete_Master.wear")
            mel.connect_material_expressions(uv_mac, "", s_wear, "UVs")

        if diff_tex:
            s_diff = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -600, -40)
            configure_texture_sampler(s_diff, diff_tex, report=report, ctx="M_Concrete_Master.diff")
            mel.connect_material_expressions(uv_det, "", s_diff, "UVs")
            if s_wear:
                w_lerp = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -320, -240)
                w_lerp.set_editor_property("const_a", 0.82)
                w_lerp.set_editor_property("const_b", 1.12)
                mel.connect_material_expressions(s_wear, "R", w_lerp, "Alpha")
                col_mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -80, -80)
                mel.connect_material_expressions(s_diff, "RGB", col_mul, "A")
                mel.connect_material_expressions(w_lerp, "", col_mul, "B")
                mel.connect_material_property(col_mul, "", MP_BASE_COLOR)
            else:
                mel.connect_material_property(s_diff, "RGB", MP_BASE_COLOR)

        if norm_tex:
            s_norm = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -600, 180)
            configure_texture_sampler(s_norm, norm_tex, force_normal=True, report=report, ctx="M_Concrete_Master.norm")
            mel.connect_material_expressions(uv_det, "", s_norm, "UVs")
            mel.connect_material_property(s_norm, "", MP_NORMAL)

        if rough_tex:
            s_rough = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -600, 380)
            configure_texture_sampler(s_rough, rough_tex, report=report, ctx="M_Concrete_Master.rough")
            mel.connect_material_expressions(uv_det, "", s_rough, "UVs")
            mel.connect_material_property(s_rough, "R", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -80, 480)
        c_spc.set_editor_property("r", 0.45)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_Concrete_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 10. M_WetSurface_Master (Dual-Panner T_Water_RippleNormal, Mirror Roughness=0.015, Specular=1.0)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_WetSurface_Master")

        base_col = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -640, -240)
        base_col.set_editor_property("parameter_name", "BaseColor")
        base_col.set_editor_property("default_value", unreal.LinearColor(0.05, 0.14, 0.24, 1.0))
        mel.connect_material_property(base_col, "", MP_BASE_COLOR)

        rip_tex = tex.get("T_Water_RippleNormal")
        if rip_tex:
            # Layer A: gentle broad wind capillary wave panner
            uv_a = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, -20)
            safe_set_prop(uv_a, "u_tiling", 6.0, report, "M_WetSurface_Master.uv_a")
            safe_set_prop(uv_a, "v_tiling", 6.0, report, "M_WetSurface_Master.uv_a")
            pan_a = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -720, -20)
            safe_set_prop(pan_a, "speed_x", 0.045, report, "M_WetSurface_Master.pan_a")
            safe_set_prop(pan_a, "speed_y", 0.026, report, "M_WetSurface_Master.pan_a")
            mel.connect_material_expressions(uv_a, "", pan_a, "Coordinate")

            s_a = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -500, -20)
            configure_texture_sampler(s_a, rip_tex, force_normal=True, report=report, ctx="M_WetSurface_Master.s_a")
            mel.connect_material_expressions(pan_a, "", s_a, "UVs")

            # Layer B: counter-drifting fine ripple panner
            uv_b = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -920, 220)
            safe_set_prop(uv_b, "u_tiling", 11.3, report, "M_WetSurface_Master.uv_b")
            safe_set_prop(uv_b, "v_tiling", 9.7, report, "M_WetSurface_Master.uv_b")
            pan_b = mel.create_material_expression(mat, unreal.MaterialExpressionPanner, -720, 220)
            safe_set_prop(pan_b, "speed_x", -0.031, report, "M_WetSurface_Master.pan_b")
            safe_set_prop(pan_b, "speed_y", 0.042, report, "M_WetSurface_Master.pan_b")
            mel.connect_material_expressions(uv_b, "", pan_b, "Coordinate")

            s_b = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -500, 220)
            configure_texture_sampler(s_b, rip_tex, force_normal=True, report=report, ctx="M_WetSurface_Master.s_b")
            mel.connect_material_expressions(pan_b, "", s_b, "UVs")

            # Blend both ripple layers and soften toward flat mirror (0,0,1) so reflections stay crisp & glassy!
            mix_ab = mel.create_material_expression(mat, unreal.MaterialExpressionLinearInterpolate, -240, 100)
            mix_ab.set_editor_property("const_alpha", 0.5)
            mel.connect_material_expressions(s_a, "", mix_ab, "A")
            mel.connect_material_expressions(s_b, "", mix_ab, "B")

            final_rip = connect_normal_blend_with_flat(mel, mat, mix_ab, 0.28, 20, 100)
            mel.connect_material_property(final_rip, "", MP_NORMAL)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -80, 260)
        c_met.set_editor_property("r", 0.08)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -80, 340)
        c_rgh.set_editor_property("r", 0.015)
        mel.connect_material_property(c_rgh, "", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -80, 420)
        c_spc.set_editor_property("r", 1.0)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_WetSurface_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 11. M_Honeycomb_Master (UN R94 Aluminum Foil VertexColor + Anisotropic Metallic Sheen)
    # -----------------------------------------------------------------------
    try:
        mat, fp = get_or_create_mat("M_Honeycomb_Master")
        safe_set_prop(mat, "two_sided", True, report, "M_Honeycomb_Master")

        vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -480, -140)
        mel.connect_material_property(vc, "", MP_BASE_COLOR)

        c_met = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 20)
        c_met.set_editor_property("r", 0.58)
        mel.connect_material_property(c_met, "", MP_METALLIC)

        c_rgh = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 100)
        c_rgh.set_editor_property("r", 0.36)
        mel.connect_material_property(c_rgh, "", MP_ROUGHNESS)

        c_spc = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 180)
        c_spc.set_editor_property("r", 0.88)
        mel.connect_material_property(c_spc, "", MP_SPECULAR)

        if MP_ANISOTROPY is not None:
            c_ani = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 260)
            c_ani.set_editor_property("r", 0.55)
            mel.connect_material_property(c_ani, "", MP_ANISOTROPY)

        hc_norm = tex.get("T_Honeycomb_BrushedNormal")
        if hc_norm:
            uv_hc = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -700, 360)
            safe_set_prop(uv_hc, "u_tiling", 6.0, report, "M_Honeycomb_Master.uv")
            safe_set_prop(uv_hc, "v_tiling", 6.0, report, "M_Honeycomb_Master.uv")
            s_hc = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -460, 360)
            configure_texture_sampler(s_hc, hc_norm, force_normal=True, report=report, ctx="M_Honeycomb_Master.norm")
            mel.connect_material_expressions(uv_hc, "", s_hc, "UVs")
            blended_hc = connect_normal_blend_with_flat(mel, mat, s_hc, 0.32, -160, 360)
            mel.connect_material_property(blended_hc, "", MP_NORMAL)

        finalize_mat(mat, fp)
    except Exception as exc:
        report["errors"].append(f"M_Honeycomb_Master failed: {exc}")

    # -----------------------------------------------------------------------
    # 12. Upgrade /Game/Maps/KineticImpact_Main Atmosphere, Volumetric Clouds,
    #     Volumetric Fog, Sun, SkyLight & Unbound Cinematic PostProcessVolume
    # -----------------------------------------------------------------------
    try:
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        level_sub.load_level(MAIN_MAP_PATH)

        all_actors = list(actor_sub.get_all_level_actors())

        def find_or_spawn(cls, label, loc=unreal.Vector(0.0, 0.0, 0.0)):
            for a in all_actors:
                if isinstance(a, cls):
                    return a, False
            spawned = actor_sub.spawn_actor_from_class(cls, loc)
            if spawned:
                try:
                    spawned.set_actor_label(label)
                except Exception:
                    pass
                all_actors.append(spawned)
                report["spawned_actors"].append(label)
            return spawned, True

        # A. VolumetricCloud
        vc_cls = getattr(unreal, "VolumetricCloud", None)
        if vc_cls is not None:
            cloud_actor, _ = find_or_spawn(vc_cls, "AAA_VolumetricCloud", unreal.Vector(0.0, 0.0, 500.0))
            if cloud_actor:
                vc_comp_cls = getattr(unreal, "VolumetricCloudComponent", None)
                comp = cloud_actor.get_component_by_class(vc_comp_cls) if vc_comp_cls else None
                if comp:
                    safe_set_prop(comp, "layer_bottom_altitude", 4.5, report, "VolumetricCloud")
                    safe_set_prop(comp, "layer_height", 6.5, report, "VolumetricCloud")
                    safe_set_prop(comp, "tracing_start_max_distance", 350.0, report, "VolumetricCloud")
                    safe_set_prop(comp, "tracing_max_distance", 50.0, report, "VolumetricCloud")
                    safe_set_prop(comp, "reflection_sample_count_scale", 1.0, report, "VolumetricCloud")
                    safe_set_prop(comp, "shadow_sample_count_scale", 1.0, report, "VolumetricCloud")
                    # Ensure a valid engine volumetric cloud material is assigned if empty
                    try:
                        cur_mat = comp.get_editor_property("material")
                        if cur_mat is None:
                            for cand in (
                                "/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud_Inst",
                                "/Engine/EngineSky/VolumetricClouds/m_SimpleVolumetricCloud",
                            ):
                                cm = eal.load_asset(cand)
                                if cm:
                                    comp.set_editor_property("material", cm)
                                    break
                    except Exception as exc:
                        report["skipped"].append(f"VolumetricCloud.material: {exc}")
                report["level_actors_configured"].append("VolumetricCloud")

        # B. ExponentialHeightFog (Volumetric Fog + subtle sunlit inscattering + clean horizon haze)
        fog_cls = getattr(unreal, "ExponentialHeightFog", None)
        if fog_cls is not None:
            fog_actor, _ = find_or_spawn(fog_cls, "AAA_ExponentialHeightFog", unreal.Vector(0.0, 0.0, 100.0))
            if fog_actor:
                fog_comp = fog_actor.get_component_by_class(unreal.ExponentialHeightFogComponent)
                if fog_comp:
                    safe_set_prop(fog_comp, "fog_density", 0.004, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "fog_height_falloff", 0.22, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "fog_max_opacity", 0.65, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "start_distance", 1800.0, report, "ExponentialHeightFog")
                    safe_set_prop(
                        fog_comp,
                        "fog_inscattering_luminance",
                        unreal.LinearColor(0.54, 0.72, 0.94, 1.0),
                        report,
                        "ExponentialHeightFog",
                    )
                    safe_set_prop(fog_comp, "directional_inscattering_exponent", 4.0, report, "ExponentialHeightFog")
                    safe_set_prop(
                        fog_comp,
                        "directional_inscattering_color",
                        unreal.LinearColor(1.0, 0.88, 0.68, 1.0),
                        report,
                        "ExponentialHeightFog",
                    )
                    safe_set_prop(fog_comp, "volumetric_fog", True, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "volumetric_fog_scattering_distribution", 0.28, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "volumetric_fog_extinction_scale", 0.65, report, "ExponentialHeightFog")
                    safe_set_prop(fog_comp, "volumetric_fog_distance", 12000.0, report, "ExponentialHeightFog")
                report["level_actors_configured"].append("ExponentialHeightFog")

        # C. SkyAtmosphere
        atmo_cls = getattr(unreal, "SkyAtmosphere", None)
        if atmo_cls is not None:
            atmo_actor, _ = find_or_spawn(atmo_cls, "AAA_SkyAtmosphere")
            if atmo_actor:
                atmo_comp = atmo_actor.get_component_by_class(unreal.SkyAtmosphereComponent)
                if atmo_comp:
                    safe_set_prop(atmo_comp, "rayleigh_scattering_scale", 0.0331, report, "SkyAtmosphere")
                    safe_set_prop(atmo_comp, "mie_scattering_scale", 0.003996, report, "SkyAtmosphere")
                    safe_set_prop(atmo_comp, "mie_anisotropy", 0.82, report, "SkyAtmosphere")
                    safe_set_prop(atmo_comp, "multi_scattering_factor", 1.0, report, "SkyAtmosphere")
                report["level_actors_configured"].append("SkyAtmosphere")

        # D. SkyLight (Real-time sky & cloud capture feeding Lumen GI & ClearCoat reflections!)
        sky_cls = getattr(unreal, "SkyLight", None)
        if sky_cls is not None:
            sky_actor, _ = find_or_spawn(sky_cls, "AAA_SkyLight", unreal.Vector(0.0, 0.0, 400.0))
            if sky_actor:
                sky_comp = sky_actor.get_component_by_class(unreal.SkyLightComponent)
                if sky_comp:
                    movable = getattr(unreal.ComponentMobility, "MOVABLE", None)
                    if movable is not None:
                        safe_set_prop(sky_comp, "mobility", movable, report, "SkyLight")
                    safe_set_prop(sky_comp, "real_time_capture", True, report, "SkyLight")
                    safe_set_prop(sky_comp, "intensity", 1.15, report, "SkyLight")
                    safe_set_prop(sky_comp, "lower_hemisphere_is_black", False, report, "SkyLight")
                    safe_set_prop(
                        sky_comp,
                        "lower_hemisphere_color",
                        unreal.LinearColor(0.14, 0.16, 0.19, 1.0),
                        report,
                        "SkyLight",
                    )
                    try:
                        sky_comp.recapture_sky()
                    except Exception:
                        pass
                report["level_actors_configured"].append("SkyLight")

        # E. DirectionalLight (Warm golden daylight sun, crisp VSM shadows, volumetric shafts)
        sun_actor, _ = find_or_spawn(unreal.DirectionalLight, "AAA_SunLight", unreal.Vector(0.0, 0.0, 800.0))
        if sun_actor:
            lc = sun_actor.get_component_by_class(unreal.DirectionalLightComponent)
            if lc:
                movable = getattr(unreal.ComponentMobility, "MOVABLE", None)
                if movable is not None:
                    safe_set_prop(lc, "mobility", movable, report, "DirectionalLight")
                safe_set_prop(lc, "intensity", 10.5, report, "DirectionalLight")
                safe_set_prop(lc, "light_color", unreal.Color(255, 246, 228, 255), report, "DirectionalLight")
                safe_set_prop(lc, "use_temperature", True, report, "DirectionalLight")
                safe_set_prop(lc, "temperature", 5850.0, report, "DirectionalLight")
                safe_set_prop(lc, "atmosphere_sun_light", True, report, "DirectionalLight")
                safe_set_prop(lc, "cast_shadows", True, report, "DirectionalLight")
                safe_set_prop(lc, "cast_volumetric_shadow", True, report, "DirectionalLight")
                safe_set_prop(lc, "shadow_bias", 0.35, report, "DirectionalLight")
                safe_set_prop(lc, "shadow_slope_bias", 0.35, report, "DirectionalLight")
                safe_set_prop(lc, "source_angle", 0.5357, report, "DirectionalLight")
            sun_actor.set_actor_rotation(unreal.Rotator(roll=0.0, pitch=-36.0, yaw=-44.0), False)
            report["level_actors_configured"].append("DirectionalLight")

        # F. Unbound Cinematic PostProcessVolume (Lumen GI/Reflections + ACES + Gran Turismo / Forza Grading)
        pp_actor, _ = find_or_spawn(unreal.PostProcessVolume, "AAA_PostProcessVolume")
        if pp_actor:
            safe_set_prop(pp_actor, "unbound", True, report, "PostProcessVolume")
            safe_set_prop(pp_actor, "enabled", True, report, "PostProcessVolume")
            safe_set_prop(pp_actor, "priority", 10.0, report, "PostProcessVolume")

            settings = pp_actor.get_editor_property("settings")

            def set_pp(prop, value, override_prop=None):
                ov = override_prop if override_prop else f"override_{prop}"
                try:
                    settings.set_editor_property(ov, True)
                    settings.set_editor_property(prop, value)
                except Exception as exc:
                    report["skipped"].append(f"PostProcessSettings.{prop}: {exc}")

            # Lumen GI & Reflections quality
            gi_enum = getattr(unreal, "DynamicGlobalIlluminationMethod", None)
            if gi_enum is not None:
                lumen_gi = getattr(gi_enum, "LUMEN", None)
                if lumen_gi is not None:
                    set_pp("dynamic_global_illumination_method", lumen_gi)

            ref_enum = getattr(unreal, "ReflectionMethod", None)
            if ref_enum is not None:
                lumen_ref = getattr(ref_enum, "LUMEN", None)
                if lumen_ref is not None:
                    set_pp("reflection_method", lumen_ref)

            set_pp("lumen_scene_lighting_quality", 1.5)
            set_pp("lumen_final_gather_quality", 1.5)
            set_pp("lumen_reflection_quality", 2.0)
            set_pp("lumen_max_roughness_to_trace_reflections", 0.6)

            # ACES Cinematic Filmic Tone Mapping
            set_pp("film_slope", 0.88)
            set_pp("film_toe", 0.55)
            set_pp("film_shoulder", 0.26)
            set_pp("film_black_clip", 0.0)
            set_pp("film_white_clip", 0.04)

            # Automotive Promo Color Grading (vivid Fire Orange, clean neutral highlights & shadows)
            set_pp("color_saturation", unreal.Vector4(1.06, 1.06, 1.06, 1.0))
            set_pp("color_contrast", unreal.Vector4(1.04, 1.04, 1.04, 1.0))
            set_pp("color_gain", unreal.Vector4(1.02, 1.01, 1.00, 1.0))

            # Balanced Exposure
            ae_enum = getattr(unreal, "AutoExposureMethod", None)
            if ae_enum is not None:
                aem_hist = getattr(ae_enum, "AEM_HISTOGRAM", None)
                if aem_hist is not None:
                    set_pp("auto_exposure_method", aem_hist)
            set_pp("auto_exposure_bias", 0.15)
            set_pp("auto_exposure_min_brightness", 0.35)
            set_pp("auto_exposure_max_brightness", 2.4)

            # Bloom (crisp HDR sparks & sun highlights on ClearCoat lacquer)
            set_pp("bloom_intensity", 0.55)
            set_pp("bloom_threshold", 1.6)

            # Subtle Optics: Chromatic Aberration + Vignette + Ambient Occlusion
            set_pp("scene_fringe_intensity", 0.15)
            set_pp("vignette_intensity", 0.22)
            set_pp("ambient_occlusion_intensity", 0.78)
            set_pp("ambient_occlusion_radius", 160.0)

            pp_actor.set_editor_property("settings", settings)
            report["level_actors_configured"].append("PostProcessVolume")

        level_sub.save_current_level()
        report["level_updated"] = True
    except Exception as exc:
        report["errors"].append(f"Level Atmosphere/PostProcess upgrade failed: {exc}\n{traceback.format_exc()}")


def main():
    report = {
        "generated_pngs": [],
        "textures": [],
        "materials": [],
        "spawned_actors": [],
        "level_actors_configured": [],
        "level_updated": False,
        "skipped": [],
        "errors": [],
    }

    if "--generate-only" in sys.argv or unreal is None:
        generate_all_textures(report)
        with open(REPORT_PATH, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
        print(f"[UE5AAAGraphics] Texture-only check complete: {json.dumps(report)}")
        return

    run_ue5_upgrade(report)

    with open(REPORT_PATH, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    unreal.log(f"[UE5AAAGraphics] COMPLETE: {json.dumps(report)}")


if __name__ == "__main__":
    main()
