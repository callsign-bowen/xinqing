"""Prepare the instanced web camp and smaller mobile lunar models (requires Pillow)."""
from collections import defaultdict
import io
import json
from pathlib import Path
import struct

from PIL import Image

MODELS = Path(__file__).resolve().parents[1] / "public/models"
INSTANCING = "EXT_mesh_gpu_instancing"
TRANSFORMS = {
    "TRANSLATION": (0, 0, 0),
    "ROTATION": (0, 0, 0, 1),
    "SCALE": (1, 1, 1),
}


def pad(data, fill=b"\0"):
    return data + fill * (-len(data) % 4)


def instance_rocks(gltf, binary):
    """Write rock transforms as instance attributes instead of separate GLTF nodes."""
    nodes = gltf["nodes"]
    meshes = gltf["meshes"]
    if INSTANCING in gltf.get("extensionsUsed", []):
        return
    if any(node.get("children") for node in nodes) or gltf.get("skins") or gltf.get("animations") or len(gltf["scenes"]) != 1:
        raise ValueError("Expected the static camp with a flat node list")
    scene = gltf["scenes"][0]
    groups = defaultdict(list)
    kept = []
    for index in scene["nodes"]:
        node = nodes[index]
        mesh = node.get("mesh")
        if mesh is not None and meshes[mesh]["name"].startswith("Icosphere."):
            if node.keys() - {"mesh", "name", "translation", "rotation", "scale"}:
                raise ValueError("Unexpected transform or metadata on a rock node")
            groups[mesh].append(node)
        else:
            kept.append(node)
    for mesh, rocks in groups.items():
        attributes = {}
        for semantic, default in TRANSFORMS.items():
            values = [node.get(semantic.lower(), default) for node in rocks]
            data = b"".join(struct.pack(f"<{len(default)}f", *value) for value in values)
            view = len(gltf["bufferViews"])
            gltf["bufferViews"].append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(data)})
            binary.extend(data)
            attributes[semantic] = len(gltf["accessors"])
            gltf["accessors"].append({
                "bufferView": view, "componentType": 5126,
                "count": len(rocks), "type": f"VEC{len(default)}",
            })
        kept.append({
            "name": f"Lunar rock field | {meshes[mesh]['name']}", "mesh": mesh,
            "extensions": {INSTANCING: {"attributes": attributes}},
        })
    gltf["nodes"] = kept
    scene["nodes"] = list(range(len(kept)))
    for key in ("extensionsUsed", "extensionsRequired"):
        gltf.setdefault(key, []).append(INSTANCING)


def thin_rock_instances(gltf):
    """Map each rock attribute's buffer view to the records kept for mobile."""
    strides = {}
    small_rocks = {f"Icosphere.{index:03}" for index in range(24, 29)}
    for node in gltf["nodes"]:
        extension = node.get("extensions", {}).get(INSTANCING)
        if not extension:
            continue
        stride = 6 if gltf["meshes"][node["mesh"]]["name"] in small_rocks else 2
        for index in extension["attributes"].values():
            accessor = gltf["accessors"][index]
            width = int(accessor["type"][-1]) * 4
            count = accessor["count"]
            strides[accessor["bufferView"]] = (width, count, stride)
            accessor["count"] = len(range(0, count, stride))
    return strides


def prepare_model(source, target, *, camp=False, mobile=False):
    glb = source.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", glb)
    json_length, json_type = struct.unpack_from("<I4s", glb, 12)
    bin_length, bin_type = struct.unpack_from("<I4s", glb, 20 + json_length)
    if (magic, version, total, json_type, bin_type) != (b"glTF", 2, len(glb), b"JSON", b"BIN\0"):
        raise ValueError(f"Unexpected GLB structure: {source}")
    gltf = json.loads(glb[20:20 + json_length])
    start = 28 + json_length
    binary = bytearray(glb[start:start + bin_length])
    if camp:
        instance_rocks(gltf, binary)
    strides = thin_rock_instances(gltf) if camp and mobile else {}
    image_views = {image["bufferView"]: image["mimeType"] for image in gltf.get("images", [])}
    resized = bytearray()
    for index, view in enumerate(gltf["bufferViews"]):
        offset = view.get("byteOffset", 0)
        content = binary[offset:offset + view["byteLength"]]
        if index in strides:
            width, count, stride = strides[index]
            content = b"".join(content[i * width:(i + 1) * width] for i in range(0, count, stride))
        if mobile and index in image_views:
            with Image.open(io.BytesIO(content)) as texture:
                texture.thumbnail((1536, 1536), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                if image_views[index] == "image/jpeg":
                    texture.save(out, "JPEG", quality=86, optimize=True)
                elif image_views[index] == "image/png":
                    texture.save(out, "PNG", optimize=True)
                if out.getbuffer().nbytes and out.getbuffer().nbytes < len(content):
                    content = out.getvalue()
        view["byteOffset"] = len(resized)
        view["byteLength"] = len(content)
        resized.extend(pad(content))
    gltf["buffers"][0]["byteLength"] = len(resized)
    manifest = pad(json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), b" ")
    target.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(manifest) + len(resized))
                       + struct.pack("<I4s", len(manifest), b"JSON") + manifest
                       + struct.pack("<I4s", len(resized), b"BIN\0") + resized)
    print(f"{source.name}: {len(glb):,} -> {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    web_camp = MODELS / "lunar-camp-web.glb"
    prepare_model(web_camp, web_camp, camp=True)
    prepare_model(web_camp, MODELS / "lunar-camp-mobile.glb", camp=True, mobile=True)
    prepare_model(MODELS / "lunar-astronaut-actions.glb", MODELS / "lunar-astronaut-mobile.glb", mobile=True)
