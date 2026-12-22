#!/usr/bin/env python3
"""
Aetherion 3D Keeper GLB Validator (v1.1, static metrics only)
Проверяет бинарный .glb ассет 3D-ведущего по контракту Aetherion:
- версия glTF 2.0, размер файла, бюджет треугольников и вершин;
- реальный 3D-объём (bounding box Z/X, проверка на плоский 2.5D-рельеф);
- наличие раздельных мешей анатомии (голова/кожа, глаза/глазные яблоки, зубы/язык, волосы/борода);
- покрытие 33 базовых морфов web/keeper.js и 52 ARKit blendshapes;
- PBR-материалы (обнаружение unlit / Emission=1 плоского запечённого света);
- встроенные текстуры и оценка видеопамяти (VRAM).

Запуск:
  python3 validate_keeper_glb.py path/to/gm_elder_head.glb [--json out.json]
"""

import argparse
import json
import math
import struct
import sys
from pathlib import Path

CURRENT_33_KEEPER_MORPHS = [
    "jawOpen", "mouthFunnel", "mouthPucker", "mouthClose", "browInnerUp",
    "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight",
    "mouthFrownLeft", "mouthFrownRight", "browDownLeft", "browDownRight",
    "browOuterUpLeft", "browOuterUpRight", "eyeBlinkLeft", "eyeBlinkRight",
    "eyeSquintLeft", "eyeSquintRight", "eyeWideLeft", "eyeWideRight",
    "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight",
    "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight",
    "eyeLookUpLeft", "eyeLookUpRight", "eyeLookDownLeft", "eyeLookDownRight",
]

FULL_52_ARKIT_MORPHS = CURRENT_33_KEEPER_MORPHS + [
    "jawForward", "jawLeft", "jawRight",
    "mouthLeft", "mouthRight", "mouthDimpleLeft", "mouthDimpleRight",
    "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper",
    "mouthPressLeft", "mouthPressRight", "mouthLowerDownLeft", "mouthLowerDownRight",
    "mouthUpperUpLeft", "mouthUpperUpRight", "cheekPuff", "tongueOut",
]


def parse_glb(path: Path):
    """Read a self-contained, uncompressed GLB; reject malformed lengths/references."""
    data = path.read_bytes()
    if len(data) < 20:
        raise ValueError("Файл слишком мал для GLB")
    magic, version, total_length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or total_length != len(data):
        raise ValueError("Invalid GLB magic/version/declared file length")
    offset, chunks = 12, []
    while offset < len(data):
        if len(data) - offset < 8:
            raise ValueError("Truncated GLB chunk header")
        size, kind = struct.unpack_from("<I4s", data, offset)
        offset += 8
        if size % 4 or size > len(data) - offset:
            raise ValueError("Invalid GLB chunk alignment/length")
        chunks.append((kind, data[offset:offset + size]))
        offset += size
    if not chunks or chunks[0][0] != b"JSON" or sum(k == b"JSON" for k, _ in chunks) != 1:
        raise ValueError("GLB requires one first JSON chunk")
    if sum(k == b"BIN\x00" for k, _ in chunks) > 1:
        raise ValueError("Duplicate BIN chunk")
    gltf = json.loads(chunks[0][1].decode("utf-8"))
    binary = next((v for k, v in chunks if k == b"BIN\x00"), b"")
    if not isinstance(gltf, dict) or gltf.get("asset", {}).get("version") != "2.0":
        raise ValueError("Expected glTF asset.version 2.0")
    buffers = gltf.get("buffers", [])
    if len(buffers) != 1 or "uri" in buffers[0]:
        raise ValueError("Only self-contained single-buffer GLB is supported")
    length = buffers[0].get("byteLength")
    if type(length) is not int or length < 0 or not length <= len(binary) <= length + 3:
        raise ValueError("BIN and buffer byteLength disagree")
    for view in gltf.get("bufferViews", []):
        start, count = view.get("byteOffset", 0), view.get("byteLength")
        if view.get("buffer", 0) != 0 or type(start) is not int or type(count) is not int or start < 0 or count < 0 or start + count > length:
            raise ValueError("bufferView outside embedded buffer")
        if view.get("extensions", {}).get("EXT_meshopt_compression"):
            raise ValueError("Meshopt requires a decoder; static audit cannot claim decoded metrics")
    return version, len(data), gltf, binary


