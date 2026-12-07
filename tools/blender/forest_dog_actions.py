"""Add forest-specific poses to the existing dog. Run with Blender --background --python."""

from math import cos, pi, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from companion_hit_mesh import make_hit_mesh

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(ROOT / 'public/models/scene-dog-greeting.glb'))
scene = bpy.context.scene
rig = next(obj for obj in scene.objects if obj.type == 'ARMATURE')
mesh = next(obj for obj in rig.children if obj.type == 'MESH')
animation = rig.animation_data


def original(name):
    return 'mixamorig:' + name


bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, head, tail, parent in (
    ('Ear_L', (.23, -.045, .75), (.32, -.05, .49), 'Head'),
    ('Ear_R', (-.23, -.045, .75), (-.32, -.05, .49), 'Head'),
    ('Tail', (.01, .164, .225), (.01, .36, .21), 'Hips'),
    ('Muzzle', (0, -.187, .598), (0, -.31, .535), 'Head'),
    ('Brow_L', (.095, -.18, .705), (.095, -.18, .765), 'Head'),
    ('Brow_R', (-.095, -.18, .705), (-.095, -.18, .765), 'Head'),
    ('Paw_L', (.155, -.093, .445), (.237, -.122, .251), 'Spine2'),
    ('Paw_R', (-.155, -.093, .445), (-.237, -.122, .251), 'Spine2'),
):
    item = rig.data.edit_bones.new(name)
    item.head, item.tail = head, tail
    item.parent = rig.data.edit_bones[original(parent)]
bpy.ops.object.mode_set(mode='OBJECT')


def smooth(low, high, value):
    t = min(1, max(0, (value-low)/(high-low)))
    return t*t*(3-2*t)


groups = {name: mesh.vertex_groups.new(name=name) for name in
          ('Ear_L', 'Ear_R', 'Tail', 'Muzzle', 'Brow_L', 'Brow_R', 'Paw_L', 'Paw_R')}
for vertex in mesh.data.vertices:
    x, y, z = vertex.co
    lateral = abs(x)
    side = 'L' if x > 0 else 'R'
    sign = 1 if x > 0 else -1
    # The imported forepaws are sculpted pointing out and hooking back up.
    # Open that bend in the mesh itself, feathering into the shoulder and away from the ear.
    ear_boundary = .477 + .023*smooth(.19, .32, lateral)
    foreleg = (smooth(.15, .238, lateral) * smooth(.26, .373, z)
               * (1-smooth(ear_boundary, ear_boundary+.026, z)) * smooth(.012, .073, -y))
    if foreleg:
        bend = 1.16*foreleg
        horizontal = lateral-.155
        vertical = z-.445-.026*smooth(.225, .343, lateral)*foreleg
        vertex.co.x = sign*(.155 + horizontal*cos(bend) + vertical*sin(bend))
        vertex.co.z = .445 - horizontal*sin(bend) + vertical*cos(bend)
    ear = smooth(.19, .27, lateral) * smooth(.38, .49, z) * (1-smooth(.67, .81, z)) * (1-foreleg)
    tail = smooth(.19, .30, y) * smooth(.075, .12, z) * (1-smooth(.30, .42, z)) * (1-smooth(.12, .20, abs(x)))
    muzzle = smooth(.19, .30, -y) * smooth(.46, .54, z) * (1-smooth(.58, .65, z)) * (1-smooth(.09, .15, abs(x)))
    brow = smooth(.15, .23, -y) * (1-smooth(.015, .056, abs(abs(x)-.10))) * (1-smooth(.023, .057, abs(z-.716)))
    for joint, weight in ((f'Ear_{side}', ear), ('Tail', tail), ('Muzzle', muzzle*.77),
                          (f'Brow_{side}', brow*.73), (f'Paw_{side}', smooth(0, .84, foreleg)*.97)):
        if weight < .002:
            continue
        weights = [(group.group, group.weight) for group in vertex.groups]
        if not weights:
            continue
        for group, previous in weights:
            mesh.vertex_groups[group].add([vertex.index], previous*(1-weight), 'REPLACE')
        groups[joint].add([vertex.index], weight, 'REPLACE')
