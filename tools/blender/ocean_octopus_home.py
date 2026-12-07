"""Build the octopus's painted reef cave with Blender in background mode."""

from math import cos, exp, pi, sin, tau
from pathlib import Path
from random import Random

import bmesh
import bpy
from mathutils import Vector, noise


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)


def color(value):
    channels = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return Vector(c / 12.92 if c < .04045 else ((c + .055) / 1.055) ** 2.4 for c in channels)


def material(name, value, painted=False):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color(value), 1)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .9
    if painted:
        pigment = nodes.new('ShaderNodeVertexColor')
        pigment.layer_name = 'Watercolor'
        mat.node_tree.links.new(pigment.outputs['Color'], shader.inputs['Base Color'])
    return mat


reef = material('Watercolor reef', 'C0C5B9', True)
recess = material('Cave interior', '45465C', True)
coral = material('Soft coral', 'B88CB0', True)
sandstone = color('DCD4BC')
wash_colors = tuple(map(color, ['8EBEAB', 'DA8F91', 'AA92BA', 'DCB388', '79AFAA']))
coral_colors = tuple(map(color, ['A67ABB', 'CF819D', 'E5A28B', 'B699CE']))
glazes = [
    ((-1.02, -.83, 1.12), .46, 'DB858D'), ((.96, -.72, 1.27), .55, 'B38CC1'),
    ((-.45, -.54, 1.82), .53, '8AB7AA'), ((.53, -.76, 1.87), .35, 'E6AE88'),
    ((-1.36, -.57, .31), .56, '80B7AB'), ((1.40, -.47, .38), .56, '70AFAA'),
    ((-.94, .64, 1.34), .60, 'CC8FAD'), ((.47, .78, 1.52), .65, '9EBBB1'),
]
glazes = [(Vector(point), extent, color(shade)) for point, extent, shade in glazes]
inner_lip = color('A390A1')
inner_shadow = color('302D50')


def make_mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    return obj


def variation(point, scale, shift):
    return noise.noise(point * scale + Vector(shift), noise_basis='PERLIN_ORIGINAL')


def glaze(obj, palette, base, strength, cave=False):
    layer = obj.data.color_attributes.new(name='Watercolor', type='BYTE_COLOR', domain='POINT')
    inside = set()
    if cave:
        for face in obj.data.polygons:
            if obj.data.materials[face.material_index] == recess:
                inside.update(face.vertices)
    for vertex, pigment in zip(obj.data.vertices, layer.data):
        p = vertex.co
        stain = variation(p, 2.7, (7, -2, 11)) * .76 + variation(p, 7, (8, 9, 2)) * .24
        val = base.copy()
        for index, shade in enumerate(palette):
            amount = variation(p, 1.95, (11*index-3, 6*index+5, 7*index))
            amount += stain * .30
            weight = min(.76, max(0, amount - .04) * strength)
            val = val.lerp(shade, weight)
        if vertex.index in inside:
            distance = max(0, min(1, (p.y + .94) / 1.04))
            val = inner_lip.lerp(inner_shadow, distance ** .49)
            val *= 1 - .13 * sin(tau * (p.y * 4.8 + .24 * stain)) ** 6
        elif palette is wash_colors:
            for center, width, shade in glazes:
                wash = exp(-(p-center).length_squared / width**2) * (1.03 + .52*stain)
                val = val.lerp(shade, min(.87, max(0, wash-.09)))
            layers = sin(tau * (p.z*4.8 + p.x*.14 + .35*stain))
            val *= 1 - max(0, layers) ** 10 * max(0, .16 + .4*stain)
        grain = variation(p, 21, (5, 0, 3))
        pores = max(0, variation(p, 15, (-4, 7, 1)) - .29)
        val *= 1 + grain*.22 - pores*1.1
        pigment.color = (*val, 1)