def accessor_values(gltf, binary, index):
    accessors, views = gltf.get("accessors", []), gltf.get("bufferViews", [])
    if type(index) is not int or not 0 <= index < len(accessors):
        raise ValueError("Invalid accessor reference")
    acc = accessors[index]
    formats = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
    components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
    if acc.get("componentType") not in formats or acc.get("type") not in components:
        raise ValueError("Unsupported accessor component/type")
    width = components[acc["type"]]
    fmt = "<" + formats[acc["componentType"]] * width
    count = acc.get("count")
    if type(count) is not int or count <= 0:
        raise ValueError("Invalid accessor count")

    def read_view(reference, offset, amount, row_format, allow_stride=True):
        if type(reference) is not int or not 0 <= reference < len(views):
            raise ValueError("Invalid accessor bufferView")
        view = views[reference]
        size = struct.calcsize(row_format)
        stride = view.get("byteStride", size) if allow_stride else size
        if type(offset) is not int or offset < 0 or type(stride) is not int or stride < size:
            raise ValueError("Invalid accessor offset/stride")
        if offset + (amount - 1) * stride + size > view["byteLength"]:
            raise ValueError("Accessor exceeds bufferView")
        start = view.get("byteOffset", 0) + offset
        return [struct.unpack_from(row_format, binary, start + i * stride) for i in range(amount)]

    if "bufferView" in acc:
        values = read_view(acc["bufferView"], acc.get("byteOffset", 0), count, fmt)
    elif "sparse" in acc:
        values = [(0,) * width] * count
    else:
        raise ValueError("Accessor has no bufferView or sparse data")
    sparse = acc.get("sparse")
    if sparse:
        amount = sparse.get("count")
        if type(amount) is not int or not 0 < amount <= count:
            raise ValueError("Invalid sparse count")
        indices, replacements = sparse["indices"], sparse["values"]
        component = indices.get("componentType")
        if component not in (5121, 5123, 5125):
            raise ValueError("Invalid sparse index type")
        rows = read_view(indices["bufferView"], indices.get("byteOffset", 0), amount, "<" + formats[component], False)
        changed = read_view(replacements["bufferView"], replacements.get("byteOffset", 0), amount, fmt, False)
        previous = -1
        for (position,), row in zip(rows, changed):
            if not previous < position < count:
                raise ValueError("Sparse indices must be ordered, unique and in range")
            values[position] = row
            previous = position
    if any(not math.isfinite(v) for row in values for v in row):
        raise ValueError("Nonfinite accessor data")
    return values


