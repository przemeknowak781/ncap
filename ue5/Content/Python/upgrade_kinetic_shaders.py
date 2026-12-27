import json
import os
import unreal

REPORT_PATH = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap\ue5\Saved\Logs\kinetic_shader_upgrade.json"
report = {"materials": [], "errors": []}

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

# ---------------------------------------------------------------------------
# 1. M_CarPaint_Master (exact PaintFinish.js + CarVisuals.js crease/scrape/primer shader)
#    VertexColor: R = aDamage, G = aScrape, B = aFold * 0.5 + 0.5
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_CarPaint_Master")
    mat.set_editor_property("two_sided", True)

    def add(cls, x, y):
        return mel.create_material_expression(mat, cls, x, y)

    base_param = add(unreal.MaterialExpressionVectorParameter, -1100, -320)
    base_param.set_editor_property("parameter_name", "BaseColor")
    base_param.set_editor_property("default_value", unreal.LinearColor(0.88, 0.22, 0.02, 1.0))

    vc = add(unreal.MaterialExpressionVertexColor, -1100, 40)

    # Decode signed crease vFold = B * 2.0 - 1.0
    fold_mul2 = add(unreal.MaterialExpressionMultiply, -900, 120)
    fold_mul2.set_editor_property("const_b", 2.0)
    mel.connect_material_expressions(vc, "B", fold_mul2, "A")

    fold_signed = add(unreal.MaterialExpressionSubtract, -740, 120)
    fold_signed.set_editor_property("const_b", 1.0)
    mel.connect_material_expressions(fold_mul2, "", fold_signed, "A")

    # Valley darkening: val = clamp(-vFold, 0, 1); shade = (1 - 0.38 * val) * (1 - 0.28 * R)
    neg_fold = add(unreal.MaterialExpressionMultiply, -580, 40)
    neg_fold.set_editor_property("const_b", -1.0)
    mel.connect_material_expressions(fold_signed, "", neg_fold, "A")

    valley_sat = add(unreal.MaterialExpressionSaturate, -440, 40)
    mel.connect_material_expressions(neg_fold, "", valley_sat, "")

    valley_scale = add(unreal.MaterialExpressionMultiply, -300, 40)
    valley_scale.set_editor_property("const_b", 0.38)
    mel.connect_material_expressions(valley_sat, "", valley_scale, "A")

    valley_keep = add(unreal.MaterialExpressionOneMinus, -160, 40)
    mel.connect_material_expressions(valley_scale, "", valley_keep, "")

    dmg_scale = add(unreal.MaterialExpressionMultiply, -580, -100)
    dmg_scale.set_editor_property("const_b", 0.28)
    mel.connect_material_expressions(vc, "R", dmg_scale, "A")

    dmg_keep = add(unreal.MaterialExpressionOneMinus, -420, -100)
    mel.connect_material_expressions(dmg_scale, "", dmg_keep, "")

    paint_atten = add(unreal.MaterialExpressionMultiply, -180, -140)
    mel.connect_material_expressions(dmg_keep, "", paint_atten, "A")
    mel.connect_material_expressions(valley_keep, "", paint_atten, "B")

    shaded_paint = add(unreal.MaterialExpressionMultiply, -40, -240)
    mel.connect_material_expressions(base_param, "", shaded_paint, "A")
    mel.connect_material_expressions(paint_atten, "", shaded_paint, "B")

    # Crest primer/steel chipping: chip = saturate((vFold - 0.35) / 0.59)
    crest_sub = add(unreal.MaterialExpressionSubtract, -580, 220)
    crest_sub.set_editor_property("const_b", 0.35)
    mel.connect_material_expressions(fold_signed, "", crest_sub, "A")

    crest_div = add(unreal.MaterialExpressionMultiply, -420, 220)
    crest_div.set_editor_property("const_b", 1.695)
    mel.connect_material_expressions(crest_sub, "", crest_div, "A")

    crest_chip = add(unreal.MaterialExpressionSaturate, -260, 220)
    mel.connect_material_expressions(crest_div, "", crest_chip, "")

    # Blend paint -> dark grey primer on crease crests
    primer_col = add(unreal.MaterialExpressionConstant3Vector, -180, -360)
    primer_col.set_editor_property("constant", unreal.LinearColor(0.24, 0.25, 0.27, 1.0))

    paint_with_chip = add(unreal.MaterialExpressionLinearInterpolate, 120, -240)
    mel.connect_material_expressions(shaded_paint, "", paint_with_chip, "A")
    mel.connect_material_expressions(primer_col, "", paint_with_chip, "B")
    mel.connect_material_expressions(crest_chip, "", paint_with_chip, "Alpha")

    # Blend -> brushed bare steel on scrape (G) + heavy crest chip
    steel_col = add(unreal.MaterialExpressionConstant3Vector, 40, -380)
    steel_col.set_editor_property("constant", unreal.LinearColor(0.58, 0.61, 0.65, 1.0))

    scrape_alpha = add(unreal.MaterialExpressionMax, -40, 220)
    mel.connect_material_expressions(vc, "G", scrape_alpha, "A")
    chip_half = add(unreal.MaterialExpressionMultiply, -140, 280)
    chip_half.set_editor_property("const_b", 0.55)
    mel.connect_material_expressions(crest_chip, "", chip_half, "A")
    mel.connect_material_expressions(chip_half, "", scrape_alpha, "B")

    front_col = add(unreal.MaterialExpressionLinearInterpolate, 300, -240)
    mel.connect_material_expressions(paint_with_chip, "", front_col, "A")
    mel.connect_material_expressions(steel_col, "", front_col, "B")
    mel.connect_material_expressions(scrape_alpha, "", front_col, "Alpha")

    # Dark underside primer via TwoSidedSign (< 0 -> dark primer 0.07, 0.08, 0.10)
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

    # Metallic: glossy metallic Fire Orange (0.68) -> bare steel (0.96), underside primer (0.12)
    front_met = add(unreal.MaterialExpressionLinearInterpolate, 300, 120)
    front_met.set_editor_property("const_a", 0.68)
    front_met.set_editor_property("const_b", 0.96)
    mel.connect_material_expressions(scrape_alpha, "", front_met, "Alpha")

    final_met = add(unreal.MaterialExpressionLinearInterpolate, 520, 120)
    final_met.set_editor_property("const_a", 0.12)
    mel.connect_material_expressions(front_met, "", final_met, "B")
    mel.connect_material_expressions(is_front, "", final_met, "Alpha")
    mel.connect_material_property(final_met, "", unreal.MaterialProperty.MP_METALLIC)

    # Roughness: clearcoat (0.11) -> scuffed/chipped metal (0.58), underside primer (0.84)
    front_rough = add(unreal.MaterialExpressionLinearInterpolate, 300, 260)
    front_rough.set_editor_property("const_a", 0.11)
    front_rough.set_editor_property("const_b", 0.58)
    mel.connect_material_expressions(scrape_alpha, "", front_rough, "Alpha")

    final_rough = add(unreal.MaterialExpressionLinearInterpolate, 520, 260)
    final_rough.set_editor_property("const_a", 0.84)
    mel.connect_material_expressions(front_rough, "", final_rough, "B")
    mel.connect_material_expressions(is_front, "", final_rough, "Alpha")
    mel.connect_material_property(final_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    spec = add(unreal.MaterialExpressionConstant, 520, 380)
    spec.set_editor_property("r", 0.88)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_CarPaint_Master failed: {e}")

# ---------------------------------------------------------------------------
# 2. M_CarGlass_Master (Laminated Windshield with procedural Spiderweb Fracture!)
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_CarGlass_Master")
    mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    mat.set_editor_property("two_sided", True)

    def add(cls, x, y):
        return mel.create_material_expression(mat, cls, x, y)

    glass_col = add(unreal.MaterialExpressionVectorParameter, -720, -240)
    glass_col.set_editor_property("parameter_name", "BaseColor")
    glass_col.set_editor_property("default_value", unreal.LinearColor(0.05, 0.08, 0.12, 0.45))

    fracture = add(unreal.MaterialExpressionScalarParameter, -720, 80)
    fracture.set_editor_property("parameter_name", "Fracture")
    fracture.set_editor_property("default_value", 0.0)

    # Procedural spiderweb crack pattern in HLSL Custom node using ObjectPosition / WorldPosition
    custom_web = add(unreal.MaterialExpressionCustom, -460, 0)
    custom_web.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT1)
    custom_web.set_editor_property("code", """
float2 p = uv * 2.0 - 1.0;
float r = length(p);
float ang = atan2(p.y, p.x);
float rays = abs(sin(ang * 19.0 + sin(r * 14.0) * 0.7));
float rings = abs(sin(r * 26.0 + sin(ang * 7.0) * 1.4));
float crackRay = smoothstep(0.90, 0.99, 1.0 - rays) * smoothstep(1.2, 0.05, r);
float crackRing = smoothstep(0.86, 0.98, 1.0 - rings) * smoothstep(1.1, 0.08, r);
float frost = smoothstep(0.55, 0.0, r) * 0.45;
return saturate((max(crackRay, crackRing) + frost) * fracAmt);
""")
    # Set custom inputs: uv, fracAmt
    in_uv = unreal.CustomInput()
    in_uv.set_editor_property("input_name", "uv")
    in_frac = unreal.CustomInput()
    in_frac.set_editor_property("input_name", "fracAmt")
    custom_web.set_editor_property("inputs", [in_uv, in_frac])

    tex_coord = add(unreal.MaterialExpressionTextureCoordinate, -720, -40)
    mel.connect_material_expressions(tex_coord, "", custom_web, "uv")
    mel.connect_material_expressions(fracture, "", custom_web, "fracAmt")

    ice_col = add(unreal.MaterialExpressionConstant3Vector, -460, -240)
    ice_col.set_editor_property("constant", unreal.LinearColor(0.86, 0.93, 0.98, 1.0))

    final_gcol = add(unreal.MaterialExpressionLinearInterpolate, -140, -180)
    mel.connect_material_expressions(glass_col, "", final_gcol, "A")
    mel.connect_material_expressions(ice_col, "", final_gcol, "B")
    mel.connect_material_expressions(custom_web, "", final_gcol, "Alpha")
    mel.connect_material_property(final_gcol, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # Opacity: 0.46 intact -> 0.92 white frosted spiderweb
    final_op = add(unreal.MaterialExpressionLinearInterpolate, -140, 40)
    final_op.set_editor_property("const_a", 0.46)
    final_op.set_editor_property("const_b", 0.92)
    mel.connect_material_expressions(custom_web, "", final_op, "Alpha")
    mel.connect_material_property(final_op, "", unreal.MaterialProperty.MP_OPACITY)

    # Roughness: 0.04 crystal clear -> 0.68 shattered cracks
    final_gr = add(unreal.MaterialExpressionLinearInterpolate, -140, 180)
    final_gr.set_editor_property("const_a", 0.04)
    final_gr.set_editor_property("const_b", 0.68)
    mel.connect_material_expressions(custom_web, "", final_gr, "Alpha")
    mel.connect_material_property(final_gr, "", unreal.MaterialProperty.MP_ROUGHNESS)

    spec_g = add(unreal.MaterialExpressionConstant, -140, 300)
    spec_g.set_editor_property("r", 0.92)
    mel.connect_material_property(spec_g, "", unreal.MaterialProperty.MP_SPECULAR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_CarGlass_Master failed: {e}")

# ---------------------------------------------------------------------------
# 3. M_Honeycomb_Master (UN R94 Aluminum Foil Honeycomb VertexColor Shader)
# ---------------------------------------------------------------------------
try:
    mat, full_path = get_or_create_mat("/Game/Materials", "M_Honeycomb_Master")
    mat.set_editor_property("two_sided", True)

    def add(cls, x, y):
        return mel.create_material_expression(mat, cls, x, y)

    vc = add(unreal.MaterialExpressionVertexColor, -400, -80)
    mel.connect_material_property(vc, "", unreal.MaterialProperty.MP_BASE_COLOR)

    met = add(unreal.MaterialExpressionConstant, -200, 60)
    met.set_editor_property("r", 0.48)
    mel.connect_material_property(met, "", unreal.MaterialProperty.MP_METALLIC)

    rough = add(unreal.MaterialExpressionConstant, -200, 160)
    rough.set_editor_property("r", 0.49)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_Honeycomb_Master failed: {e}")

with open(REPORT_PATH, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)
unreal.log(f"[KineticShaders] COMPLETE: {json.dumps(report)}")
