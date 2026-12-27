import json
import unreal

REPORT_PATH = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\Logs\kinetic_vfx_graphics_report.json"
report = {"materials": [], "level_updated": False, "errors": []}

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
editor_asset_lib = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary

def get_or_create_mat(pkg_path, name):
    full_path = f"{pkg_path}/{name}"
    if editor_asset_lib.does_asset_exist(full_path):
        mat = editor_asset_lib.load_asset(full_path)
        mel.delete_all_material_expressions(mat)
    else:
        mat = asset_tools.create_asset(name, pkg_path, unreal.Material, unreal.MaterialFactoryNew())
    return mat, full_path

def make_custom_node(mat, x, y, code, out_type, input_names):
    node = mel.create_material_expression(mat, unreal.MaterialExpressionCustom, x, y)
    node.set_editor_property("output_type", out_type)
    node.set_editor_property("code", code)
    inputs = []
    for nm in input_names:
        ci = unreal.CustomInput()
        ci.set_editor_property("input_name", nm)
        inputs.append(ci)
    node.set_editor_property("inputs", inputs)
    return node

# ---------------------------------------------------------------------------
# 1. M_VFX_VolumetricSmoke: Sun-lit 4-octave billowy FBM cloud + DepthFade
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_VFX_VolumetricSmoke")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -800, -100)
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -800, 140)

    # Returns float4(shadedRGB, alphaDensity)
    smoke_code = """
float2 p = uv * 2.0 - 1.0;
float r = length(p);

// 4-octave billowy FBM using deterministic trig hash
float2 q = p * 2.3 + float2(3.1, 1.7);
float val = 0.0;
float amp = 0.52;
float freq = 1.0;
float2 dGrad = float2(0.0, 0.0);
for (int o = 0; o < 4; o++) {
    float2 pp = q * freq + float2(o * 7.3, -o * 5.1);
    float2 i = floor(pp);
    float2 f = frac(pp);
    float2 u = f * f * (3.0 - 2.0 * f);
    float a = frac(sin(dot(i, float2(127.1, 311.7))) * 43758.5453);
    float b = frac(sin(dot(i + float2(1,0), float2(127.1, 311.7))) * 43758.5453);
    float c = frac(sin(dot(i + float2(0,1), float2(127.1, 311.7))) * 43758.5453);
    float d = frac(sin(dot(i + float2(1,1), float2(127.1, 311.7))) * 43758.5453);
    float n = lerp(lerp(a, b, u.x), lerp(c, d, u.x), u.y);
    float billow = 1.0 - abs(n * 2.0 - 1.0) * 0.55;
    val += amp * (0.55 * n + 0.45 * billow);
    dGrad += float2((b - a) + (a - b - c + d) * u.y, (c - a) + (a - b - c + d) * u.x) * amp;
    freq *= 2.08;
    amp *= 0.5;
}

float env = saturate(1.0 - pow(min(1.25, r + (val - 0.52) * 0.45), 1.85));
float dens = saturate(pow(env, 1.15) * (0.48 + 0.72 * val));

// Spherical puff + FBM billow normal shading (sunlit top, soft underside, silver-lining edge)
float3 nrm = normalize(float3(-p.x * 0.65 - dGrad.x * 1.8, -p.y * 0.65 + dGrad.y * 1.8, 0.78));
float3 sunDir = normalize(float3(0.35, 0.82, 0.45));
float halfL = dot(nrm, sunDir) * 0.5 + 0.5;
float silver = pow(saturate(1.0 - dens), 2.2) * 0.24;
float lit = lerp(0.54, 1.22, pow(halfL, 1.35)) + silver;
return float4(col * lit, dens);
"""
    smoke_node = make_custom_node(mat, -420, -40, smoke_code, unreal.CustomMaterialOutputType.CMOT_FLOAT4, ["uv", "col"])
    mel.connect_material_expressions(uv, "", smoke_node, "uv")
    mel.connect_material_expressions(vc, "", smoke_node, "col")

    # Mask RGB -> Emissive
    mask_rgb = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -140, -120)
    mask_rgb.set_editor_property("r", True)
    mask_rgb.set_editor_property("g", True)
    mask_rgb.set_editor_property("b", True)
    mask_rgb.set_editor_property("a", False)
    mel.connect_material_expressions(smoke_node, "", mask_rgb, "")
    mel.connect_material_property(mask_rgb, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    # Mask A * VertexColor.A * DepthFade -> Opacity
    mask_a = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -180, 100)
    mask_a.set_editor_property("r", False)
    mask_a.set_editor_property("g", False)
    mask_a.set_editor_property("b", False)
    mask_a.set_editor_property("a", True)
    mel.connect_material_expressions(smoke_node, "", mask_a, "")

    mul_op = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -20, 140)
    mel.connect_material_expressions(mask_a, "", mul_op, "A")
    mel.connect_material_expressions(vc, "A", mul_op, "B")

    df = mel.create_material_expression(mat, unreal.MaterialExpressionDepthFade, 160, 140)
    df.set_editor_property("fade_distance_default", 28.0)
    mel.connect_material_expressions(mul_op, "", df, "InOpacity")
    mel.connect_material_property(df, "", unreal.MaterialProperty.MP_OPACITY)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_VFX_VolumetricSmoke failed: {e}")

