#!/usr/bin/env python3
"""
Aetherion Canonical Blender Master -> Dual Target Exporter (Web GLB + UE 5.9 FBX)
Запуск в Blender 4.2+ / 4.5+ (headless):
  blender -b keeper_master.blend --python export_keeper_dual.py -- \
    --out-dir ./exports --setting fantasy

Назначение:
  1. Проверяет единицы сцены (Metric, scale 1.0, 1 unit = 1 meter), масштаб объектов
     и обязательные 52 ARKit shape keys на меше `FaceMesh`.
  2. Экспортирует Web/iPhone GLB (LOD2, <= 22k tris, WebP textures, Y-up glTF 2.0,
     Draco отключён для morph targets).
  3. Экспортирует Unreal Engine 5.9 FBX (LOD0, метры сцены в FBX unit metadata, -Y-forward / Z-up, без leaf bones, с полным набором Shape Keys).

Статус: интегрированный экспортёр. Технический roundtrip не подтверждает качество
или готовность настоящей головы: 3D-мастер ещё требуется от художника.
Для надёжного CLI exit code используйте --python-exit-code 1 перед --python.
"""

import argparse
import csv
import json
import sys
from pathlib import Path

try:
    import bpy
except ImportError:
    print("Этот скрипт должен запускаться внутри Blender: blender -b master.blend --python export_keeper_dual.py")
    sys.exit(1)

# The artist handoff CSV is the single channel authority (52 ARKit names).
MORPH_MAP = Path(__file__).with_name("keeper-morph-map.csv")
REQUIRED_MORPHS = [row["arkit_morph"] for row in csv.DictReader(MORPH_MAP.open(encoding="utf-8-sig"))]
if len(REQUIRED_MORPHS) != 52 or len(set(REQUIRED_MORPHS)) != 52:
    raise ValueError("Morph map must contain exactly 52 unique ARKit channels")

SETTING_COLLECTIONS = {
    "fantasy": "Overlay_Fantasy",
    "cyberpunk": "Overlay_Cyberpunk",
    "postapoc": "Overlay_PostApoc",
    "horror": "Overlay_CosmicHorror",
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--setting", choices=list(SETTING_COLLECTIONS.keys()) + ["base"], default="base")
    return parser.parse_args(argv)


def validate_master_scene():
    scene = bpy.context.scene
    assert scene.unit_settings.system == "METRIC", "Сцена должна быть в METRIC (1 Blender unit = 1 m)"
    assert abs(scene.unit_settings.scale_length - 1.0) < 1e-4, "scale_length должен быть 1.0"

    face = bpy.data.objects.get("FaceMesh")
    assert face is not None and face.type == "MESH", "Отсутствует обязательный объект FaceMesh"
    assert face.data.shape_keys is not None, "У FaceMesh отсутствуют Shape Keys"

    key_names = set(face.data.shape_keys.key_blocks.keys())
    missing = [m for m in REQUIRED_MORPHS if m not in key_names]
    assert not missing, f"В FaceMesh не хватает обязательных морфов web/keeper.js: {missing}"

    for obj_name in ("FaceMesh", "EyeballLeft", "EyeballRight", "TeethUpper", "TeethLower", "Tongue"):
        obj = bpy.data.objects.get(obj_name)
        assert obj is not None, f"Отсутствует обязательный анатомический меш: {obj_name}"
        sx, sy, sz = obj.scale
        assert all(abs(s - 1.0) < 1e-3 for s in (sx, sy, sz)), f"Не применён Scale (Ctrl+A) на {obj_name}"


def resolve_scope(collection_names):
    objects = {}
    for cname in collection_names:
        col = bpy.data.collections.get(cname)
        if col is None or not col.all_objects:
            raise ValueError(f"Missing or empty export collection: {cname}")
        for obj in col.all_objects:
            if obj.name not in bpy.context.view_layer.objects:
                raise ValueError(f"Object excluded from active view layer: {obj.name}")
            if obj.hide_viewport or obj.hide_get() or obj.hide_select:
                raise ValueError(f"Hidden or unselectable export object: {obj.name}")
            objects[obj.name] = obj
    meshes = [o for o in objects.values() if o.type == "MESH"]
    if not meshes:
        raise ValueError("Export scope contains no meshes")
    faces = [o for o in meshes if o.data.shape_keys and
             set(REQUIRED_MORPHS).issubset(o.data.shape_keys.key_blocks.keys())]
    if not faces:
        raise ValueError("Each target LOD must contain a face with all 52 morphs")
    for obj in meshes:
        if any(abs(v - 1) > 1e-3 for v in obj.scale):
            raise ValueError(f"Unapplied scale: {obj.name}")
        if obj.data.shape_keys:
            for key in obj.data.shape_keys.key_blocks[1:]:
                if abs(key.value) > 1e-6:
                    raise ValueError(f"Non-neutral morph: {obj.name}/{key.name}")
    return list(objects.values())


def collections_for(lod, setting):
    names = ["Keeper_Rig", lod]
    if setting in SETTING_COLLECTIONS:
        names.append(SETTING_COLLECTIONS[setting])
    return names


def select_collection_hierarchy(collection_names):
    objects = resolve_scope(collection_names)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    return objects


def export_web_glb(out_path: Path, setting: str):
    collections = collections_for("Keeper_LOD2_Web", setting)
    select_collection_hierarchy(collections)
    result = bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_animations=False,
        export_yup=True,
        export_apply=False,          # Сохраняем armature и shape keys
        export_morph=True,
        export_morph_normal=True,
        export_morph_tangent=False,  # Экономия веса на iPhone
        export_skins=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=82,
        export_draco_mesh_compression_enable=False,
    )
    if result != {"FINISHED"} or not out_path.is_file():
        raise RuntimeError(f"GLB export failed: {result}")