def dome(name, center, radii, mat, rings, sides, floor=None):
    verts = []
    x, y, z = center
    rx, ry, rz = radii
    for row in range(1, rings):
        t = pi * row / rings
        for side in range(sides):
            a = tau * side / sides
            radial = Vector((sin(t)*cos(a), sin(t)*sin(a), cos(t)))
            p = Vector((x+radial.x*rx, y+radial.y*ry, z+radial.z*rz))
            broad = .16*variation(p, 2.65, (2, 5, 8)) + .075*variation(p, 5.8, (-1, 7, -12))
            broad += .045*variation(p, 13, (2, -5, 3))
            p += radial * broad * min(1, rz/.7) * sin(t)
            if floor is not None:
                p.z = max(floor + .001 * (rings-row), p.z)
            verts.append(p)
    top, bottom = len(verts), len(verts)+1
    verts.extend([(x, y, z+rz), (x, y, max(floor, z-rz) if floor is not None else z-rz)])
    faces = []
    for side in range(sides):
        j = (side+1) % sides
        faces.append((top, side, j))
        faces.append((bottom, (rings-2)*sides+j, (rings-2)*sides+side))
        for row in range(rings-2):
            i = row*sides
            faces.append((i+side, i+sides+side, i+sides+j, i+j))
    obj = make_mesh(name, verts, faces, mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


shell = dome('Mottled reef cave', (0, .16, .7), (1.73, 1.19, 1.50), reef, 50, 90, -.035)
mouth = [(-.75, -.2), (.75, -.2), (.75, .50)]
for j in range(1, 44):
    a = pi*j/44
    width = .75 + .031*sin(8*a) + .017*sin(15*a)
    mouth.append((cos(a)*width, .5 + sin(a)*(.94 + .039*cos(9*a))))
mouth.append((-.75, .50))
n = len(mouth)
verts = [(x*scale, y, z*scale) for y, scale in [(-1.5, 1.06), (-.82, .98), (-.16, .84), (.39, .58), (.57, .22)] for x, z in mouth]
faces = [tuple(range(n)), tuple(range(len(verts)-n, len(verts)))]
faces += [(r*n+i, r*n+(i+1)%n, (r+1)*n+(i+1)%n, (r+1)*n+i) for r in range(4) for i in range(n)]
cutter = make_mesh('Arched hollow', verts, faces, recess)
cut = shell.modifiers.new('Carve the shelter', 'BOOLEAN')
cut.operation = 'DIFFERENCE'
cut.object = cutter
cut.material_mode = 'TRANSFER'
bpy.context.view_layer.objects.active = shell
bpy.ops.object.modifier_apply(modifier=cut.name)
bpy.data.objects.remove(cutter, do_unlink=True)
bevel = shell.modifiers.new('Soften the cave rim', 'BEVEL')
bevel.width = .035
bevel.segments = 2
bpy.ops.object.modifier_apply(modifier=bevel.name)
glaze(shell, wash_colors, sandstone, 2.35, cave=True)

rocks = [
    ('Left shelter foot', (-1.28,-.67,.22), (.62,.53,.39)),
    ('Right shelter foot', (1.32,-.60,.24), (.60,.54,.44)),
    ('Rear outcrop', (1.30,.68,.51), (.49,.56,.73)),
    ('Low lavender pebble', (1.24,-1.02,.06), (.32,.27,.21)),
    ('Low cream pebble', (-1.61,-.59,.07), (.24,.25,.19)),
    ('Pink reef ledge', (-1.12,.04,1.18), (.48,.54,.52)),
    ('Rounded upper shoulder', (.87,.35,1.54), (.68,.59,.46)),
]
for name, center, radii in rocks:
    glaze(dome(name, center, radii, reef, 20, 30, -.033), wash_colors, sandstone, 2.45)


def front_surface(x, z):
    hit, point, normal, face = shell.ray_cast(Vector((x, -3, z)), Vector((0, 1, 0)))
    if hit and normal.y < -.19 and shell.data.materials[shell.data.polygons[face].material_index] == reef:
        return point, normal


def detail_mesh(name, verts, faces, shades):
    obj = make_mesh(name, verts, faces, reef)
    paints = obj.data.color_attributes.new(name='Watercolor', type='BYTE_COLOR', domain='POINT')
    for cell, shade in zip(paints.data, shades):
        cell.color = (*shade, 1)
    return obj


def vein(name, path, thickness, base):
    pieces = [[]]
    for x, z in path:
        sample = front_surface(x, z)
        if sample:
            pieces[-1].append(sample)
        elif pieces[-1]:
            pieces.append([])
    verts, faces, shades = [], [], []
    sides = 5
    for points in pieces:
        if len(points) < 4:
            continue
        start = len(verts)
        for i, (point, normal) in enumerate(points):
            tangent = points[min(len(points)-1, i+1)][0] - points[max(0, i-1)][0]
            across = tangent.cross(normal).normalized()
            t = i / (len(points)-1)
            radius = thickness * (.14 + .86*sin(pi*t)**.57) * (.82 + .18*cos(t*19))
            for j in range(sides):
                angle = tau*j/sides
                verts.append(point + across*(radius*cos(angle)) + normal*(radius*(sin(angle)-.16)))
                shades.append(base * (1 + .23*sin(angle) + .14*sin(t*38)))
            if i:
                tail = start + (i-1)*sides
                faces.extend((tail+j, tail+(j+1)%sides, tail+(j+1)%sides+sides, tail+j+sides) for j in range(sides))
    if faces:
        detail_mesh(name, verts, faces, shades)


for index, (x0, x1, z, rise, tone, width) in enumerate([
    (-1.43, .92, 1.67, .17, '8B777D', .011),
    (-1.20, .57, 1.87, .12, '899D94', .008),
    (-1.69, -.87, .73, .19, '738D8C', .012),
    (.84, 1.60, .69, .20, '796F8B', .011),
    (.96, 1.64, .88, .12, '927689', .008),
]):
    path = [(x0+(x1-x0)*t, z+rise*sin(pi*t)+.031*sin(12*t+index)+.009*sin(34*t)) for t in (i/65 for i in range(66))]
    vein('Broken sediment line', path, width, color(tone))

for index, (radius, height, start, end, tone) in enumerate([
    (.89, 1.08, .18, 1.54, '8F7777'),
    (.90, 1.06, 1.68, 2.95, '867A8C'),
    (1.04, 1.13, .20, 1.15, 'DEB4A5'),
    (1.01, 1.14, 1.84, 2.65, 'C79D9C'),
]):
    curve = []
    for i in range(46):
        a = start+(end-start)*i/45
        curve.append((radius*cos(a)+.022*sin(12*a), .45 + height*sin(a)+.017*cos(16*a+index)))
    vein('Irregular arch rim', curve, .013 if index < 2 else .009, color(tone))


random = Random(881)
verts, faces, shades = [], [], []
for cx, cz, spread, count, tone in [
    (-1.08, 1.17, .18, 19, '8E6677'), (.93, 1.23, .20, 22, '826881'),
    (-.34, 1.89, .23, 16, '698F83'), (1.31, .54, .23, 17, '5A8688'),
    (-1.28, .47, .25, 15, '7E9290'), (.57, 1.76, .18, 14, '9F7A73'),
]:
    base = color(tone)
    for _ in range(count):
        sample = front_surface(cx+random.gauss(0, spread), cz+random.gauss(0, spread*.68))
        if not sample:
            continue
        point, normal = sample
        tangent = normal.cross(Vector((0, 0, 1))).normalized()
        bitangent = normal.cross(tangent)
        radius = random.uniform(.008, .025)
        j = len(verts)
        for k in range(7):
            a = tau*k/7
            r = radius*random.uniform(.8, 1.2)
            verts.append(point + normal*.004 + tangent*(r*cos(a)) + bitangent*(r*.72*sin(a)))
            shades.append(base*random.uniform(.86, 1.12))
        faces.append(tuple(range(j, j+7)))
detail_mesh('Reef pores and pigment flecks', verts, faces, shades)

for index, (x,y,z) in enumerate([(-1.51,-.39,.48),(1.53,-.44,.57),(.86,-.07,1.85),(-.97,.59,1.58)]):
    for i in range(11):
        a = tau*i/7+index
        ring = 1 if i < 7 else .47
        radius = .076+.017*sin(i*4)
        point = (x+.14*cos(a)*ring,y+.11*sin(a)*ring,z+.043*cos(a*2)+(.09 if i>=7 else 0))
        glaze(dome('Coral tuft', point, (radius,radius,radius*1.24), coral, 8, 11), coral_colors, coral_colors[index], 2.2)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'tools/blender/ocean_octopus_home.blend'))

# Keep the editable source as separate pieces, but batch the in-game model by material.
for target, members in [
    (shell, [obj for obj in bpy.context.scene.objects if reef.name in obj.data.materials]),
    (bpy.data.objects['Coral tuft'], [obj for obj in bpy.context.scene.objects if coral.name in obj.data.materials]),
]:
    bpy.ops.object.select_all(action='DESELECT')
    for obj in members:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/ocean-octopus-home.glb'), export_format='GLB',
                         export_animations=False, export_draco_mesh_compression_enable=True)
