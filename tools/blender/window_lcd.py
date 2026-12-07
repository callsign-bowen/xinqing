"""Model the quiet-window wall-mounted LCD. Run with Blender --background --python."""

from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness, metal=0, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Emission Color'].default_value = mat.diffuse_color
    shader.inputs['Emission Strength'].default_value = emission
    return mat


frame = material('Satin graphite bezel', (.026, .027, .028), .38, .24)
back = material('Graphite case and mount', (.043, .04, .036), .66)
glass = material('Muted anti-glare LCD', (.028, .036, .047), .31, .08, .18)
indicator = material('Amber standby light', (.65, .25, .055), .38, emission=.45)


def box(name, at, size, mat, bevel):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.name, obj.scale = name, size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('Rounded edges', 'BEVEL')
        mod.width, mod.segments = bevel, 3
        obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    return obj


# The display faces Blender -Y, or +Z after glTF export. Units are metres.
box('Hidden wall plate', (0, .018, 0), (.73, .034, .39), back, .007)
box('Slim LCD housing', (0, -.027, 0), (2.76, .066, 1.562), frame, .013)
box('Rear electronics module', (0, .014, -.22), (1.86, .043, .76), back, .012)
box('Narrow lower bezel', (0, -.06, -.774), (2.725, .018, .028), back, .006)
box('Standby indicator', (.017, -.07, -.776), (.030, .003, .003), indicator, 0)

width = 2.715
height = width * 9 / 16
screen = bpy.data.meshes.new('16:9 panel')
screen.from_pydata([(-width/2, 0, -height/2), (width/2, 0, -height/2),
                    (width/2, 0, height/2), (-width/2, 0, height/2)], [], [(0, 1, 2, 3)])
display = bpy.data.objects.new('LCD_Screen', screen)
bpy.context.collection.objects.link(display)
display.location.y = -.062
display.data.materials.append(glass)

bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/window-lcd.glb'), export_format='GLB', export_apply=True)
for screen in bpy.data.screens:
    for area in (area for area in screen.areas if area.type == 'VIEW_3D'):
        view = area.spaces.active
        view.shading.color_type = 'MATERIAL'
        view.region_3d.view_location = (0, 0, 0)
        view.region_3d.view_distance = 4.0
        view.region_3d.view_rotation = Vector((-.9, 3, -.45)).to_track_quat('-Z','Y')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_suffix('.blend')))