def parse_png_dimensions(raw: bytes):
    if len(raw) >= 24 and raw[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack_from(">II", raw, 16)
        return w, h
    return None, None


def audit_glb(path: Path, profile: str = "mobile_web"):
    if profile not in ("mobile_web", "desktop_ue"):
        raise ValueError("Unknown profile")
    version, file_bytes, gltf, bin_chunk = parse_glb(path)

    for image in gltf.get("images", []):
        reference = image.get("bufferView")
        if "uri" in image or type(reference) is not int or not 0 <= reference < len(gltf.get("bufferViews", [])):
            raise ValueError("Images must reference an embedded bufferView")
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])
    meshes = gltf.get("meshes", [])
    nodes = gltf.get("nodes", [])
    materials = gltf.get("materials", [])
    images = gltf.get("images", [])

    total_verts = 0
    total_tris = 0
    mesh_reports = []
    all_morphs = set()
    face_bbox = None
    overall_min = [math.inf, math.inf, math.inf]
    overall_max = [-math.inf, -math.inf, -math.inf]

    if not meshes:
        raise ValueError("GLB has no geometry")
    for m_idx, mesh in enumerate(meshes):
        m_name = mesh.get("name", f"mesh_{m_idx}")
        m_verts = 0
        m_tris = 0
        morph_names = mesh.get("extras", {}).get("targetNames", [])
        m_min = [math.inf, math.inf, math.inf]
        m_max = [-math.inf, -math.inf, -math.inf]

        verified_morphs = set()
        for prim in mesh.get("primitives", []):
            if prim.get("mode", 4) != 4:
                raise ValueError("Only TRIANGLES primitives are supported")
            if "KHR_draco_mesh_compression" in prim.get("extensions", {}):
                raise ValueError("Draco requires decoding before static audit")
            material = prim.get("material")
            if material is not None and (type(material) is not int or not 0 <= material < len(materials)):
                raise ValueError("Invalid primitive material reference")
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                raise ValueError("Primitive requires POSITION")
            pos_idx = attrs.get("POSITION")
            if pos_idx is not None:
                accessor_values(gltf, bin_chunk, pos_idx)
                acc = accessors[pos_idx]
                if acc.get("type") != "VEC3" or acc.get("componentType") != 5126:
                    raise ValueError("POSITION must be FLOAT VEC3")
                points = accessor_values(gltf, bin_chunk, pos_idx)
                acc = dict(acc, min=[min(p[i] for p in points) for i in range(3)], max=[max(p[i] for p in points) for i in range(3)])
                m_verts += len(points)
                if "min" in acc and "max" in acc:
                    for i in range(3):
                        m_min[i] = min(m_min[i], acc["min"][i])
                        m_max[i] = max(m_max[i], acc["max"][i])
                        overall_min[i] = min(overall_min[i], acc["min"][i])
                        overall_max[i] = max(overall_max[i], acc["max"][i])
            if "indices" in prim:
                idx_acc = accessors[prim["indices"]]
                indices = accessor_values(gltf, bin_chunk, prim["indices"])
                if idx_acc.get("type") != "SCALAR" or idx_acc.get("componentType") not in (5121, 5123, 5125) or len(indices) % 3:
                    raise ValueError("Invalid triangle indices")
                if any(i[0] >= len(points) for i in indices):
                    raise ValueError("Triangle index outside POSITION")
                m_tris += len(indices) // 3
            else:
                if pos_idx is None or len(points) % 3:
                    raise ValueError("Missing POSITION or incomplete unindexed triangle")
                m_tris += len(points) // 3

            if not morph_names and prim.get("targets"):
                morph_names = [f"target_{i}" for i in range(len(prim["targets"]))]

            targets = prim.get("targets", [])
            if morph_names and len(morph_names) != len(targets):
                raise ValueError("targetNames count differs from actual morph targets")
            if len(set(morph_names)) != len(morph_names):
                raise ValueError("Duplicate morph target names")
            for name, target in zip(morph_names, targets):
                if "POSITION" in target:
                    delta_acc = accessors[target["POSITION"]]
                    if delta_acc.get("type") != "VEC3" or delta_acc.get("componentType") != 5126:
                        raise ValueError("Morph POSITION must be FLOAT VEC3")
                    deltas = accessor_values(gltf, bin_chunk, target["POSITION"])
                    if len(deltas) != len(points):
                        raise ValueError("Morph POSITION count differs from base")
                    if any(value != 0 for row in deltas for value in row):
                        verified_morphs.add(name)
        all_morphs.update(verified_morphs)
        total_verts += m_verts
        total_tris += m_tris

        dims = [round(m_max[i] - m_min[i], 4) for i in range(3)] if math.isfinite(m_min[0]) else None
        report_item = {
            "name": m_name,
            "vertices": m_verts,
            "triangles": m_tris,
            "morph_count": len(morph_names),
            "nonzero_position_morph_count": len(verified_morphs),
            "bbox_size_xyz": dims,
        }
        mesh_reports.append(report_item)
        if "face" in m_name.lower() or "head" in m_name.lower() or "elder" in m_name.lower():
            if face_bbox is None or m_verts > face_bbox["vertices"]:
                face_bbox = {"name": m_name, "vertices": m_verts, "dims": dims}

    overall_dims = [round(overall_max[i] - overall_min[i], 4) for i in range(3)] if math.isfinite(overall_min[0]) else None

    # Check materials
    unlit_or_flat_materials = []
    mat_reports = []
    for mat in materials:
        name = mat.get("name", "unnamed")
        exts = list(mat.get("extensions", {}).keys())
        emissive = mat.get("emissiveFactor", [0, 0, 0])
        pbr = mat.get("pbrMetallicRoughness", {})
        has_normal = "normalTexture" in mat
        has_mr_tex = "metallicRoughnessTexture" in pbr
        is_unlit = "KHR_materials_unlit" in exts
        is_full_emissive = any(v >= 0.85 for v in emissive) or (
            "emissiveTexture" in mat and not has_normal
        )
        if is_unlit or is_full_emissive:
            unlit_or_flat_materials.append(name)
        mat_reports.append({
            "name": name,
            "unlit": is_unlit,
            "emissive_factor": emissive,
            "has_normal_map": has_normal,
            "has_metallic_roughness_map": has_mr_tex,
            "extensions": exts,
        })

    # Check embedded images and approximate uncompressed RGBA8 VRAM
    image_reports = []
    est_vram_mb = 0.0
    vram_complete = True
    for idx, img in enumerate(images):
        mime = img.get("mimeType", "unknown")
        bv_idx = img.get("bufferView")
        byte_len = 0
        w = h = None
        if bv_idx is not None:
            bv = buffer_views[bv_idx]
            byte_len = bv.get("byteLength", 0)
            off = bv.get("byteOffset", 0)
            raw = bin_chunk[off:off + byte_len]
            if mime == "image/png":
                w, h = parse_png_dimensions(raw)
        if w and h:
            # RGBA8 + mipmaps (~1.33x)
            est_vram_mb += (w * h * 4 * 1.333) / (1024 * 1024)
        if not (w and h):
            vram_complete = False
        image_reports.append({
            "index": idx,
            "name": img.get("name", f"image_{idx}"),
            "mimeType": mime,
            "encoded_kb": round(byte_len / 1024, 1),
            "resolution": f"{w}x{h}" if w and h else "unknown",
        })

    # Anatomy checks by mesh/node naming
    # Names provide anatomy hints only when attached to actual nonempty geometry.
    anatomical = []
    for idx, report in enumerate(mesh_reports):
        if report["vertices"] and report["triangles"]:
            linked_names = [n.get("name", "") for n in nodes if n.get("mesh") == idx]
            anatomical.append((" ".join([report["name"]] + linked_names).lower(), report))
    lower_names = " ".join(name for name, _ in anatomical)
    has_teeth = any(k in lower_names for k in ("teeth", "tooth", "dental", "jaw_teeth"))
    has_tongue = "tongue" in lower_names
    eye_evidence = [{"names": name, "bbox_size_xyz": report["bbox_size_xyz"]} for name, report in anatomical
                    if any(k in name for k in ("eyeball", "eye_l", "eye_r", "cornea", "sclera"))
                    and report["bbox_size_xyz"] and all(d > 0 for d in report["bbox_size_xyz"])]
    has_eyeballs = bool(eye_evidence)
    has_beard_or_hair = any(k in lower_names for k in ("beard", "hair", "brow_cards", "groom"))

    missing_33 = [m for m in CURRENT_33_KEEPER_MORPHS if m not in all_morphs]
    missing_52 = [m for m in FULL_52_ARKIT_MORPHS if m not in all_morphs]

    # Volumetric depth check (Z/X ratio for real 3D head should be >= 0.75; relief grid is flat/shallow)
    face_z_x_ratio = None
    if face_bbox and face_bbox["dims"] and face_bbox["dims"][0] > 0:
        face_z_x_ratio = round(face_bbox["dims"][2] / face_bbox["dims"][0], 3)

    # Budget gates
    max_file_mb = 8.0 if profile == "mobile_web" else 40.0
    max_tris = 25000 if profile == "mobile_web" else 120000

    gates = {
        "gltf_v2": version == 2,
        "file_size_within_budget": (file_bytes / (1024 * 1024)) <= max_file_mb,
        "triangles_within_budget": total_tris <= max_tris,
        "all_33_keeper_morphs_present": len(missing_33) == 0,
        "all_52_arkit_morphs_present": len(missing_52) == 0,
        "volumetric_3d_head_profile": (face_z_x_ratio is not None and face_z_x_ratio >= 0.70),
        "pbr_lit_skin_not_flat_emissive": bool(materials) and len(unlit_or_flat_materials) == 0,
        "mouth_interior_teeth_and_tongue": has_teeth and has_tongue,
        "separate_3d_eyeballs": has_eyeballs,
        "separate_hair_or_beard_geometry": has_beard_or_hair,
    }

    failed_gates = [k for k, v in gates.items() if not v]

    return {
        "audit_level": "static_metrics_only",
        "limitations": ["Anatomy names and local-space depth are static hints, not visual anatomy acceptance.",
                        "No scene transforms, occlusion, lip sync, GPU memory or device FPS acceptance.",
                        "Morph coverage requires real nonzero POSITION deltas; it does not prove correct facial motion.",
                        "Draco and Meshopt must be decoded before this audit; dense and sparse accessors are supported."],
        "eye_geometry_evidence": eye_evidence,
        "file": str(path),
        "profile": profile,
        "gltf_version": version,
        "file_size_bytes": file_bytes,
        "file_size_mb": round(file_bytes / (1024 * 1024), 2),
        "totals": {
            "nodes": len(nodes),
            "meshes": len(meshes),
            "vertices": total_verts,
            "triangles": total_tris,
            "unique_morph_targets": len(all_morphs),
            "estimated_texture_vram_mb_rgba8_mips": round(est_vram_mb, 2) if vram_complete else None,
            "texture_vram_estimate_complete": vram_complete,
        },
        "overall_bbox_size_xyz": overall_dims,
        "face_mesh_bbox": face_bbox,
        "face_depth_to_width_ratio_z_over_x": face_z_x_ratio,
        "meshes": mesh_reports,
        "materials": mat_reports,
        "images": image_reports,
        "missing_33_keeper_morphs": missing_33,
        "missing_52_arkit_morphs": missing_52,
        "unlit_or_flat_emissive_materials": unlit_or_flat_materials,
        "gates": gates,
        "passed": len(failed_gates) == 0,
        "failed_gates": failed_gates,
    }


