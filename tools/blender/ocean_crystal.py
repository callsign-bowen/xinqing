"""Model the ocean theater prop. Run with Blender --background --python this file."""

from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)


def color(hex_code):
    encoded = [int(hex_code[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x < .04045 else ((x + .055) / 1.055)**2.4 for x in encoded)


def material(name, hex_code, roughness, metal=0, alpha=1, glow=0, vertex_color=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = (*color(hex_code), alpha)
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Alpha'].default_value = alpha
    shader.inputs['Emission Color'].default_value = (*color(hex_code), 1)
    shader.inputs['Emission Strength'].default_value = glow
    if alpha < 1:
        mat.surface_render_method = 'BLENDED'
    if vertex_color:
        pigment = mat.node_tree.nodes.new('ShaderNodeVertexColor')
        pigment.layer_name = 'Nacre'
        mat.node_tree.links.new(pigment.outputs['Color'], shader.inputs['Base Color'])
    return mat


nacre = material('Fluted rose and peach nacre', 'f7c9c9', .42, .07, vertex_color=True)
rim_mat = material('Pale nacre rim', 'ffe5cb', .32, .13)
glass = material('Clear sea-glass crystal', 'a2f3f3', .19, .13, .44, .15)
core = material('Opal suspended in crystal', '84d6e6', .22, .06, 1, .19, vertex_color=True)
sparkle = material('Pearl motes', 'e2fff7', .27, 0, 1, .65)


def pigment(obj, values):
    attribute = obj.data.color_attributes.new(name='Nacre', type='BYTE_COLOR', domain='POINT')
    for cell, value in zip(attribute.data, values):
        cell.color = (*value, 1)


def smooth(obj):
    for face in obj.data.polygons:
        face.use_smooth = True


def mesh_object(name, vertices, faces, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat)
    smooth(obj)
    return obj


def line_mesh(name, points, width, mat):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = width
    curve.bevel_resolution = 3
    line = curve.splines.new('POLY')
    line.points.add(len(points) - 1)
    for point, coords in zip(line.points, points):
        point.co = (*coords, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    curve.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    return obj


def shell(name, raised):
    rows, spokes = 24, 90
    vertices, faces, tones = [], [], []
    rose = Vector(color('eab0bf' if raised else 'eca6b4'))
    cream = Vector(color('fff0d9'))

    def point(t, u):
        angle = (u - .5) * 2.51
        flute = cos(tau * 9 * u)
        length = t * (1.04 + .056 * flute * t)
        x = length * sin(angle) * (1.32 if raised else 1.21)
        fan = length * cos(angle)
        ridge = (.025 + .034*t) * flute * t
        if raised:
            return (x, .40 + .35*fan - .21*sin(pi*t) + ridge, .19 + 1.45*fan + ridge)
        return (x, .39 - 1.31*fan, .20 - .10*sin(pi*t) + .14*t**4 + ridge)

    for row in range(rows + 1):
        t = .038 + .962 * row / rows
        for spoke in range(spokes + 1):
            u = spoke / spokes
            vertices.append(point(t, u))
            warmth = min(.98, .26 + .53*t + .16*cos(tau*9*u) + .055*sin(17*u + 11*t))
            tones.append(rose.lerp(cream, warmth))
    for row in range(rows):
        for spoke in range(spokes):
            first = row * (spokes + 1) + spoke
            face = (first, first+1, first+spokes+2, first+spokes+1)
            faces.append(face if raised else tuple(reversed(face)))
    obj = mesh_object(name, vertices, faces, nacre)
    pigment(obj, tones)
    thickness = obj.modifiers.new('Nacre thickness', 'SOLIDIFY')
    thickness.thickness = .038
    line_mesh(name + ' lip', [point(1, i / 180) for i in range(181)], .016, rim_mat)


def sphere(name, at, scale, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=28, location=at)
    obj = bpy.context.object
    obj.name, obj.scale = name, scale
    obj.data.materials.append(mat)
    smooth(obj)
    return obj


shell('Upper shell', True)
shell('Lower shell', False)
sphere('Hinge', (0, .39, .16), (.32, .14, .15), nacre)
center = Vector((0, -.20, .91))
sphere('Crystal_Globe', center, (.59, .59, .59), glass)
opal = sphere('Crystal_Opal', center, (.477, .477, .477), core)
teal, pearl = Vector(color('569bbf')), Vector(color('c5fff1'))
pigment(opal, [teal.lerp(pearl, .47 + .26 * sin(2.8*v.co.x + 3.1*v.co.z) + .23*v.co.z)
              for v in opal.data.vertices])

for index, (x, z, radius) in enumerate(((-.26, .27, .046), (-.36, .12, .024), (.25, .19, .031),
                                         (.19, -.23, .024), (.31, -.14, .018), (-.15, -.25, .017))):
    depth = max(0, .53**2 - x*x - z*z)**.5
    sphere(f'Crystal mote {index}', center + Vector((x, -depth, z)), (radius, radius*.63, radius), sparkle)

scene = bpy.context.scene
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/ocean-crystal.glb'), export_format='GLB',
                          export_apply=True, export_vertex_color='ACTIVE')
for screen in bpy.data.screens:
    for area in (area for area in screen.areas if area.type == 'VIEW_3D'):
        view = area.spaces.active
        view.shading.color_type = 'MATERIAL'
        view.region_3d.view_location = (0, 0, .8)
        view.region_3d.view_distance = 4.1
        view.region_3d.view_rotation = Vector((-.8, 4, -1.7)).to_track_quat('-Z', 'Y')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_suffix('.blend')))
