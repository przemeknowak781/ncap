import json
import os
import unreal

NCAP_ROOT = r"C:\Users\Shadow\.gemini\antigravity\scratch\ncap"
REPORT_PATH = os.path.join(NCAP_ROOT, "ue5", "Saved", "Logs", "kinetic_setup_report.json")

report = {
    "imported_bmw_meshes": [],
    "materials": [],
    "level": "",
    "errors": [],
}

asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
editor_asset_lib = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary

# 1. Enable AllowCPUAccess on all imported BMW M3 StaticMeshes
try:
    all_bmw_assets = editor_asset_lib.list_assets("/Game/Vehicles/BMW_M3", recursive=True)
    for asset_path in all_bmw_assets:
        obj = editor_asset_lib.load_asset(asset_path)
        if isinstance(obj, unreal.StaticMesh):
            obj.set_editor_property("allow_cpu_access", True)
            editor_asset_lib.save_loaded_asset(obj)
            report["imported_bmw_meshes"].append(asset_path)
    unreal.log(f"[KineticSetup] Enabled AllowCPUAccess on {len(report['imported_bmw_meshes'])} BMW M3 StaticMeshes")
except Exception as e:
    report["errors"].append(f"BMW CPU access failed: {e}")

# 2. Build M_CarPaint_Master (Fire Orange metallic car paint + VertexColor aDamage/aScrape/aFold)
try:
    pkg_path = "/Game/Materials"
    name = "M_CarPaint_Master"
    full_path = f"{pkg_path}/{name}"
    if editor_asset_lib.does_asset_exist(full_path):
        mat = editor_asset_lib.load_asset(full_path)
        mel.delete_all_material_expressions(mat)
    else:
        mat = asset_tools.create_asset(name, pkg_path, unreal.Material, unreal.MaterialFactoryNew())

    mat.set_editor_property("two_sided", True)

    def add_expr(cls, x, y):
        return mel.create_material_expression(mat, cls, x, y)

    base_param = add_expr(unreal.MaterialExpressionVectorParameter, -700, -200)
    base_param.set_editor_property("parameter_name", "BaseColor")
    base_param.set_editor_property("default_value", unreal.LinearColor(0.88, 0.22, 0.02, 1.0))

    vc = add_expr(unreal.MaterialExpressionVertexColor, -700, 120)

    # Fold/damage darkening: BaseColor * (1 - 0.55 * R)
    mul_dmg = add_expr(unreal.MaterialExpressionMultiply, -480, 40)
    mul_dmg.set_editor_property("const_b", 0.55)
    mel.connect_material_expressions(vc, "R", mul_dmg, "A")

    one_minus_dmg = add_expr(unreal.MaterialExpressionOneMinus, -320, 40)
    mel.connect_material_expressions(mul_dmg, "", one_minus_dmg, "")

    darkened_paint = add_expr(unreal.MaterialExpressionMultiply, -180, -140)
    mel.connect_material_expressions(base_param, "", darkened_paint, "A")
    mel.connect_material_expressions(one_minus_dmg, "", darkened_paint, "B")

    # Exposed brushed steel on physical scrape (VertexColor.G)
    steel_col = add_expr(unreal.MaterialExpressionConstant3Vector, -420, -40)
    steel_col.set_editor_property("constant", unreal.LinearColor(0.55, 0.58, 0.62, 1.0))

    lerp_col = add_expr(unreal.MaterialExpressionLinearInterpolate, 40, -120)
    mel.connect_material_expressions(darkened_paint, "", lerp_col, "A")
    mel.connect_material_expressions(steel_col, "", lerp_col, "B")
    mel.connect_material_expressions(vc, "G", lerp_col, "Alpha")
    mel.connect_material_property(lerp_col, "", unreal.MaterialProperty.MP_BASE_COLOR)

    # Metallic: 0.72 paint -> 0.96 exposed steel
    lerp_met = add_expr(unreal.MaterialExpressionLinearInterpolate, 40, 60)
    lerp_met.set_editor_property("const_a", 0.72)
    lerp_met.set_editor_property("const_b", 0.96)
    mel.connect_material_expressions(vc, "G", lerp_met, "Alpha")
    mel.connect_material_property(lerp_met, "", unreal.MaterialProperty.MP_METALLIC)

    # Roughness: 0.12 glossy clearcoat -> 0.56 scratched metal
    lerp_rough = add_expr(unreal.MaterialExpressionLinearInterpolate, 40, 200)
    lerp_rough.set_editor_property("const_a", 0.12)
    lerp_rough.set_editor_property("const_b", 0.56)
    mel.connect_material_expressions(vc, "G", lerp_rough, "Alpha")
    mel.connect_material_property(lerp_rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    spec = add_expr(unreal.MaterialExpressionConstant, 40, 320)
    spec.set_editor_property("r", 0.85)
    mel.connect_material_property(spec, "", unreal.MaterialProperty.MP_SPECULAR)

    mel.recompile_material(mat)
    editor_asset_lib.save_loaded_asset(mat)
    report["materials"].append(full_path)
except Exception as e:
    report["errors"].append(f"M_CarPaint_Master failed: {e}")

# 3. Assign imported BMW M3 meshes onto BMW_M3_GTS_SoftBody in /Game/Maps/KineticImpact_Main
try:
    level_path = "/Game/Maps/KineticImpact_Main"
    level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    level_sub.load_level(level_path)

    loaded_meshes = []
    for mp in report["imported_bmw_meshes"]:
        m = editor_asset_lib.load_asset(mp)
        if isinstance(m, unreal.StaticMesh):
            loaded_meshes.append(m)

    for actor in actor_sub.get_all_level_actors():
        if actor.get_actor_label() == "BMW_M3_GTS_SoftBody":
            if loaded_meshes:
                actor.set_editor_property("imported_car_meshes", loaded_meshes)
            break

    level_sub.save_current_level()
    report["level"] = level_path
except Exception as e:
    report["errors"].append(f"Level update failed: {e}")

with open(REPORT_PATH, "w", encoding="utf-8") as f:
    json.dump(report, f, indent=2)

unreal.log(f"[KineticSetup] FINISH COMPLETE: {json.dumps(report)}")
