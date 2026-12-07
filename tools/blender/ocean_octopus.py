"""Build the watercolour octopus. Run with Blender --background --python this file."""

from math import cos, pi, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.noise import noise_vector


PROJECT = Path(__file__).resolve().parents[2]
SCRIPT_DIR = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start = 1


def linear(value):
    return value / 12.92 if value <= .04045 else ((value + .055) / 1.055) ** 2.4


def rgb(hex_color):
    return tuple(linear(int(hex_color[i:i + 2], 16) / 255) for i in (0, 2, 4))


def material(name, hex_color, painted=False, roughness=.73, coat=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    color = (*rgb(hex_color), 1)
    mat.diffuse_color = color
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Coat Weight'].default_value = coat
    shader.inputs['Coat Roughness'].default_value = .31
    if painted:
        attribute = mat.node_tree.nodes.new('ShaderNodeVertexColor')
        attribute.layer_name = 'Pigment'
        mat.node_tree.links.new(attribute.outputs['Color'], shader.inputs['Base Color'])
    return mat


skin = material('Pale pink watercolour', 'ffcedd', painted=True, roughness=.40, coat=.23)
sucker = material('Blush pink suction cups', 'f8b7cd', roughness=.54)
eye = material('Plum ink', '302338')
glint = material('Warm paper highlights', 'fff2e5')
cheek = material('Rose tint', 'ef9db6', painted=True, roughness=.62)
mouth_mat = material('Muted plum smile', '754d73')
freckle = material('Rose freckles', 'bf7897')

rig_data = bpy.data.armatures.new('Octopus rig')
rig = bpy.data.objects.new('Octopus', rig_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.show_in_front = True
bpy.ops.object.mode_set(mode='EDIT')


def bone(name, at, end, parent=None, up=None):
    item = rig_data.edit_bones.new(name)
    item.head, item.tail = at, end
    if parent:
        item.parent = rig_data.edit_bones[parent]
    if up:
        item.align_roll(Vector(up))
    return item


HEAD = Vector((0, .025, .87))
EYES = [Vector((x, -.385, .91)) for x in (-.205, .205)]
MOUTH = Vector((0, -.451, .755))
bone('Float', (0, 0, 0), (0, 0, .2))
bone('Mantle', HEAD, HEAD + Vector((0, 0, .19)), 'Float')
for side, center in zip(('L', 'R'), EYES):
    bone('Eye_' + side, center, center + Vector((0, 0, .12)), 'Mantle')
bone('Smile', MOUTH, MOUTH + Vector((0, 0, .1)), 'Mantle')

# Arms 0 and 7 are the near left and right arms. Others remain independently posed.
ANGLES = [-2.08, -2.77, 2.74, 1.96, 1.17, .39, -.38, -1.04]
LENGTHS = [.74, .70, .68, .63, .63, .68, .70, .74]
SEGMENTS = 5


def arm_center(index, t):
    angle = ANGLES[index] + (-1 if index % 2 else 1) * .22 * t * t
    distance = .17 + LENGTHS[index] * t
    return Vector((cos(angle) * distance, sin(angle) * distance, .485 - .63*t + .365*t*t + .11*t**5))


def arm_bone(index, segment):
    return f'Arm_{index}_{segment}'


for index in range(8):
    for segment in range(SEGMENTS):
        parent = arm_bone(index, segment - 1) if segment else 'Float'
        bone(arm_bone(index, segment), arm_center(index, segment / SEGMENTS),
             arm_center(index, (segment + 1) / SEGMENTS), parent, (0, 0, 1))
bpy.ops.object.mode_set(mode='OBJECT')

meshes = []


def bind(obj, weights):
    modifier = obj.modifiers.new('Octopus deformation', 'ARMATURE')
    modifier.object = rig
    obj.parent = rig
    for name, group in weights.items():
        vertex_group = obj.vertex_groups.new(name=name)
        for vertex, amount in group:
            vertex_group.add([vertex], amount, 'REPLACE')
    meshes.append(obj)


def paint(obj, base_color, strength):
    colors = obj.data.color_attributes.new(name='Pigment', type='BYTE_COLOR', domain='POINT')
    base = rgb(base_color)
    for vertex, color in zip(obj.data.vertices, colors.data):
        x, y, z = vertex.co
        wash = noise_vector(vertex.co * 4.7)[0] * .16 + noise_vector(vertex.co * 19)[1] * .045
        light = .93 + .19*z - .08*y + strength*wash
        color.color = (base[0]*light, base[1]*(light + strength*wash*.5), base[2]*(light + .035), 1)


def smooth(obj):
    for face in obj.data.polygons:
        face.use_smooth = True


def ellipsoid(name, center, scale, mat, joint, rings=20, segments=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings)
    obj = bpy.context.object
    obj.name = name
    for vertex in obj.data.vertices:
        x, y, z = vertex.co
        taper = 1 - .095*z if name == 'Mantle' else 1
        vertex.co = (center[0] + x*scale[0]*taper, center[1] + y*scale[1]*taper, center[2] + z*scale[2])
    obj.data.materials.append(mat)
    smooth(obj)
    bind(obj, {joint: [(v.index, 1) for v in obj.data.vertices]})
    return obj


mantle = ellipsoid('Mantle', HEAD, (.56, .477, .53), skin, 'Mantle', 34, 64)
paint(mantle, 'ffcedd', .68)
for side, center in zip(('L', 'R'), EYES):
    joint = 'Eye_' + side
    ellipsoid('Eye_' + side, center, (.083, .055, .108), eye, joint)
    ellipsoid('Light_' + side, center + Vector((-.022, -.049, .037)), (.026, .013, .027), glint, joint, 12, 18)
    ellipsoid('Pinlight_' + side, center + Vector((.025, -.049, -.031)), (.011, .009, .012), glint, joint, 10, 14)
    sign = -1 if side == 'L' else 1
    blush = ellipsoid('Blush_' + side, (sign*.328, -.327, .769), (.091, .027, .040), cheek, 'Mantle')
    paint(blush, 'ef9db6', .6)
    for index in range(3):
        x = sign*(.289 + .039*index)
        ellipsoid(f'Freckle_{side}_{index}', (x, -.373 + .017*index, .807 + .009*(index % 2)),
                  (.009, .009, .009), freckle, 'Mantle', 8, 12)

smile = bpy.data.curves.new('Smile line', 'CURVE')
smile.dimensions = '3D'
smile.bevel_depth = .012
smile.bevel_resolution = 4
spline = smile.splines.new('BEZIER')
spline.bezier_points.add(2)
for point, (x, z) in zip(spline.bezier_points, ((-.057, .016), (0, -.016), (.057, .016))):
    point.co = MOUTH + Vector((x, 0, z))
    point.handle_left_type = point.handle_right_type = 'AUTO'
smile_obj = bpy.data.objects.new('Smile', smile)
scene.collection.objects.link(smile_obj)
bpy.ops.object.select_all(action='DESELECT')
smile_obj.select_set(True)
bpy.context.view_layer.objects.active = smile_obj
bpy.ops.object.convert(target='MESH')
smile_obj.data.materials.append(mouth_mat)
smooth(smile_obj)
bind(smile_obj, {'Smile': [(v.index, 1) for v in smile_obj.data.vertices]})


def arm_radius(t):
    return .024 + .163 * (1 - t)**.76


def arm_frame(index, t):
    direction = (arm_center(index, t + .001) - arm_center(index, t - .001)).normalized()
    side = Vector((-direction.y, direction.x, 0)).normalized()
    return direction, side, direction.cross(side).normalized()


def make_arm(index):
    vertices, faces, times = [], [], []
    slices, sides = 32, 16

    def vertex(point, t):
        vertices.append(point)
        times.append(t)

    for ring in range(slices + 1):
        t = ring / slices
        center = arm_center(index, t)
        _, side, up = arm_frame(index, t)
        radius = arm_radius(t)
        for cross in range(sides):
            angle = tau * cross / sides
            vertex(center + radius * (cos(angle)*side + .86*sin(angle)*up), t)
    for ring in range(slices):
        for cross in range(sides):
            a, b = ring*sides + cross, ring*sides + (cross + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(reversed(range(sides))))
    end = len(vertices)
    direction, _, _ = arm_frame(index, 1)
    vertex(arm_center(index, 1) + direction*.018, 1)
    for cross in range(sides):
        faces.append((slices*sides + cross, slices*sides + (cross + 1) % sides, end))
    skin_faces = len(faces)

    # Shallow open cups are visible when a front arm turns and curls upward.
    for cup in range(6):
        t = .29 + cup*.105
        direction, side, up = arm_frame(index, t)
        length = arm_radius(t)
        center = arm_center(index, t) - up*length*.76
        start = len(vertices)
        for ratio, depth in ((1, .05), (.86, .34), (.52, .28), (.38, .04)):
            for spoke in range(12):
                theta = tau * spoke / 12
                radial = direction*cos(theta) + side*sin(theta)
                vertex(center + length*(radial*.48*ratio - up*depth), t)
        for row in range(3):
            for spoke in range(12):
                a, b = start + row*12 + spoke, start + row*12 + (spoke + 1) % 12
                faces.append((a + 12, b + 12, b, a))
        faces.append(tuple(reversed(range(start + 36, start + 48))))

    mesh = bpy.data.meshes.new(f'Tentacle mesh {index}')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(f'Tentacle_{index}', mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(skin)
    mesh.materials.append(sucker)
    for polygon in mesh.polygons:
        polygon.material_index = int(polygon.index >= skin_faces)
    smooth(obj)
    paint(obj, 'fbc1d6' if index % 2 else 'ffc8db', .70)
    weights = {arm_bone(index, segment): [] for segment in range(SEGMENTS)}
    for vertex_index, t in enumerate(times):
        joint = max(0, min(SEGMENTS - 1, t*SEGMENTS - .48))
        low = int(joint)
        blend = joint - low
        weights[arm_bone(index, low)].append((vertex_index, 1 - blend))
        if blend:
            weights[arm_bone(index, low + 1)].append((vertex_index, blend))
    bind(obj, weights)


for index in range(8):
    make_arm(index)


def move(joint, world_offset):
    joint.location = joint.bone.matrix_local.to_3x3().inverted() @ Vector(world_offset)


def pose(clip, t, frame):
    joints = rig.pose.bones
    for joint in joints:
        joint.rotation_mode = 'XYZ'
        joint.location = (0, 0, 0)
        joint.rotation_euler = (0, 0, 0)
        joint.scale = (1, 1, 1)

    wave = tau*t
    if clip in ('Hover', 'Listen', 'Think', 'Swim'):
        float_y = .165 + .06*sin(wave)
    else:
        float_y = .165
    envelope = sin(pi*t)**1.4
    breath = sin(wave)
    gaze = 0
    gaze_x = 0
    wide = 1
    smile_width, smile_height = 1, 1
    blink = max(0, 1 - abs(t - .66)/.045)
    head_shift, head_scale, retreat = 0, 1, 0
    bend = [0.] * 8

    if clip == 'Swim':
        float_y = .23 + .055*sin(wave)
        head_scale = 1 + .052*sin(wave)
        bend = [.18*sin(wave - index*.68) for index in range(8)]
        blink = 0
    elif clip == 'Listen':
        float_y = .17 + .032*sin(wave)
        head_shift, wide = -.022, 1.065
        bend[0] = bend[7] = -.075
    elif clip == 'Think':
        gaze, wide = .027, .83
        head_shift = .026
        bend[7] = .26 + .075*cos(wave)
        bend[6] = .105
        smile_width, smile_height = .74, .72
    elif clip == 'Reply':
        float_y += .055*envelope
        wide = 1 + .07*envelope
        smile_width = 1 + .31*envelope
        smile_height = 1 + (.50 + .32*sin(4*wave))*envelope
        bend[0] = envelope*(.17 + .11*sin(2*wave))
        bend[7] = envelope*(.15 + .095*sin(2*wave + 1.7))
    elif clip == 'Touch_Head':
        retreat = .16*envelope - .05*sin(wave)*envelope
        float_y += .064*envelope
        head_scale, wide = 1 - .11*envelope, 1 + .28*envelope
        smile_width, smile_height = 1 - .43*envelope, 1 + .5*envelope
        bend = [.17*envelope] * 8
        blink = 0
    elif clip.startswith('Touch_Arm_'):
        index = int(clip[-1])
        gaze_x = cos(ANGLES[index])*.038*envelope
        float_y += .066*envelope
        head_scale = 1 - .065*envelope
        wide = 1 + .22*envelope
        bend[index] = .36*envelope
        smile_width, smile_height = 1 - .24*envelope, 1 + .22*envelope
        blink = 0
    elif clip.startswith('Touch_Play_'):
        index = int(clip[-1])
        for arm, start, end in ((index, 0, .55), ((index + 1) % 8, .16, .74),
                                ((index - 1) % 8, .33, .95)):
            beat = min(1, max(0, (t - start)/(end - start)))
            bend[arm] = .42*sin(pi*beat)**2
        gaze_x = cos(ANGLES[index])*.026*envelope
        float_y += .105*envelope
        wide = 1 - .28*envelope
        smile_width, smile_height = 1 + .35*envelope, 1 + .36*envelope
        blink = 0
    elif clip == 'Greet':
        bend[7] = envelope*(.48 + .14*sin(3*wave))
        float_y += .096*envelope
        smile_width += .31*envelope

    move(joints['Float'], (0, retreat, float_y))
    move(joints['Mantle'], (0, 0, head_shift + .009*breath))
    joints['Mantle'].scale = (1 + (1-head_scale)*.49, head_scale + .017*breath, 1 + (1-head_scale)*.4)
    for side in ('L', 'R'):
        joint = joints['Eye_' + side]
        move(joint, (gaze_x, -.006*abs(gaze_x/.038), gaze))
        joint.scale.y = max(.065, wide*(1 - .94*blink))
    joints['Smile'].scale.x = smile_width
    joints['Smile'].scale.y = smile_height
    for index in range(8):
        for segment in range(SEGMENTS):
            joint = joints[arm_bone(index, segment)]
            joint.rotation_euler.x = (.035 + .012*segment)*sin(wave - index*.73 - segment*.58)
            joint.rotation_euler.x += bend[index]*(.42 + segment*.19)
            joint.rotation_euler.y = .035*sin(wave + index*.8 - segment*.43)

    for joint in joints:
        for channel in ('location', 'rotation_euler', 'scale'):
            joint.keyframe_insert(channel, frame=frame, group=joint.name)


clips = {'Hover': 180, 'Swim': 37, 'Listen': 102, 'Think': 122, 'Reply': 86, 'Touch_Head': 60, 'Greet': 66}
clips.update({f'Touch_Arm_{index}': 21 for index in range(8)})
clips.update({f'Touch_Play_{index}': 50 for index in range(8)})
animation = rig.animation_data_create()
actions = {}
for clip, length in clips.items():
    action = bpy.data.actions.new(clip)
    animation.action = action
    keys = sorted({1, length + 1, *(1 + round(length*step/24) for step in range(25))})
    for frame in keys:
        pose(clip, (frame - 1)/length, frame)
    animation.action = None
    track = animation.nla_tracks.new()
    track.name = clip
    track.strips.new(clip, 1, action)
    track.mute = True
    actions[clip] = action

for track in animation.nla_tracks:
    track.mute = False
bpy.ops.object.select_all(action='DESELECT')
for obj in [rig, *meshes]:
    obj.select_set(True)
bpy.context.view_layer.objects.active = rig
for joint in rig.pose.bones:
    joint.matrix_basis.identity()
# glTF NLA mode exports each named track independently.
bpy.ops.export_scene.gltf(filepath=str(PROJECT / 'public' / 'models' / 'ocean-octopus.glb'),
                          export_format='GLB', use_selection=True, export_animations=True,
                          export_animation_mode='NLA_TRACKS', export_vertex_color='ACTIVE')

# Open the editable source on the resting animation, with the other takes in the NLA editor.
for track in animation.nla_tracks:
    track.mute = track.name != 'Hover'
scene.frame_end = clips['Hover'] + 1
scene.frame_set(14)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(SCRIPT_DIR / 'ocean_octopus.blend'))

if '--preview' in sys.argv:
    bpy.ops.object.camera_add(location=(2.55, -5.8, 2.45))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((0, 0, .79)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 2.55
    scene.camera = camera
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 660
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Blue ambient light')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.31, .50, .62, 1)
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value = .44
    for location, color, power, size in (((-3, -4, 5), (1, .84, .94), 245, 4),
                                         ((3, 0, 3), (.64, .86, 1), 205, 4)):
        bpy.ops.object.light_add(type='AREA', location=location)
        light = bpy.context.object
        light.rotation_euler = (Vector((0, 0, .75)) - light.location).to_track_quat('-Z', 'Y').to_euler()
        light.data.color, light.data.energy, light.data.size = color, power, size
    bpy.ops.mesh.primitive_plane_add(size=200)
    bpy.context.object.data.materials.append(material('Sea glass backdrop', 'a4cdca'))
    preview = PROJECT / 'node_modules' / '.xinqing-local' / 'octopus-preview.png'
    preview.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(preview)
    bpy.ops.render.render(write_still=True)