def main():
    parser = argparse.ArgumentParser(description="Validate Aetherion 3D Keeper GLB")
    parser.add_argument("glb_path", type=Path, help="Path to .glb file")
    parser.add_argument("--profile", choices=["mobile_web", "desktop_ue"], default="mobile_web")
    parser.add_argument("--json", dest="json_out", type=Path, default=None)
    args = parser.parse_args()

    try:
        result = audit_glb(args.glb_path, args.profile)
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError, struct.error) as exc:
        result = {"passed": False, "audit_level": "static_metrics_only", "failed_gates": ["valid_glb_input"], "error": str(exc)}
        if args.json_out:
            args.json_out.parent.mkdir(parents=True, exist_ok=True)
            args.json_out.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Invalid/unsupported GLB: {exc}", file=sys.stderr)
        return 2

    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print("Audit level: static metrics only; rendered/device acceptance remains required")
    print(f"File: {result['file']} ({result['file_size_mb']} MB, glTF v{result['gltf_version']})")
    print(f"Geometry: {result['totals']['vertices']} verts, {result['totals']['triangles']} tris, {result['totals']['unique_morph_targets']} morphs")
    print(f"Face BBox Z/X ratio: {result['face_depth_to_width_ratio_z_over_x']} (target >= 0.70 for full 3D profile)")
    print(f"Estimated Texture VRAM (RGBA8+mips): {result['totals']['estimated_texture_vram_mb_rgba8_mips']} MB")
    print("Gates:")
    for k, v in result["gates"].items():
        print(f"  [{'PASS' if v else 'FAIL'}] {k}")
    print(f"Overall: {'PASS' if result['passed'] else 'FAIL'} ({len(result['failed_gates'])} failed gates)")
    sys.exit(0 if result["passed"] else 2)


if __name__ == "__main__":
    sys.exit(main())
