"""Build the lunar profile rocket. Run with Blender in background mode using -b -P.

The model's origin sits on the ground. Its window faces glTF +Z after export.
"""

from math import cos, pi, sin
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.unit_settings.system = 'METRIC'


def material(name, rgb, roughness=.38, metalness=0, coat=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metalness
    shader.inputs['Coat Weight'].default_value = coat
    return mat


ceramic = material('Warm white ceramic', (.87, .91, .94), .31, .08, .32)
pearl = material('Pearl blue panel', (.61, .73, .85), .36, .15)
blue = material('Blue enamel trim', (.08, .27, .57), .31, .16, .28)
navy = material('Midnight blue gasket', (.024, .057, .105), .40, .13)
metal = material('Brushed blue-grey base', (.22, .31, .44), .36, .45)
glass = material('Blue porthole lens', (.17, .43, .74), .24, .12, .55)
shine = material('Porthole glint', (.74, .90, 1), .22)

parts = []


def mesh(name, vertices, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    parts.append(obj)
    return obj


def surface(name, profile, mat, center=(0, 0, 0), window=False, segments=40):
    """Revolve profile rings around Z, or around -Y for the porthole."""
    x0, y0, z0 = center
    verts = []
    for radius, axial in profile:
        for i in range(segments):
            angle = i * 2 * pi / segments
            x, other = radius * cos(angle), radius * sin(angle)
            verts.append((x0 + x, y0 - axial, z0 + other) if window else (x0 + x, y0 + other, z0 + axial))
    faces = [(j*segments+i, j*segments+(i+1)%segments, (j+1)*segments+(i+1)%segments, (j+1)*segments+i)
             for j in range(len(profile)-1) for i in range(segments)]
    closed_loop = profile[0] == profile[-1]
    if not closed_loop:
        faces += [tuple(reversed(range(segments))), tuple(range(len(verts)-segments, len(verts)))]
    obj = mesh(name, verts, faces, mat)
    for poly in obj.data.polygons[:(len(profile)-1)*segments]:
        poly.use_smooth = True
    return obj


surface('Ceramic capsule', [(.29,.17),(.35,.24),(.401,.37),(.437,.55),(.45,.76),(.447,.97),
    (.425,1.16),(.396,1.29),(.351,1.43),(.29,1.55),(.215,1.65),(.136,1.72),(.064,1.757),(.014,1.765)], ceramic)
surface('Blue shoulder band', [(.415,1.197),(.425,1.203),(.427,1.216),(.411,1.275),(.406,1.288),(.396,1.291)], blue)
surface('Nose seam', [(.290,1.548),(.292,1.552),(.288,1.558)], pearl)
surface('Nose cap', [(.047,1.75),(.058,1.76),(.058,1.799),(.046,1.813),(.022,1.818)], ceramic, segments=28)
surface('Lower blue skirt', [(.263,.10),(.32,.116),(.349,.16),(.351,.194),(.326,.229)], blue)
surface('Rounded landing base', [(.203,0),(.229,.006),(.238,.028),(.222,.064),(.217,.101),(.235,.133)], metal)

window = (0, -.397, .926)
surface('Ceramic window bezel', [(.245,0),(.278,.021),(.287,.047),(.278,.072),(.256,.087),
    (.233,.087),(.22,.072),(.219,.047),(.245,0)], ceramic, window, True)
surface('Blue inner rim', [(.218,.061),(.241,.077),(.242,.085),(.222,.096),(.211,.091),(.218,.061)], blue, window, True)
surface('Convex blue window', [(.216,.079),(.213,.093),(.19,.114),(.146,.135),(.088,.149),(.031,.155),(.002,.157)], glass, window, True)


def oval(name, location, dimensions, mat, angle=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = dimensions
    obj.rotation_euler.y = angle
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    parts.append(obj)


oval('Window reflection', (-.085,-.544,1.026), (.024,.008,.046), shine, -.55)
oval('Cabin plaque', (0,-.371,1.349), (.091,.025,.039), ceramic)
for x in (-.195, .195):
    oval('Skirt fastener', (x,-.347,.467), (.023,.009,.023), pearl)


def fin(name, outline, angle, thickness, mat):
    vertices = []
    for side in (-thickness/2, thickness/2):
        for radius, z in outline:
            vertices.append((radius*cos(angle)-side*sin(angle), radius*sin(angle)+side*cos(angle), z))
    count = len(outline)
    faces = [tuple(reversed(range(count))), tuple(range(count, count*2))]
    faces += [(i,(i+1)%count,(i+1)%count+count,i+count) for i in range(count)]
    obj = mesh(name, vertices, faces, mat)
    bevel = obj.modifiers.new('Soft molded edges', 'BEVEL')
    bevel.width = .024
    bevel.segments = 3
    weighted = obj.modifiers.new('Molded surface normals', 'WEIGHTED_NORMAL')
    weighted.keep_sharp = True


mount = [(.301,.196),(.336,.531),(.391,.614),(.419,.604),(.467,.554),(.411,.22)]
wing = [(.35,.265),(.396,.538),(.441,.568),(.511,.514),(.598,.399),(.635,.317),
        (.639,.14),(.614,.075),(.565,.069),(.524,.104),(.493,.19),(.409,.245)]
for name, bearing in [('Right', -.30), ('Left', pi+.30), ('Rear', pi/2)]:
    fin(name+' blue mount', mount, bearing, .152, blue)
    fin(name+' white fin', wing, bearing, .101, ceramic)
fin('White front landing fin', [(.307,.131),(.333,.416),(.398,.481),(.441,.473),
    (.48,.39),(.469,.13),(.438,.059),(.389,.062)], -pi/2, .133, ceramic)

for bearing in (0, pi):
    oval('Side service panel', (.449*cos(bearing),0,.848), (.013,.111,.14), pearl)

bpy.ops.object.select_all(action='DESELECT')
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'tools/blender/lunar_rocket.blend'))
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/lunar-rocket.glb'), export_format='GLB',
                         use_selection=True, export_apply=True, export_animations=False)
