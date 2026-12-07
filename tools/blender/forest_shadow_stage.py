"""Build the wooden shadow-puppet cabinet. Run with Blender --background --python."""

from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, rgb, roughness=.65, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*rgb, 1)
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    return mat


wood = material('Oiled walnut', (.25, .092, .035))
edge = material('Carved walnut', (.38, .16, .065))
dark = material('Walnut shadow and recess', (.095, .029, .015))
brass = material('Old brass', (.55, .31, .095), .37, .45)
cloth = material('Madderr-red folded cloth', (.43, .055, .075), .85)
paper = material('Warm muslin screen', (.94, .74, .44), .9)


def board(name, at, dimensions, mat, bevel=.025):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.name = name
    obj.scale = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    soft = obj.modifiers.new('Rounded edges', 'BEVEL')
    soft.width, soft.segments = bevel, 3
    obj.modifiers.new('Weighted highlights', 'WEIGHTED_NORMAL')
    return obj


for side in (-1, 1):
    x = side*1.02
    board('Pedestal foot', (x, 0, .115), (.19, .85, .23), wood)
    board('Cabinet upright', (x, -.01, 1.26), (.18, .65, 2.18), wood)
    board('Carved front molding', (x, -.368, 1.49), (.115, .07, 1.62), edge, .014)
    board('Upright brass cap', (x, -.407, 2.11), (.12, .027, .065), brass, .008)
    board('Lower door', (side*.47, -.315, .52), (.89, .085, .53), wood)
    board('Inset panel', (side*.47, -.374, .52), (.74, .035, .386), edge, .015)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=.042, location=(side*.11, -.41, .55))
    bpy.context.object.name = 'Drawer brass pull'
    bpy.context.object.data.materials.append(brass)

board('Recessed back', (0, .29, 1.23), (2.05, .13, 2.17), dark)
board('Base plinth', (0, -.01, .21), (2.32, .87, .16), edge)
board('Screen sill', (0, -.024, .89), (2.22, .82, .14), edge)
board('Carved lintel', (0, -.069, 2.21), (2.24, .70, .18), wood)
board('Roof crown', (0, -.04, 2.36), (2.40, .87, .13), edge)
board('Crown brass inlay', (0, -.475, 2.336), (2.13, .022, .022), brass, .006)
board('Screen brace', (0, -.23, 1.55), (1.94, .13, 1.27), dark, .015)

# The viewing plane is flat and faces -Y in Blender (+Z after glTF export).
screen = bpy.data.meshes.new('Muslin projection surface')
screen.from_pydata([(-.92, 0, -.57), (.92, 0, -.57), (.92, 0, .57), (-.92, 0, .57)], [], [(0, 1, 2, 3)])
display = bpy.data.objects.new('Shadow_Screen', screen)
bpy.context.collection.objects.link(display)
display.location = (0, -.305, 1.55)
display.data.materials.append(paper)


def curtain(side):
    strips = 72
    vertices, faces = [], []
    for s in range(strips + 1):
        t = s/strips
        x, y = -side*.925*t, .026*sin(tau*8*t)
        vertices.extend(((x, y, .015*cos(pi*t)), (x, y, 1.15)))
    for i in range(strips):
        a = i*2
        face = (a, a+2, a+3, a+1)
        faces.append(face if side < 0 else tuple(reversed(face)))
    mesh = bpy.data.meshes.new('Pleated velvet')
    mesh.from_pydata(vertices, [], faces)
    panel = bpy.data.objects.new('Curtain_Left' if side < 0 else 'Curtain_Right', mesh)
    bpy.context.collection.objects.link(panel)
    panel.location = (side*.92, -.391, .973)
    panel.data.materials.append(cloth)
    for polygon in mesh.polygons:
        polygon.use_smooth = True


curtain(-1)
curtain(1)
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/forest-shadow-stage.glb'), export_format='GLB', export_apply=True)
for screen in bpy.data.screens:
    for area in (area for area in screen.areas if area.type == 'VIEW_3D'):
        view = area.spaces.active
        view.shading.color_type = 'MATERIAL'
        view.region_3d.view_location = (0, 0, 1.25)
        view.region_3d.view_distance = 4.8
        view.region_3d.view_rotation = Vector((-.8, 4, -1.1)).to_track_quat('-Z', 'Y')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_suffix('.blend')))
