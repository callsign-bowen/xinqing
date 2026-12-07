"""Build the editable lunar outpost and its lightweight glTF asset in Blender."""

from collections import defaultdict
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, roughness, metal=0, emission=0, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, alpha)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Alpha'].default_value = alpha
    if emission:
        shader.inputs['Emission Color'].default_value = (*color, 1)
        shader.inputs['Emission Strength'].default_value = emission
    if alpha < 1:
        mat.surface_render_method = 'BLENDED'
    return mat


shell = material('Warm ceramic armor', (.58, .61, .64), .54, .08)
panel = material('Pale ceramic panels', (.77, .78, .76), .49, .08)
steel = material('Brushed titanium', (.26, .32, .38), .38, .42)
dark = material('Graphite seals', (.035, .058, .085), .63, .14)
blue = material('Midnight blue trim', (.035, .095, .17), .42, .22)
lens = material('Blue observation glazing', (.075, .28, .43), .22, .12, .16)
glass = material('Transparent dome glass', (.13, .35, .53), .23, .18, .12, .39)
light = material('Ice blue guide lights', (.12, .59, .92), .30, emission=1.8)
amber = material('Ochre hazard markings', (.67, .28, .063), .55, .04, .13)

asset = bpy.data.collections.new('Lunar Base')
scene.collection.children.link(asset)
parts = defaultdict(list)
moving_doors = []


def section(name):
    group = bpy.data.collections.new(name)
    asset.children.link(group)
    return group