mesh.data.update()

# Take the supplied relaxed pose as the basis so all gestures start with planted feet.
base_track = next(track for track in animation.nla_tracks if track.name == 'Idle')
animation.action = None
for track in animation.nla_tracks:
    track.mute = track != base_track
scene.frame_set(round(base_track.strips[0].frame_start))
bpy.context.view_layer.update()
joints = rig.pose.bones
pose = {bone.name: bone.matrix_basis.decompose() for bone in joints}
axes = {bone.name: bone.matrix.to_quaternion().inverted() for bone in joints}

for track in animation.nla_tracks:
    track.mute = True


def rotate(name, angles):
    joint = joints[name]
    for axis, angle in zip(((1, 0, 0), (0, 1, 0), (0, 0, 1)), angles):
        if angle:
            joint.rotation_quaternion = joint.rotation_quaternion @ Quaternion(axes[name] @ Vector(axis), angle)


def lift(name, height):
    joints[name].location += axes[name] @ Vector((0, 0, height))


def frame_pose(clip, t, frame):
    for joint in joints:
        location, rotation, scale = pose[joint.name]
        joint.rotation_mode = 'QUATERNION'
        joint.location, joint.rotation_quaternion, joint.scale = location, rotation, scale

    phase = t*tau
    pulse = sin(pi*t)**2
    pitch, tilt, turn = .025*sin(phase), .025*sin(phase), 0
    tail, ears, smile, brow = .085*sin(phase*2), .04*sin(phase*2), 0, 0
    if clip == 'Camp_Idle':
        sniff = max(0, sin(phase - .65))**9
        pitch -= .22*sniff
        turn = .11*sin(phase) + .055*sniff*sin(phase*8)
        ears += .16*max(0, sin(phase+1.4))**17
        rotate(original('Spine2'), (-.055*sniff, .04*sin(phase), 0))
    elif clip == 'Camp_Walk':
        stride = sin(phase)
        for side, sign in (('Left', 1), ('Right', -1)):
            step = sign*stride
            rotate(original(side+'UpLeg'), (.36*step, 0, 0))
            rotate(original(side+'Leg'), (-.36*max(0,step), 0, 0))
            rotate(original(side+'Foot'), (-.16*step, 0, 0))
            rotate('Paw_L' if side == 'Left' else 'Paw_R', (-.12*step, 0, 0))
        lift(original('Hips'), .025*sin(phase)**2)
        tilt, ears, tail = .043*stride, .085*sin(phase*2), .15*stride
    elif clip == 'Camp_Greet':
        pitch += .13*pulse - .07*pulse*sin(phase)
        ears += .16*pulse
        tail += .42*pulse*sin(phase*3)
        smile, brow = .07*pulse, .013*pulse
    elif clip == 'Listen':
        pitch += .08
        tilt += .13
        ears += .16
        brow = .021
    elif clip == 'Think':
        pitch += .096
        tilt -= .22
        turn = -.09
        tail *= .24
        smile, brow = -.10, .015
    elif clip == 'Reply':
        pitch += pulse*(.081 + .095*sin(3*phase))
        tail += .48*pulse*sin(4*phase)
        smile = (.15 + .10*sin(4*phase))*pulse
        brow = .017*pulse
        rotate(original('Spine2'), (-.09*pulse, 0, 0))
    elif clip == 'Touch_Quick':
        tilt += .19*pulse
        ears += .19*pulse*sin(2*phase)
        tail += .37*pulse*sin(phase)
        smile, brow = .10*pulse, .009*pulse
    elif clip == 'Touch_Play':
        for side, start in (('Left', .12), ('Right', .38)):
            step = sin(pi*min(1, max(0, (t-start)/.24)))**2
            rotate(original(side+'UpLeg'), (.18*step, 0, 0))
            rotate(original(side+'Leg'), (-.23*step, 0, 0))
            lift(original(side+'UpLeg'), .018*step)
            rotate('Paw_L' if side == 'Left' else 'Paw_R', (-.075*step, 0, 0))
        pitch -= .12*pulse
        ears += .095*pulse*sin(3*phase)
        tail += .49*pulse*sin(4*phase)
        smile, brow = .21*pulse, .014*pulse
    elif clip == 'Touch_Head':
        pitch += .18*pulse
        ears -= .15*pulse
        tail += .39*sin(phase*3)*pulse
        smile, brow = -.072*pulse, -.012*pulse
    elif clip == 'Touch_Shoulder':
        turn, tilt = .40*pulse, -.13*pulse
        rotate(original('Spine2'), (0, -.15*pulse, .16*pulse))
        brow = .026*pulse
    elif clip.startswith('Touch_Ear_'):
        side = clip[-1]
        tilt = (.18 if side == 'L' else -.18)*pulse
        rotate('Ear_' + side, (.39*sin(phase*2)*pulse, 0, -.19*pulse))
        brow = .017*pulse
    elif clip.startswith('Touch_Paw_'):
        side = 1 if clip.endswith('_L') else -1
        pitch -= .29*pulse
        turn += .17*side*pulse
        tilt += .08*side*pulse
        tail += .13*sin(phase*2)*pulse
        brow = .012*pulse

    rotate(original('Head'), (pitch, tilt, turn))
    rotate('Ear_L', (.08*tail, ears, .03*sin(phase)))
    rotate('Ear_R', (-.08*tail, -ears, -.03*sin(phase)))
    rotate('Tail', (.025*sin(phase), 0, tail))
    rotate('Muzzle', (smile, 0, 0))
    lift('Brow_L', brow)
    lift('Brow_R', brow*(.48 if clip == 'Think' else 1))
    for joint in joints:
        for channel in ('location', 'rotation_quaternion', 'scale'):
            joint.keyframe_insert(channel, frame=frame, group=joint.name)


