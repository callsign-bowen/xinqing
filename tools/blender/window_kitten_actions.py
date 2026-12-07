"""Build quiet-window kitten poses from the supplied textured rig."""

from math import pi, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(ROOT / 'public/models/window-kitten-rebound.glb'))
scene = bpy.context.scene
rig = next(obj for obj in scene.objects if obj.type == 'ARMATURE')
mesh = next(obj for obj in rig.children if obj.type == 'MESH')
animation = rig.animation_data
animation.action = None
for track in list(animation.nla_tracks):
    animation.nla_tracks.remove(track)


def joint(name):
    return 'mixamorig:' + name


eyes = {'Eye_L': (.077, -.308, .627), 'Eye_R': (-.136, -.322, .678)}
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, head, end, parent in (
    ('Ear_L', (.193, -.14, .738), (.282, -.137, .824), joint('Head')),
    ('Ear_R', (-.214, -.115, .808), (-.266, -.126, .948), joint('Head')),
    ('Tail', (.085, .232, .125), (.238, .216, .158), joint('Hips')),
    ('Tail_Tip', (.238, .216, .158), (.395, .148, .327), 'Tail'),
    ('Muzzle', (-.065, -.266, .541), (-.065, -.30, .485), joint('Head')),
    *((name, at, (at[0], at[1], at[2]+.06), joint('Head')) for name, at in eyes.items()),
):
    bone = rig.data.edit_bones.new(name)
    bone.head, bone.tail = head, end
    bone.parent = rig.data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')


def smooth(low, high, value):
    t = min(1, max(0, (value-low)/(high-low)))
    return t*t*(3-2*t)


groups = {name: mesh.vertex_groups.new(name=name) for name in ('Ear_L', 'Ear_R', 'Tail', 'Tail_Tip', 'Muzzle', *eyes)}
for vertex in mesh.data.vertices:
    x, y, z = vertex.co
    left = smooth(.18, .26, x) * smooth(.72, .819, z)
    right = smooth(.18, .245, -x) * smooth(.79, .92, z)
    tail = smooth(.13, .287, x) * smooth(.116, .185, y) * (1-smooth(.32, .45, z))
    tip = tail * smooth(.245, .362, x)
    muzzle = smooth(.22, .303, -y) * (1-smooth(.047, .074, abs(x+.062))) * (1-smooth(.018, .055, abs(z-.51)))
    region = [('Ear_L', left*.88), ('Ear_R', right*.90), ('Tail', tail-tip), ('Tail_Tip', tip), ('Muzzle', muzzle*.74)]
    for name, (cx, _, cz) in eyes.items():
        distance = (((x-cx)/.071)**2 + ((z-cz)/.071)**2)**.5
        grip = (1-smooth(.60, 1.24, distance)) * smooth(.211, .287, -y)
        region.append((name, grip*.98))
    for name, weight in region:
        if weight < .002:
            continue
        previous = [(g.group, g.weight) for g in vertex.groups]
        for group, amount in previous:
            mesh.vertex_groups[group].add([vertex.index], amount*(1-weight), 'REPLACE')
        groups[name].add([vertex.index], weight, 'REPLACE')


bones = rig.pose.bones
for bone in bones:
    bone.rotation_mode = 'QUATERNION'
    bone.matrix_basis.identity()
bpy.context.view_layer.update()


# The supplied mesh was bound in the original standing pose.
base = {b.name: b.matrix_basis.decompose() for b in bones}
axes = {b.name: b.matrix.to_quaternion().inverted() for b in bones}


def turn(name, x=0, y=0, z=0):
    bone = bones[name]
    for axis, angle in zip(((1,0,0),(0,1,0),(0,0,1)), (x,y,z)):
        if angle:
            bone.rotation_quaternion = bone.rotation_quaternion @ Quaternion(axes[name] @ Vector(axis), angle)