def export_ue5_fbx(out_path: Path, setting: str):
    collections = collections_for("Keeper_LOD0_UE", setting)
    select_collection_hierarchy(collections)
    result = bpy.ops.export_scene.fbx(
        filepath=str(out_path),
        use_selection=True,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options="FBX_SCALE_UNITS",  # 1m Blender -> 100cm UE5
        axis_forward="-Y",
        axis_up="Z",
        use_mesh_modifiers=False,               # Обязательно False для сохранения Shape Keys
        mesh_smooth_type="FACE",
        add_leaf_bones=False,
        bake_anim=False,
        path_mode="COPY",
        embed_textures=False,                   # В UE текстуры импортируются отдельно (BC7/VT)
    )

    if result != {"FINISHED"} or not out_path.is_file():
        raise RuntimeError(f"FBX export failed: {result}")


def main():
    args = parse_args()
    bpy.context.view_layer.update()
    validate_master_scene()
    web = resolve_scope(collections_for("Keeper_LOD2_Web", args.setting))
    ue = resolve_scope(collections_for("Keeper_LOD0_UE", args.setting))
    tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons)
               for o in web if o.type == "MESH")
    if tris > 22000:
        raise ValueError(f"Web hard ceiling exceeded: {tris} > 22000 triangles")
    suffix = f"_{args.setting}" if args.setting != "base" else ""
    outputs = [args.out_dir / f"gm_elder_head{suffix}_web.glb",
               args.out_dir / f"SK_Keeper_Elder{suffix}_UE59.fbx"]
    if any(p.exists() for p in outputs):
        raise FileExistsError("Refusing to overwrite retained exports; choose a new --out-dir")
    selected = list(bpy.context.selected_objects)
    active = bpy.context.view_layer.objects.active
    args.out_dir.mkdir(parents=True, exist_ok=True)
    try:
        export_web_glb(outputs[0], args.setting)
        export_ue5_fbx(outputs[1], args.setting)
    finally:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in selected:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = active
    print(json.dumps({"operation": "keeper_dual_export", "status": "exported",
                      "blender": bpy.app.version_string, "web_triangles": tris,
                      "web_objects": [o.name for o in web], "ue_objects": [o.name for o in ue],
                      "outputs": [{"path": str(p), "bytes": p.stat().st_size} for p in outputs]}))


if __name__ == "__main__":
    main()