fps = scene.render.fps
durations = {'Camp_Idle': 8.5, 'Camp_Walk': .83, 'Camp_Greet': 1.6, 'Listen': 3, 'Think': 4, 'Reply': 3.4, 'Touch_Head': 1.4,
             'Touch_Shoulder': 1.35, 'Touch_Ear_L': 1.2, 'Touch_Ear_R': 1.2,
             'Touch_Paw_L': 1.7, 'Touch_Paw_R': 1.7, 'Touch_Quick': .71, 'Touch_Play': 1.58}
for clip, seconds in durations.items():
    length = round(fps*seconds)
    action = bpy.data.actions.new(clip)
    animation.action = action
    for frame in sorted({1 + round(length*step/32) for step in range(33)}):
        frame_pose(clip, (frame-1)/length, frame)
    animation.action = None
    track = animation.nla_tracks.new()
    track.name = clip
    track.strips.new(clip, 1, action)
    track.mute = True

for track in animation.nla_tracks:
    track.mute = False
hit_mesh = make_hit_mesh(mesh, .12)
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
mesh.select_set(True)
hit_mesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/forest-dog-actions.glb'), export_format='GLB',
                          use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS')
for track in animation.nla_tracks:
    track.mute = track.name != 'Camp_Idle'
hit_mesh.hide_render = True
hit_mesh.hide_set(True)
bpy.context.view_layer.objects.active = rig
scene.frame_end = 1 + round(fps*durations['Camp_Idle'])
scene.frame_set(22)
for screen in bpy.data.screens:
    for area in (area for area in screen.areas if area.type == 'VIEW_3D'):
        view = area.spaces.active
        view.shading.color_type = 'TEXTURE'
        view.region_3d.view_location = (0, 0, .50)
        view.region_3d.view_distance = 2.9
        view.region_3d.view_rotation = Vector((-.43, 4, -.6)).to_track_quat('-Z', 'Y')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_suffix('.blend')))