def mesh(group, name, vertices, faces, mat, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    group.objects.link(obj)
    data.materials.append(mat)
    if smooth:
        for face in data.polygons:
            face.use_smooth = len(face.vertices) == 4
    parts[group, mat].append(obj)
    return obj


def loft(group, name, rings, mat, caps=True, smooth=False):
    count = len(rings[0])
    faces = [(row * count + i, row * count + (i + 1) % count,
              (row + 1) * count + (i + 1) % count, (row + 1) * count + i)
             for row in range(len(rings) - 1) for i in range(count)]
    if caps:
        faces.extend([tuple(reversed(range(count))),
                      tuple(range((len(rings) - 1) * count, len(rings) * count))])
    return mesh(group, name, [vertex for ring in rings for vertex in ring], faces, mat, smooth)


def profile(group, name, rings, mat, count=64, caps=True):
    return loft(group, name, [[(radius * cos(i * tau / count), radius * sin(i * tau / count), z)
                               for i in range(count)] for radius, z in rings], mat, caps, True)


def rounded(group, name, origin, angle, rings, mat, segments=5, smooth=False):
    ox, oy = origin
    c, s = cos(angle), sin(angle)
    loops = []
    for z, width, length, radius in rings:
        loop = []
        for corner, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for i in range(segments + 1):
                theta = (corner + i / segments) * pi / 2
                x = sx * (width / 2 - radius) + radius * cos(theta)
                y = sy * (length / 2 - radius) + radius * sin(theta)
                loop.append((ox + c * x - s * y, oy + s * x + c * y, z))
        loops.append(loop)
    return loft(group, name, loops, mat, smooth=smooth)


def box(group, name, center, dimensions, mat, angle=0, edge=.035):
    x, y, z = center
    w, length, height = dimensions
    edge = min(edge, w * .23, length * .23, height * .23)
    return rounded(group, name, (x, y), angle, [
        (z - height / 2, w - 2 * edge, length - 2 * edge, edge / 2),
        (z - height / 2 + edge, w, length, edge * 1.5),
        (z + height / 2 - edge, w, length, edge * 1.5),
        (z + height / 2, w - 2 * edge, length - 2 * edge, edge / 2),
    ], mat, segments=2)


def tube(group, name, path, radius, mat, sides=8):
    path = [Vector(point) for point in path]
    rings = []
    for i, point in enumerate(path):
        axis = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        reference = Vector((0, 0, 1)) if abs(axis.z) < .9 else Vector((0, 1, 0))
        u = reference.cross(axis).normalized()
        v = axis.cross(u)
        rings.append([tuple(point + radius * (u * cos(j * tau / sides) + v * sin(j * tau / sides)))
                      for j in range(sides)])
    loft(group, name, rings, mat, smooth=True)


hub = section('01 Central observatory')
profile(hub, 'Ring foundation', [(2.90, -.85), (2.97, -.10), (3.06, -.03), (3.06, .22), (2.96, .33)], dark)
profile(hub, 'Lower flange', [(2.9, .21), (3.28, .29), (3.3, .44), (3.13, .63)], steel)
profile(hub, 'Pressure hull', [(2.95, .48), (3.17, .70), (3.28, 1.12), (3.31, 2.21),
                              (3.21, 2.55), (3, 2.75), (2.79, 2.82)], shell)
profile(hub, 'Inset blue belt', [(3.281, 1.06), (3.313, 1.12), (3.325, 1.34), (3.297, 1.39)], blue, caps=False)
profile(hub, 'Dome mounting ring', [(2.74, 2.74), (2.86, 2.82), (2.83, 2.96),
                                    (2.66, 3.06), (2.41, 3.10)], dark)
profile(hub, 'Outer dome rim', [(2.69, 2.99), (2.67, 3.105), (2.47, 3.14)], steel, caps=False)

for i in range(24):
    angle = (i + .5) * tau / 24
    x, y = cos(angle), sin(angle)
    turn = angle - pi / 2
    if i % 2 == 0:
        box(hub, 'Ring guide light', (3.325 * x, 3.325 * y, 1.23), (.46, .046, .078), light, turn)
    if i % 3 != 0:
        box(hub, 'Wall inset', (3.274 * x, 3.274 * y, 1.93), (.42, .066, .30), panel, turn)
        box(hub, 'Panel seam', (3.31 * x, 3.31 * y, 2.03), (.21, .019, .033), blue, turn)
    if i % 3 == 0:
        box(hub, 'Ring footing', (3.1 * x, 3.1 * y, .01), (.70, .73, .29), steel, turn)

profile(hub, 'Observatory floor', [(2.44, 3.025), (2.44, 3.12)], blue)
profile(hub, 'Console pedestal', [(.63, 3.10), (.64, 3.40), (.89, 3.51), (.89, 3.59)], steel, 32)
profile(hub, 'Console light band', [(.892, 3.51), (.894, 3.56)], light, 32, False)
for i in range(8):
    angle = i * tau / 8
    x, y = cos(angle), sin(angle)
    box(hub, 'Observation console', (1.69 * x, 1.69 * y, 3.33), (.66, .38, .42), panel, angle - pi / 2)
    box(hub, 'Console display', (1.64 * x, 1.64 * y, 3.548), (.48, .22, .036), lens, angle - pi / 2)

dome_radius, dome_height, dome_z = 2.49, 1.83, 3.09


def dome_point(bearing, elevation, offset=0):
    r = (dome_radius + offset) * cos(elevation)
    return r * cos(bearing), r * sin(bearing), dome_z + (dome_height + offset) * sin(elevation)


dome_rings = [(dome_radius * cos(i * pi / 32), dome_z + dome_height * sin(i * pi / 32))
              for i in range(16)]
profile(hub, 'Observatory glass', [*dome_rings, (.012, dome_z + dome_height)], glass)
for i in range(12):
    angle = i * tau / 12
    tube(hub, 'Dome meridian', [dome_point(angle, j * pi / 32, .018) for j in range(16)], .046, steel)
for elevation in (.075, .67, 1.31):
    radius, _, z = dome_point(0, elevation, .023)
    profile(hub, 'Dome latitude', [(radius - .025, z - .031), (radius + .039, z - .023),
                                   (radius + .041, z + .022), (radius - .022, z + .029)], steel, caps=False)
profile(hub, 'Crown cap', [(.59, 4.85), (.49, 4.944), (.25, 4.987)], shell, 32)


def build_pod(name, bearing, distance, width, length, role):
    group = section(name)
    c, s = cos(bearing), sin(bearing)
    angle = bearing - pi / 2

    def point(x, radial, z):
        return (s * x + c * radial, -c * x + s * radial, z)

    def local_box(name, x, y, z, size, mat, edge=.035):
        return box(group, name, point(x, distance + y, z), size, mat, angle, edge)

    origin = point(0, distance, 0)[:2]
    collar = distance - length / 2
    passage_length = collar - 2.80
    passage = point(0, 2.80 + passage_length / 2, 0)[:2]
    rounded(group, 'Pressurized corridor', passage, angle, [
        (.53, 1.37, passage_length, .20), (.80, 1.69, passage_length + .18, .25),
        (1.99, 1.69, passage_length + .18, .25), (2.19, 1.45, passage_length, .22),
    ], steel)
    box(group, 'Corridor roof', (*passage, 2.15), (1.32, passage_length + .12, .18), shell, angle)
    for side in (-1, 1):
        box(group, 'Corridor service line', point(side * .84, 2.80 + passage_length / 2, 1.19),
            (.068, passage_length, .089), light, angle)
    for radial in (3.25, collar):
        box(group, 'Corridor collar', point(0, radial, 1.36), (1.82, .20, 1.7), dark, angle, .12)
        box(group, 'Corridor locking bar', point(0, radial, 2.22), (1.56, .15, .10), panel, angle)

    rounded(group, 'Foundations', origin, angle, [
        (-.82, width - .57, length - .57, .48), (.02, width - .25, length - .25, .57),
        (.32, width - .16, length - .16, .62),
        (.60, width - .12, length - .12, .67),
    ], dark)
    rounded(group, 'Lower ceramic shell', origin, angle, [
        (.27, width - .44, length - .44, .58), (.45, width - .13, length - .13, .66),
        (.72, width, length, .74), (1.22, width + .03, length + .03, .75),
    ], shell)
    rounded(group, 'Wraparound blue belt', origin, angle, [
        (1.18, width + .04, length + .04, .76), (1.25, width + .1, length + .1, .78),
        (1.53, width + .10, length + .10, .78), (1.59, width, length, .73),
    ], blue)
    rounded(group, 'Upper ceramic armor', origin, angle, [
        (1.55, width, length, .74), (1.81, width - .018, length - .018, .73),
        (2.37, width - .42, length - .41, .66), (2.50, width - .71, length - .70, .59),
        (2.53, width - .89, length - .89, .52),
    ], shell)
    local_box('Recessed roof bay', 0, .13, 2.535, (width - 1.25, length - 1.28, .10), dark, .13)
    local_box('Roof armor inset', 0, .13, 2.59, (width - 1.49, length - 1.52, .13), panel, .13)

    for side in (-1, 1):
        for longitudinal in (-.83, .83):
            local_box('Landing skid', side * (width / 2 - .37), longitudinal, .015, (.63, .83, .33), steel, .07)
            local_box('Landing mount', side * (width / 2 - .31), longitudinal, .28, (.29, .36, .40), panel)
            local_box('Lower maintenance inset', side * (width / 2 - .006), longitudinal, .88,
                      (.074, .60, .27), steel)
            local_box('Glowing side strip', side * (width / 2 + .055), longitudinal, 1.40,
                      (.068, .78, .095), light)
        for j in range(3):
            local_box('Edge fastener', side * (width / 2 - .55), -.42 + j * .51, 2.547,
                      (.14, .25, .05), steel)
        local_box('Roof lifting rail', side * (width / 2 - .76), -.67, 2.69,
                  (.12, .82, .12), steel)

    if role == 'airlock':
        front = length / 2
        cutter = local_box('Airlock opening tool', 0, front - .28, 1.10, (1.17, 1.70, 1.41), dark, .023)
        cut_names = {'Lower ceramic shell', 'Wraparound blue belt', 'Upper ceramic armor'}
        for obj in list(group.objects):
            if obj.name.split('.')[0] not in cut_names:
                continue
            modifier = obj.modifiers.new('Open airlock aperture', 'BOOLEAN')
            modifier.object = cutter
            modifier.operation = 'DIFFERENCE'
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        parts[group, dark].remove(cutter)
        bpy.data.objects.remove(cutter, do_unlink=True)

        local_box('Airlock interior bulkhead', 0, front - 1.03, 1.09, (1.19, .10, 1.44), blue)
        local_box('Airlock interior threshold', 0, front - .29, .394, (1.15, 1.49, .055), steel)
        local_box('Airlock interior header', 0, front - .29, 1.798, (1.15, 1.49, .07), panel)
        local_box('Airlock internal ceiling light', 0, front - .55, 1.753, (.88, .40, .027), light)
        local_box('Airlock external header', 0, front + .30, 1.951, (2.02, .45, .31), panel, .09)
        local_box('Airlock rail sill', 0, front + .24, .369, (1.45, .44, .098), steel)
        for side in (-1, 1):
            local_box('Recessed door pocket', side * .84, front + .22, 1.10, (.55, .59, 1.64), panel, .095)
            local_box('Airlock facing jamb', side * .69, front + .438, 1.10, (.242, .13, 1.56), dark, .057)
            local_box('Airlock sealing rail', side * .594, front + .43, 1.10, (.063, .083, 1.43), steel)
            local_box('Airlock interior cheek', side * .602, front - .31, 1.09, (.058, 1.45, 1.40), steel)
            local_box('Airlock interior deck strip', side * .50, front - .25, .427, (.04, 1.28, .016), light)
            tag = 'Left' if side < 0 else 'Right'
            pivot = bpy.data.objects.new(f'AirlockDoor{tag}', None)
            group.objects.link(pivot)
            moving_doors.append(pivot)
            leaf = local_box(f'{tag} sliding pressure panel', side * .279, front + .308, 1.101,
                             (.548, .121, 1.355), blue, .048)
            window = local_box(f'{tag} sliding panel inset', side * .278, front + .373, 1.434,
                               (.239, .018, .202), lens if side > 0 else dark)
            for obj, mat in [(leaf, blue), (window, lens if side > 0 else dark)]:
                parts[group, mat].remove(obj)
                obj.parent = pivot
                moving_doors.append(obj)
        local_box('Airlock canopy light', 0, length / 2 + .52, 1.88, (.80, .038, .087), light)
        for side in (-1, 1):
            local_box('Airlock jamb lamp', side * .65, length / 2 + .42, 1.20, (.066, .063, .29), light)
            local_box('Amber entry marker', side * .66, length / 2 + .43, .73, (.067, .072, .17), amber)
        for step in range(5):
            local_box('Entry stair tread', 0, length / 2 + .43 + step * .19,
                      .29 - step * .062, (1.68, .26, .18), steel)
            local_box('Tread grip', 0, length / 2 + .48 + step * .19,
                      .383 - step * .062, (1.44, .062, .025), dark)
    else:
        local_box('Forward glazing frame', 0, length / 2 + .019, 1.42, (width - 1.12, .115, .31), dark)
        for offset in (-.77, 0, .77):
            local_box('Forward glazing', offset, length / 2 + .082, 1.43, (.65, .045, .20), lens)
        for offset in (-.94, .94):
            local_box('Forward light', offset, length / 2 + .067, 1.25, (.48, .045, .067), light)
        if role == 'energy':
            local_box('Heat exchanger bed', 0, .21, 2.69, (width - 1.59, 1.52, .14), blue)
            for i in range(9):
                local_box('Exchanger fin', (i - 4) * .265, .21, 2.83, (.10, 1.4, .30), steel)
        elif role == 'lab':
            for x in (-.70, .70):
                local_box('Instrument enclosure', x, .50, 2.71, (.92, 1.33, .31), steel)
                local_box('Instrument lid', x, .50, 2.89, (.76, 1.19, .12), panel)
            start = point(.76, distance - .72, 2.61)
            tube(group, 'Antenna mast', [start, point(.76, distance - .72, 3.44)], .037, steel)
            local_box('Antenna marker', .76, -.72, 3.44, (.14, .14, .13), amber)
        else:
            local_box('Cabin roof light well', 0, .33, 2.69, (1.5, 1.01, .13), blue)
            local_box('Cabin skylight', 0, .33, 2.77, (1.32, .84, .079), lens)
            for x in (-.29, .29):
                local_box('Skylight mullion', x, .33, 2.823, (.054, .89, .06), steel)


build_pod('02 Airlock', -pi / 2, 6.23, 3.64, 3.52, 'airlock')
build_pod('03 Laboratory', 0, 6.50, 4.40, 3.87, 'lab')
build_pod('04 Power module', pi / 2, 6.25, 3.75, 3.64, 'energy')
build_pod('05 Habitat north', pi - .47, 6.83, 3.86, 3.84, 'hab')
build_pod('06 Habitat south', pi + .47, 6.83, 3.86, 3.84, 'hab')


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


def frame_model():
    target = Vector((0, 0, 1.5))
    quarter_view = Vector((7, -15, 10))
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.region_3d.view_location = target
                space.region_3d.view_rotation = quarter_view.to_track_quat('Z', 'Y')
                space.region_3d.view_distance = 23
                space.region_3d.view_perspective = 'ORTHO'
                space.shading.color_type = 'MATERIAL'
                space.overlay.show_floor = False
                space.overlay.show_axis_x = False
                space.overlay.show_axis_y = False


by_material = defaultdict(list)
for (group, mat), objects in parts.items():
    if objects:
        by_material[mat].append(join(objects, f'{group.name[3:]} | {mat.name}'))

frame_model()
bpy.ops.object.select_all(action='DESELECT')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'tools/blender/lunar_base.blend'))

# Preserve named editing collections in the source and batch the runtime by material.
export_objects = [join(objects, mat.name) for mat, objects in by_material.items()]
export_objects.extend(moving_doors)
for obj in export_objects:
    obj.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(ROOT / 'public/models/lunar-base.glb'), export_format='GLB',
    use_selection=True, export_animations=False,
    export_draco_mesh_compression_enable=True, export_draco_position_quantization=16,
)