# ---------------------------------------------------------------------------
# 2. M_VFX_HDRSpark: Additive HDR plasma spark ribbon driving Bloom!
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_VFX_HDRSpark")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)

    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -740, -80)
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -740, 120)

    spark_code = """
float u = uv.x;
float absY = abs(uv.y * 2.0 - 1.0);
float headTaper = (u < 0.86) ? pow(max(0.001, u / 0.86), 0.55) : cos(((u - 0.86) / 0.14) * 1.570796);
float radial = saturate(1.0 - absY / max(0.001, headTaper));
float core = pow(radial, 3.0) * pow(sin(min(1.0, u * 1.08) * 1.570796), 0.7);
float halo = pow(radial, 1.35) * 0.55 * headTaper;
float intensity = saturate(core + halo);
float3 hot = lerp(col, float3(1.0, 0.98, 0.90), saturate(core * 0.75));
return hot * intensity * alpha * 16.0;
"""
    sp_node = make_custom_node(mat, -380, 0, spark_code, unreal.CustomMaterialOutputType.CMOT_FLOAT3, ["uv", "col", "alpha"])
    mel.connect_material_expressions(uv, "", sp_node, "uv")
    mel.connect_material_expressions(vc, "", sp_node, "col")
    mel.connect_material_expressions(vc, "A", sp_node, "alpha")
    mel.connect_material_property(sp_node, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_VFX_HDRSpark failed: {e}")

# ---------------------------------------------------------------------------
# 3. M_VFX_CoolantPuddle: Glossy iridescent BMW glycol/oil puddle
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_VFX_CoolantPuddle")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)

    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -700, 0)
    puddle_code = """
float2 d = (uv - 0.5) * float2(2.4, 3.0);
float ang = atan2(d.y, d.x);
float rim = 0.88 + 0.11 * sin(3.0 * ang) + 0.08 * cos(7.0 * ang) + 0.035 * sin(15.0 * ang + 1.4);
float depth = rim - length(d);
if (depth <= 0.0) return float4(0.0, 0.0, 0.0, 0.0);
float core = saturate(depth * 1.7);
float3 col = float3(0.015 - 0.008 * core, 0.075 - 0.048 * core, 0.068 - 0.042 * core);
float alpha = saturate(depth * 26.0) * (0.55 + 0.38 * core);
return float4(col, alpha);
"""
    p_node = make_custom_node(mat, -380, 0, puddle_code, unreal.CustomMaterialOutputType.CMOT_FLOAT4, ["uv"])
    mel.connect_material_expressions(uv, "", p_node, "uv")

    m_rgb = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -120, -100)
    m_rgb.set_editor_property("r", True); m_rgb.set_editor_property("g", True); m_rgb.set_editor_property("b", True); m_rgb.set_editor_property("a", False)
    mel.connect_material_expressions(p_node, "", m_rgb, "")
    mel.connect_material_property(m_rgb, "", unreal.MaterialProperty.MP_BASE_COLOR)

    m_a = mel.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -120, 40)
    m_a.set_editor_property("r", False); m_a.set_editor_property("g", False); m_a.set_editor_property("b", False); m_a.set_editor_property("a", True)
    mel.connect_material_expressions(p_node, "", m_a, "")
    mel.connect_material_property(m_a, "", unreal.MaterialProperty.MP_OPACITY)

    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 140)
    r_c.set_editor_property("r", 0.03)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)

    m_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 220)
    m_c.set_editor_property("r", 0.18)
    mel.connect_material_property(m_c, "", unreal.MaterialProperty.MP_METALLIC)

    s_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -120, 300)
    s_c.set_editor_property("r", 1.0)
    mel.connect_material_property(s_c, "", unreal.MaterialProperty.MP_SPECULAR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_VFX_CoolantPuddle failed: {e}")

# ---------------------------------------------------------------------------
# 4. M_VFX_Skidmark, M_VFX_GlassShard, M_ContactShadow, M_HazardBarrier_Master
# ---------------------------------------------------------------------------
try:
    # M_VFX_Skidmark
    mat, full_path = get_or_create_mat("/Game/Materials", "M_VFX_Skidmark")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)
    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -640, 0)
    skid_code = """
float x = abs(uv.x * 2.0 - 1.0);
float edge = smoothstep(1.0, 0.72, x);
float ribs = 0.72 + 0.28 * cos(uv.x * 18.8495);
return edge * ribs * 0.66;
"""
    sk_op = make_custom_node(mat, -340, 80, skid_code, unreal.CustomMaterialOutputType.CMOT_FLOAT1, ["uv"])
    mel.connect_material_expressions(uv, "", sk_op, "uv")
    col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -340, -100)
    col.set_editor_property("constant", unreal.LinearColor(0.02, 0.022, 0.026, 1.0))
    mel.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(sk_op, "", unreal.MaterialProperty.MP_OPACITY)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -340, 180)
    r_c.set_editor_property("r", 0.76)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)

    # M_VFX_GlassShard
    mat, full_path = get_or_create_mat("/Game/Materials", "M_VFX_GlassShard")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)
    vc = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -420, -40)
    mel.connect_material_property(vc, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(vc, "A", unreal.MaterialProperty.MP_OPACITY)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 100); r_c.set_editor_property("r", 0.04)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    s_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -220, 180); s_c.set_editor_property("r", 1.0)
    mel.connect_material_property(s_c, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)

    # M_ContactShadow
    mat, full_path = get_or_create_mat("/Game/Materials", "M_ContactShadow")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    mat.set_editor_property("two_sided", True)
    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -600, 0)
    sh_code = """
float2 p = abs(uv * 2.0 - 1.0);
float boxDist = length(max(p - float2(0.55, 0.42), 0.0));
float inner = smoothstep(0.50, 0.04, boxDist);
return inner * 0.78;
"""
    sh_op = make_custom_node(mat, -320, 60, sh_code, unreal.CustomMaterialOutputType.CMOT_FLOAT1, ["uv"])
    mel.connect_material_expressions(uv, "", sh_op, "uv")
    blk = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -320, -80)
    blk.set_editor_property("constant", unreal.LinearColor(0.0, 0.0, 0.0, 1.0))
    mel.connect_material_property(blk, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.connect_material_property(sh_op, "", unreal.MaterialProperty.MP_OPACITY)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)

    # M_HazardBarrier_Master (Euro NCAP diagonal yellow/black hazard stripes)
    mat, full_path = get_or_create_mat("/Game/Materials", "M_HazardBarrier_Master")
    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -640, -60)
    haz_code = """
float stripe = frac((uv.x * 2.4 + uv.y * 1.4));
float isYellow = step(0.48, stripe);
float3 yellowCol = float3(0.92, 0.62, 0.02);
float3 blackCol = float3(0.04, 0.045, 0.055);
return lerp(blackCol, yellowCol, isYellow);
"""
    hz_node = make_custom_node(mat, -320, -60, haz_code, unreal.CustomMaterialOutputType.CMOT_FLOAT3, ["uv"])
    mel.connect_material_expressions(uv, "", hz_node, "uv")
    mel.connect_material_property(hz_node, "", unreal.MaterialProperty.MP_BASE_COLOR)
    r_c = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -320, 80); r_c.set_editor_property("r", 0.74)
    mel.connect_material_property(r_c, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"Auxiliary VFX/Hazard materials failed: {e}")