def key_pose(name, t, frame):
    for bone in bones:
        bone.location, bone.rotation_quaternion, bone.scale = base[bone.name]
    phase = tau*t
    pulse = sin(pi*t)**2
    blink = max(0, 1-abs(t-.53)/.075)**.7 if name == 'Rest' else 0
    gaze, tilt, pitch = .025*sin(phase), .027*sin(phase), .018*sin(phase)
    ears, tail, mouth = .035*sin(phase), .082*sin(phase*2), -.14
    squint = 0
    if name == 'Rest':
        tail += .10*sin(phase*3)
    elif name == 'Walk':
        stride = sin(phase)
        for side, sign in (('Left', 1), ('Right', -1)):
            step = sign*stride
            turn(joint(side+'UpLeg'), x=.32*step)
            turn(joint(side+'Leg'), x=-.40*max(0,step))
            turn(joint(side+'Foot'), x=-.13*step)
        hip = joint('Hips')
        bones[hip].location += axes[hip] @ Vector((0, 0, .018*stride**2))
        tilt, tail, ears = .036*stride, .17*stride, .072*sin(phase*2)
    elif name == 'Listen':
        tilt += .11
        pitch += .105
        ears += .135
    elif name == 'Think':
        tilt -= .19
        gaze += .085
        pitch += .09
        squint = .18
        tail *= .35
    elif name == 'Reply':
        pitch += pulse*(.105 + .064*sin(phase*3))
        mouth += pulse*(.12 + .1*sin(phase*4))
        ears += .095*pulse
    elif name == 'Greet':
        pitch += .15*pulse
        blink = .85*pulse
        tail += .27*pulse*sin(phase*2)
    elif name.startswith('Touch_Quick_'):
        side = 1 if name.endswith('_L') else -1
        tilt += .16*side*pulse
        gaze += .12*side*pulse
        turn('Ear_L' if side > 0 else 'Ear_R', x=.19*pulse)
        blink = sin(pi*max(0, (t-.32)/.68))**2
    elif name.startswith('Touch_Play_'):
        side = 1 if name.endswith('_L') else -1
        retreat = sin(pi*min(t/.72, 1))**2
        peek = sin(pi*max(0, (t-.53)/.47))**2
        turn(joint('Spine1'), x=-.10*retreat + .073*peek)
        pitch += -.10*retreat + .14*peek
        gaze += .16*side*pulse
        turn('Ear_L', x=.16*side*pulse)
        turn('Ear_R', x=-.16*side*pulse)
        tail += .39*side*pulse*sin(phase*2)
        squint = .27*retreat
    elif name == 'Touch_Head':
        pitch += .13*pulse
        tilt += .12*pulse
        blink = .81*pulse
        ears -= .077*pulse
    elif name == 'Touch_Tail':
        gaze += .21*pulse
        tilt -= .095*pulse
        ears -= .22*pulse
        tail += .61*pulse*sin(phase*1.5)
        squint = .19*pulse
    elif name.startswith('Touch_Paw_'):
        sign = 1 if name.endswith('_L') else -1
        pitch -= .24*pulse
        gaze += .18*sign*pulse
        paw = joint(('Left' if sign > 0 else 'Right')+'Hand')
        turn(paw,x=.055*pulse,y=.025*sign*pulse)
        squint = .15*pulse
    turn(joint('Head'), pitch,tilt,gaze)
    turn('Ear_L',z=ears)
    turn('Ear_R',z=-ears*.92)
    turn('Tail',z=.37*tail)
    turn('Tail_Tip',x=.30*tail,z=tail)
    turn('Muzzle',x=mouth)
    for key in eyes:
        bones[key].scale.y *= 1-min(.90,.90*blink+squint)
    bones[joint('Spine1')].scale.x *= 1 + .006*sin(phase)
    for bone in bones:
        for channel in ('location','rotation_quaternion','scale'):
            bone.keyframe_insert(channel, frame=frame, group=bone.name)


durations = {'Rest':7.6,'Walk':.77,'Listen':3.6,'Think':4.2,'Reply':3.15,'Greet':1.8,
             'Touch_Head':1.65,'Touch_Tail':1.5,'Touch_Paw_L':1.55,'Touch_Paw_R':1.55,
             'Touch_Quick_L':.71,'Touch_Quick_R':.71,'Touch_Play_L':1.67,'Touch_Play_R':1.67}
for name, seconds in durations.items():
    length = round(scene.render.fps*seconds)
    action = bpy.data.actions.new(name)
    animation.action = action
    frames = {1+round(length*i/36) for i in range(37)}
    for frame in sorted(frames):
        key_pose(name, (frame-1)/length, frame)
    animation.action = None
    track = animation.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, action)
    track.mute = True

for track in animation.nla_tracks:
    track.mute = False
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
mesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(ROOT / 'public/models/window-kitten-actions.glb'), export_format='GLB',
                          use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS')
for track in animation.nla_tracks:
    track.mute = track.name != 'Rest'
scene.frame_end = 1 + round(scene.render.fps*durations['Rest'])
scene.frame_set(13)
for screen in bpy.data.screens:
    for area in (area for area in screen.areas if area.type == 'VIEW_3D'):
        view = area.spaces.active
        view.shading.color_type = 'TEXTURE'
        view.region_3d.view_location = (0,0,.46)
        view.region_3d.view_distance = 2.8
        view.region_3d.view_rotation = Vector((-.7,3,-.6)).to_track_quat('-Z','Y')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_suffix('.blend')))

if '--preview' in sys.argv:
    bpy.ops.object.camera_add(location=(.65,-3,.99))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((0,0,.42))-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type, camera.data.ortho_scale = 'ORTHO', 1.19
    scene.camera = camera
    for location, power, size in (((1,-2,3),310,3),((-2,1,2),100,3)):
        bpy.ops.object.light_add(type='AREA',location=location)
        light = bpy.context.object
        light.rotation_euler = (Vector((0,0,.42))-light.location).to_track_quat('-Z','Y').to_euler()
        light.data.energy, light.data.size = power, size
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 560
    scene.render.resolution_percentage = 100
    target = ROOT / 'node_modules/.xinqing-local/kitten-rest.png'
    target.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(target)
    bpy.ops.render.render(write_still=True)