# ---------------------------------------------------------------------------
# 5. Upgrade M_CarPaint_Master (vivid BMW M3 GTS Fire Orange glossy clearcoat!)
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_CarPaint_Master")
    mat.set_editor_property("two_sided", True)
    def add(cls, x, y): return mel.create_material_expression(mat, cls, x, y)

    base_param = add(unreal.MaterialExpressionVectorParameter, -1100, -320)
    base_param.set_editor_property("parameter_name", "BaseColor")
    base_param.set_editor_property("default_value", unreal.LinearColor(0.95, 0.20, 0.015, 1.0))

    vc = add(unreal.MaterialExpressionVertexColor, -1100, 40)

    # Signed crease vFold = B * 2 - 1
    fold_mul2 = add(unreal.MaterialExpressionMultiply, -900, 120); fold_mul2.set_editor_property("const_b", 2.0)
    mel.connect_material_expressions(vc, "B", fold_mul2, "A")
    fold_signed = add(unreal.MaterialExpressionSubtract, -740, 120); fold_signed.set_editor_property("const_b", 1.0)
    mel.connect_material_expressions(fold_mul2, "", fold_signed, "A")

    # Valley darkening
    neg_fold = add(unreal.MaterialExpressionMultiply, -580, 40); neg_fold.set_editor_property("const_b", -1.0)
    mel.connect_material_expressions(fold_signed, "", neg_fold, "A")
    valley_sat = add(unreal.MaterialExpressionSaturate, -440, 40)
    mel.connect_material_expressions(neg_fold, "", valley_sat, "")
    valley_scale = add(unreal.MaterialExpressionMultiply, -300, 40); valley_scale.set_editor_property("const_b", 0.42)
    mel.connect_material_expressions(valley_sat, "", valley_scale, "A")
    valley_keep = add(unreal.MaterialExpressionOneMinus, -160, 40)
    mel.connect_material_expressions(valley_scale, "", valley_keep, "")

    dmg_scale = add(unreal.MaterialExpressionMultiply, -580, -100); dmg_scale.set_editor_property("const_b", 0.26)
    mel.connect_material_expressions(vc, "R", dmg_scale, "A")
    dmg_keep = add(unreal.MaterialExpressionOneMinus, -420, -100)
    mel.connect_material_expressions(dmg_scale, "", dmg_keep, "")

    paint_atten = add(unreal.MaterialExpressionMultiply, -180, -140)
    mel.connect_material_expressions(dmg_keep, "", paint_atten, "A")
    mel.connect_material_expressions(valley_keep, "", paint_atten, "B")

    shaded_paint = add(unreal.MaterialExpressionMultiply, -40, -240)
    mel.connect_material_expressions(base_param, "", shaded_paint, "A")
    mel.connect_material_expressions(paint_atten, "", shaded_paint, "B")

    # Crest primer/steel chipping
    crest_sub = add(unreal.MaterialExpressionSubtract, -580, 220); crest_sub.set_editor_property("const_b", 0.35)
    mel.connect_material_expressions(fold_signed, "", crest_sub, "A")
    crest_div = add(unreal.MaterialExpressionMultiply, -420, 220); crest_div.set_editor_property("const_b", 1.695)
    mel.connect_material_expressions(crest_sub, "", crest_div, "A")
    crest_chip = add(unreal.MaterialExpressionSaturate, -260, 220)
    mel.connect_material_expressions(crest_div, "", crest_chip, "")

    primer_col = add(unreal.MaterialExpressionConstant3Vector, -180, -360)
    primer_col.set_editor_property("constant", unreal.LinearColor(0.24, 0.25, 0.27, 1.0))
    paint_with_chip = add(unreal.MaterialExpressionLinearInterpolate, 120, -240)
    mel.connect_material_expressions(shaded_paint, "", paint_with_chip, "A")
    mel.connect_material_expressions(primer_col, "", paint_with_chip, "B")
    mel.connect_material_expressions(crest_chip, "", paint_with_chip, "Alpha")

    steel_col = add(unreal.MaterialExpressionConstant3Vector, 40, -380)
    steel_col.set_editor_property("constant", unreal.LinearColor(0.62, 0.65, 0.70, 1.0))
    scrape_alpha = add(unreal.MaterialExpressionMax, -40, 220)
    mel.connect_material_expressions(vc, "G", scrape_alpha, "A")
    chip_half = add(unreal.MaterialExpressionMultiply, -140, 280); chip_half.set_editor_property("const_b", 0.55)
    mel.connect_material_expressions(crest_chip, "", chip_half, "A")
    mel.connect_material_expressions(chip_half, "", scrape_alpha, "B")

    front_col = add(unreal.MaterialExpressionLinearInterpolate, 300, -240)
    mel.connect_material_expressions(paint_with_chip, "", front_col, "A")
    mel.connect_material_expressions(steel_col, "", front_col, "B")
    mel.connect_material_expressions(scrape_alpha, "", front_col, "Alpha")

    two_sided = add(unreal.MaterialExpressionTwoSidedSign, 200, -40)
    is_front = add(unreal.MaterialExpressionSaturate, 340, -40)
    mel.connect_material_expressions(two_sided, "", is_front, "")

    underside_col = add(unreal.MaterialExpressionConstant3Vector, 300, -400)
    underside_col.set_editor_property("constant", unreal.LinearColor(0.07, 0.08, 0.10, 1.0))
    final_col = add(unreal.MaterialExpressionLinearInterpolate, 520, -240)
    mel.connect_material_expressions(underside_col, "", final_col, "A")
    mel.connect_material_expressions(front_col, "", final_col, "B")
    mel.connect_material_expressions(is_front, "", final_col, "Alpha")
    mel.connect_material_property(final_col, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # Authentic BMW GTS Fire Orange clearcoat: 0.26 paint metallic -> 0.95 exposed bare steel!
    front_met = add(unreal.MaterialExpressionLinearInterpolate, 300, 120)
    front_met.set_editor_property("const_a", 0.26)
    front_met.set_editor_property("const_b", 0.95)
    mel.connect_material_expressions(scrape_alpha, "", front_met, "Alpha")
    final_met = add(unreal.MaterialExpressionLinearInterpolate, 520, 120)
    final_met.set_editor_property("const_a", 0.12)
    mel.connect_material_expressions(front_met, "", final_met, "B")
    mel.connect_material_expressions(is_front, "", final_met, "Alpha")
    mel.connect_material_property(final_met, "", unreal.MaterialProperty.MP_METALLIC)

    front_rough = add(unreal.MaterialExpressionLinearInterpolate, 300, 260)
    front_rough.set_editor_property("const_a", 0.085)
    front_rough.set_editor_property("const_b", 0.56)
    mel.connect_material_expressions(scrape_alpha, "", front_rough, "Alpha")
    final_rough = add(unreal.MaterialExpressionLinearInterpolate, 520, 260)
    final_rough.set_editor_property("const_a", 0.84)
    mel.connect_material_expressions(front_rough, "", final_rough, "B")
    mel.connect_material_expressions(is_front, "", final_rough, "Alpha")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    spec = add(unreal.MaterialExpressionConstant, 520, 380); spec.set_editor_property("r", 0.96)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_CarPaint_Master upgrade failed: {e}")

# ---------------------------------------------------------------------------
# 6. Upgrade M_Asphalt_Master (Poly Haven PBR + macro weathering patches) & M_WetSurface_Master
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_Asphalt_Master")
    diff_tex = editor_asset_lib.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Diffuse")
    norm_tex = editor_asset_lib.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Normal")
    rough_tex = editor_asset_lib.load_asset("/Game/Textures/PBR/Asphalt/T_Asphalt_Roughness")

    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -820, 0)
    # Macro weathering factor breaking up tile repetition (TrackDetail.js weatherAsphalt)
    wear_code = """
float w1 = sin(uv.x * 0.42 + sin(uv.y * 0.31) * 1.4) * cos(uv.y * 0.37 - uv.x * 0.19);
float w2 = sin(uv.x * 1.15 - uv.y * 0.85) * 0.5;
return clamp(0.86 + 0.14 * w1 + 0.07 * w2, 0.62, 1.12);
"""
    wear_node = make_custom_node(mat, -440, -240, wear_code, unreal.CustomMaterialOutputType.CMOT_FLOAT1, ["uv"])
    mel.connect_material_expressions(uv, "", wear_node, "uv")

    if diff_tex:
        s_diff = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, -60)
        s_diff.set_editor_property("texture", diff_tex)
        mel.connect_material_expressions(uv, "", s_diff, "UVs")
        mul_w = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -180, -80)
        mel.connect_material_expressions(s_diff, "", mul_w, "A")
        mel.connect_material_expressions(wear_node, "", mul_w, "B")
        mel.connect_material_property(mul_w, "", unreal.MaterialProperty.MP_BASE_COLOR)
    if norm_tex:
        s_norm = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, 180)
        s_norm.set_editor_property("texture", norm_tex)
        s_norm.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
        mel.connect_material_expressions(uv, "", s_norm, "UVs")
        mel.connect_material_property(s_norm, "", unreal.MaterialProperty.MP_NORMAL)
    if rough_tex:
        s_rough = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -520, 380)
        s_rough.set_editor_property("texture", rough_tex)
        mel.connect_material_expressions(uv, "", s_rough, "UVs")
        mel.connect_material_property(s_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)

    # M_WetSurface_Master (animated mirror-like wet / aquaplaning water ripples)
    mat, full_path = get_or_create_mat("/Game/Materials", "M_WetSurface_Master")
    base_col = mel.create_material_expression(mat, unreal.MaterialExpressionVectorParameter, -600, -180)
    base_col.set_editor_property("parameter_name", "BaseColor")
    base_col.set_editor_property("default_value", unreal.LinearColor(0.05, 0.14, 0.24, 1.0))
    mel.connect_material_property(base_col, "", unreal.MaterialProperty.MP_BASE_COLOR)

    uv = mel.create_material_expression(mat, unreal.MaterialExpressionTextureCoordinate, -740, 80)
    tm = mel.create_material_expression(mat, unreal.MaterialExpressionTime, -740, 220)
    rip_code = """
float2 p = uv * 14.0;
float dx = cos(p.x * 2.1 + t * 1.4 + p.y * 0.9) * 0.045 + cos(p.x * 4.5 - t * 1.9 - p.y * 2.2) * 0.025;
float dy = sin(p.y * 2.4 - t * 1.2 + p.x * 1.1) * 0.045 + sin(p.y * 4.8 + t * 1.6 + p.x * 1.7) * 0.025;
return normalize(float3(dx, dy, 1.0));
"""
    rip_n = make_custom_node(mat, -380, 120, rip_code, unreal.CustomMaterialOutputType.CMOT_FLOAT3, ["uv", "t"])
    mel.connect_material_expressions(uv, "", rip_n, "uv")
    mel.connect_material_expressions(tm, "", rip_n, "t")
    mel.connect_material_property(rip_n, "", unreal.MaterialProperty.MP_NORMAL)

    r_w = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -260, 280); r_w.set_editor_property("r", 0.04)
    mel.connect_material_property(r_w, "", unreal.MaterialProperty.MP_ROUGHNESS)
    s_w = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -260, 360); s_w.set_editor_property("r", 1.0)
    mel.connect_material_property(s_w, "", unreal.MaterialProperty.MP_SPECULAR)
    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"Track PBR shader upgrade failed: {e}")

# ---------------------------------------------------------------------------
# 7. Tune Cinematic PostProcessVolume (HDR Bloom for Sparks, ACES, Vignette) & Sun in Level
# ---------------------------------------------------------------------------
try:
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    level_sub.load_level("/Game/Maps/KineticImpact_Main")

    for actor in actor_sub.get_all_level_actors():
        if isinstance(actor, unreal.PostProcessVolume):
            settings = actor.get_editor_property("settings")
            settings.set_editor_property("override_bloom_intensity", True)
            settings.set_editor_property("bloom_intensity", 0.55)
            settings.set_editor_property("override_bloom_threshold", True)
            settings.set_editor_property("bloom_threshold", 1.65)
            settings.set_editor_property("override_vignette_intensity", True)
            settings.set_editor_property("vignette_intensity", 0.24)
            settings.set_editor_property("override_ambient_occlusion_intensity", True)
            settings.set_editor_property("ambient_occlusion_intensity", 0.72)
            actor.set_editor_property("settings", settings)
        elif isinstance(actor, unreal.DirectionalLight):
            lc = actor.get_component_by_class(unreal.DirectionalLightComponent)
            if lc:
                lc.set_editor_property("intensity", 9.5)
                lc.set_editor_property("atmosphere_sun_light", True)
                lc.set_editor_property("cast_shadows", True)
            actor.set_actor_rotation(unreal.Rotator(0.0, -44.0, -36.0), False)

    level_sub.save_current_level()
    report["level_updated"] = True
except Exception as e:
    report["errors"].append(f"Level PostProcess/Lighting upgrade failed: {e}")

with open(REPORT_PATH, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
unreal.log(f"[KineticVFXGraphics] COMPLETE: {json.dumps(report)}")
