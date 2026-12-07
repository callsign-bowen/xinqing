"""Model the lunar base's central observatory and its five radial connections."""

from collections import defaultdict
from math import cos, exp, hypot, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
groups = defaultdict(lambda: ([], []))
rng = Random(42)


def material(name, color, roughness=.55, metal=.0, glow=0, alpha=1):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, alpha)
    mat.use_nodes = True
    pbr = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    for key, value in {
        'Base Color': (*color, 1), 'Roughness': roughness, 'Metallic': metal,
        'Emission Color': (*color, 1), 'Emission Strength': glow, 'Alpha': alpha,
    }.items():
        pbr.inputs[key].default_value = value
    if alpha != 1:
        mat.surface_render_method = 'BLENDED'
    return mat


ceramic = material('Warm white ceramic', (.72, .76, .80))
light_panel = material('Pale floor panels', (.57, .64, .70), .43, .13)
dark_panel = material('Brushed floor inserts', (.23, .29, .36), .50, .13)
steel = material('Blue grey alloy', (.29, .38, .46), .34, .42)
graphite = material('Graphite recesses', (.029, .045, .068), .54, .12)
navy = material('Petrol blue trim', (.026, .090, .16), .43, .30)
ice = material('Ice blue light strips', (.22, .72, 1), .29, glow=2.35)
white_light = material('Ceiling light diffusers', (.68, .86, 1), .30, glow=2.20)
amber = material('Amber safety markings', (.72, .29, .075), glow=.18)
glass = material('Observatory glazing', (.18, .36, .56), .22, .12, alpha=.105)
projection = material('Hologram volume', (.072, .38, .58), .22, glow=.56, alpha=.18)
display = material('Display glass', (.024, .13, .20), .38, glow=.41)
moon = [material('Regolith ' + name, (v, v * 1.04, v * 1.13), .94)
        for name, v in [('shade', .19), ('dust', .235), ('crest', .28)]]


def add(section, mat, vertices, faces):
    points, polygons = groups[section, mat]
    start = len(points)
    points.extend(vertices)
    polygons.extend(tuple(start + i for i in face) for face in faces)


def point(u, r, z, angle=0):
    c, s = cos(angle), sin(angle)
    return u * c + r * s, r * c - u * s, z


def box(section, mat, at, size, angle=0):
    x, y, z = at
    w, d, h = (v / 2 for v in size)
    vertices = [point(x + sx*w, y + sy*d, z + sz*h, angle)
                for sz in [-1, 1] for sx, sy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    add(section, mat, vertices, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
                                 (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])


def curve(section, mat, points, width, sides=5):
    path = [Vector(pos) for pos in points]
    vertices = []
    for i, pos in enumerate(path):
        axis = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        ref = Vector((1, 0, 0)) if abs(axis.z) > .91 else Vector((0, 0, 1))
        u = axis.cross(ref).normalized()
        v = axis.cross(u)
        vertices.extend(pos + width * (u*cos(j*tau/sides) + v*sin(j*tau/sides)) for j in range(sides))
    faces = [(i*sides+j, i*sides+(j+1)%sides, (i+1)*sides+(j+1)%sides, (i+1)*sides+j)
             for i in range(len(path)-1) for j in range(sides)]
    add(section, mat, vertices, faces)


def strip(section, mat, profile, a=0, b=tau, segments=72):
    steps = []
    for i in range(segments + 1):
        angle = a + (b-a)*i/segments
        steps.extend(point(0, r, z, angle) for r, z in profile)
    n = len(profile)
    faces = [(i*n+j, (i+1)*n+j, (i+1)*n+j+1, i*n+j+1)
             for i in range(segments) for j in range(n-1)]
    add(section, mat, steps, faces)


def floor_ring(section, mat, a, b, z, start=0, end=tau, steps=72):
    strip(section, mat, [(max(.001, a), z), (b, z)], start, end, steps)


def opening(width, height, bevel, bottom=.02):
    return [(-width, bottom+bevel), (-width+bevel, bottom), (width-bevel, bottom),
            (width, bottom+bevel), (width, height-bevel), (width-bevel, height),
            (-width+bevel, height), (-width, height-bevel)]


def frame(section, mat, bearing, rings):
    vertices = [point(u, radius, z, bearing) for outline, radius in rings for u, z in outline]
    faces = [(i*8+j, i*8+(j+1)%8, (i+1)*8+(j+1)%8, (i+1)*8+j)
             for i in range(len(rings)-1) for j in range(8)]
    add(section, mat, vertices, faces)


# Floor plates, dark expansion joints and recessed tracks carry the radial layout.
floor_ring('Hall floor', graphite, 0, 6.77, -.027)
for i in range(20):
    a, b = i*tau/20 + .006, (i+1)*tau/20 - .006
    for low, high, mat in [(1.45, 2.57, light_panel), (2.84, 4.74, light_panel if i%5 else dark_panel),
                           (4.99, 6.42, dark_panel if i%3 == 1 else light_panel)]:
        floor_ring('Hall floor', mat, low, high, 0, a, b, 7)
    floor_ring('Hall floor', navy, 4.81, 4.93, -.008, a, b, 7)
    floor_ring('Hall floor', steel, 2.73, 2.78, .002, a, b, 7)
    floor_ring('Hall floor', amber, 4.51, 4.59, .008, a+.025, a+.073, 3)
    box('Hall floor', dark_panel, (0, 5.71, .005), (.13,.58,.012), i*tau/20)
for radius in (2.67, 4.96, 6.52):
    floor_ring('Hall floor', steel, radius-.026, radius+.026, .006)

radius = 6.62
branches = [('Habitat 01', -76), ('Habitat 02', -35), ('Laboratory', 35), ('Power module', 76), ('Entrance vestibule', 180)]
bearings = [angle*pi/180 for _, angle in branches]


def reserved(angle):
    return any(abs((angle-bearing+pi)%tau-pi) < .214 for bearing in bearings)


for i in range(192):
    a, b = i*tau/192, (i+1)*tau/192
    if not reserved((a+b)/2):
        strip('Pressure shell', ceramic, [(radius-.30, .02), (radius, .54), (radius, 2.65),
              (radius-.26, 3.25), (radius-.58, 3.56)], a, b, 1)
        strip('Pressure shell', navy, [(radius-.318,.035), (radius-.222,.197)], a, b, 1)
    else:
        strip('Pressure shell', ceramic, [(radius-.20, 2.91), (radius-.26, 3.25),
              (radius-.58, 3.56)], a, b, 1)
    strip('Ceiling collar', ceramic, [(6.17, 3.13),(5.98, 3.46),(5.77, 3.66),(5.54, 3.78)], a, b, 1)
    if i%16 not in (0,1):
        strip('Ceiling collar', ice, [(5.90, 3.523), (5.83, 3.577)], a, b, 1)

for i in range(42):
    angle = i*tau/42
    if reserved(angle):
        continue
    box('Pressure shell', steel, (0, radius-.035, 1.39), (.52,.07,.33), angle)
    box('Pressure shell', dark_panel, (0, radius-.075, 1.39), (.40,.018,.22), angle)
    for row in range(4):
        box('Pressure shell', graphite, (0, radius-.089, 1.32+row*.043), (.29,.012,.011), angle)
    box('Pressure shell', amber, (0, radius-.248, .287), (.27,.036,.052), angle)
    if i%2 == 0:
        points = [point(0, r, z, angle) for r,z in [(6.22,.04),(6.45,.62),(6.48,2.59),(6.12,3.46)]]
        curve('Pressure shell', steel, points, .080, 6)
        curve('Pressure shell', ice, [point(0,6.38,1.84,angle), point(0,6.38,2.56,angle), point(0,6.23,2.94,angle)], .023)


for (label, _), angle in zip(branches, bearings):
    main = opening(1.30, 2.71, .32)
    inner = opening(1.16, 2.57, .29)
    outer = opening(1.54, 2.98, .37, -.09)
    frame(label, ceramic, angle, [(outer,6.19),(outer,6.45),(main,6.53)])
    frame(label, steel, angle, [(main,6.53),(main,6.68),(inner,6.75)])
    frame(label, navy, angle, [(inner,6.59),(inner,6.82)])
    frame(label, ceramic, angle, [(inner,6.78),(inner,9.72)])
    for station in (7.23, 8.43, 9.56):
        frame(label, steel, angle, [(inner,station-.04),(opening(1.10,2.49,.27),station),(inner,station+.09)])
        for side in (-1, 1):
            box(label, ice, (side*1.095, station, 1.43), (.031,.064,.73), angle)
    box(label, graphite, (0,8.12,-.025), (2.28,3.33,.07), angle)
    for i in range(5):
        box(label, light_panel, (0,6.65+i*.64,.008), (2.02,.605,.035), angle)
    for side in (-1, 1):
        box(label, ceramic, (side*1.54,6.55,1.48), (.36,.49,2.95), angle)
        box(label, ice, (side*1.312,6.36,1.49), (.043,.043,.93), angle)
        box(label, amber, (side*1.40,6.31,.27), (.13,.044,.055), angle)
        box(label, ice, (side*1.02,8.02,.059), (.041,2.68,.021), angle)
    box(label, white_light, (0,6.47,2.84), (.88,.052,.052), angle)
    if label == 'Entrance vestibule':
        box(label, steel, (0,9.57,2.41), (2.28,.23,.38), angle)
        for side, leaf in [(-1, 'HubExitRight'), (1, 'HubExitLeft')]:
            box(label, graphite, (side*.985,9.49,1.19), (.39,.32,2.39), angle)
            box(label, ice, (side*.79,9.30,1.36), (.028,.028,.64), angle)
            box(leaf, navy, (side*.39,9.58,1.18), (.761,.078,2.35), angle)
            box(leaf, steel, (side*.39,9.535,1.23), (.62,.022,1.87), angle)
    else:
        box(label, graphite, (0,9.76,1.32), (2.32,.12,2.66), angle)
        box(label, dark_panel, (0,9.67,1.27), (1.64,.07,2.05), angle)
        box(label, navy, (0,9.62,1.23), (.031,.015,2.01), angle)
    box(label, ice, (0,9.54,2.39), (.61,.032,.038), angle)
    for side in (-1, 1):
        box(label, dark_panel, (side*1.12, 7.78, 1.34), (.052,.56,.52), angle)
        box(label, display, (side*1.086, 7.78, 1.34), (.026,.43,.40), angle)
        for row in range(5):
            box(label, ice, (side*1.068, 7.73+row*.017, 1.23+row*.052), (.008,.14,.012), angle)
    for j in range(3):
        box(label, display, (.56+j*.085,9.57,1.46), (.048,.022,.23), angle)


# The observation canopy surrounds the room and leaves the exterior visible.
def canopy(radius, lift, z0, angle, elevation):
    return point(0, radius*cos(elevation), z0+lift*sin(elevation), angle)


for i in range(16):
    theta = i*tau/16
    curve('Canopy ribs', steel, [canopy(5.64,2.51,3.66,theta,k*pi/38) for k in range(19)], .054, 7)
for step in range(12):
    e0, e1 = step*pi/25,(step+1)*pi/25
    strip('Canopy glass', glass, [(5.65*cos(e0),3.67+2.53*sin(e0)), (5.65*cos(e1),3.67+2.53*sin(e1))])
for elevation in (.11,.60,1.10):
    r, z = 5.64*cos(elevation), 3.66+2.51*sin(elevation)
    strip('Canopy ribs', steel, [(r+.037,z-.032),(r-.025,z-.032),(r-.025,z+.032),(r+.037,z+.032)])

# Low central plinth, slanted operator controls and a navigational hologram.
strip('Central console', ceramic, [(1.36,.33),(1.67,.60),(1.68,.76),(1.54,.88),(1.20,.96)])
strip('Central console', steel, [(1.31,.10),(1.41,.30),(1.36,.35)])
strip('Central console', graphite, [(1.49,.018),(1.45,.10),(1.29,.13)])
floor_ring('Central console', dark_panel, 0, 1.23, .935)
floor_ring('Central console', ice, 1.49, 1.52, .024)
strip('Central console', ice, [(1.686,.67),(1.686,.700)])
floor_ring('Central console', navy, .98, 1.13, .986)
floor_ring('Central console', ice, .985, 1.012, .992)
for i in range(8):
    angle=i*tau/8
    box('Central console', graphite, (0,1.36,.951), (.48,.27,.053), angle)
    box('Central console', display, (0,1.36,.982), (.409,.208,.016), angle)
    for j in range(3):
        box('Central console', ice, (-.12+j*.11,1.35,.994), (.065,.020,.007), angle)
    box('Central console', navy, (0,1.367,.48), (.42,.09,.125), angle)

for step in range(11):
    e0, e1 = step*pi/22,(step+1)*pi/22
    strip('Hologram glass', projection, [(1.03*cos(e0),.988+.88*sin(e0)), (1.03*cos(e1),.988+.88*sin(e1))], segments=56)
for r in (.20,.37,.60,.79,.957):
    floor_ring('Hologram lines', ice, r-.008,r+.008,1.005, .24, tau-.13, 54)
for step in range(6):
    theta=step*tau/6
    curve('Hologram lines', ice, [canopy(1.028,.879,1,theta,k*pi/20) for k in range(9)], .0065, 5)
stars = [(.12,.0,1.31),(-.39,.16,1.56),(.48,.22,1.50),(.12,.41,1.66),
         (-.53,-.28,1.33),(.45,-.27,1.35),(.06,-.39,1.15),(.29,.56,1.28)]
for x,y,z in stars:
    box('Hologram lines', white_light, (x,y,z), (.033,.033,.033))
for a,b in [(0,1),(0,2),(0,6),(1,3),(1,4),(2,3),(2,5),(2,7),(4,6),(5,6)]:
    curve('Hologram lines', ice, [stars[a],stars[b]], .006, 5)


# Illuminated lunar ridges beyond the observation windows.
craters = [(rng.uniform(26,85), rng.uniform(0,tau), rng.uniform(1.7,5.7)) for _ in range(37)]
def landscape(r, angle):
    x, y, _ = point(0, r, 0, angle)
    z = -1.8 + 13.3*exp(-((r-41-3*sin(angle*5))/10)**2)
    z += (sin(x*.39+y*.16)*.68 + cos(y*.48-x*.13)*.60 + sin(x*1.02+y*.67)*.23) * min(1,r/24)
    for cr, ca, size in craters:
        cx,cy,_=point(0,cr,0,ca)
        dist=hypot(x-cx,y-cy)/size
        if dist < 1.5:
            z += .24*size*exp(-((dist-.92)/.16)**2) - .43*size*exp(-(dist/.67)**4)
    return x,y,z


for j in range(37):
    r = 13.0+j*2.17
    for i in range(112):
        a,b=i*tau/112,(i+1)*tau/112
        pts = [landscape(r,a),landscape(r,b),landscape(r+2.17,b),landscape(r+2.17,a)]
        add('Lunar ridge', rng.choices(moon,weights=(1,6,2))[0],pts,[(0,1,2),(0,2,3)])

collections = {}
for (label, mat),(vertices, faces) in groups.items():
    if label not in collections:
        group = bpy.data.collections.new(label)
        scene.collection.children.link(group)
        collections[label] = group
    data = bpy.data.meshes.new(label + ' | ' + mat.name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(data.name, data)
    collections[label].objects.link(obj)
    data.materials.append(mat)

camera_data = bpy.data.cameras.new('Entrance view')
camera = bpy.data.objects.new('Entrance view', camera_data)
scene.collection.objects.link(camera)
camera.location = (0,-6.11,1.73)
camera.rotation_euler = (Vector((0,0,2.03))-camera.location).to_track_quat('-Z','Y').to_euler()
camera_data.lens = 27
scene.camera = camera
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            area.spaces.active.region_3d.view_perspective = 'CAMERA'
            area.spaces.active.shading.color_type = 'MATERIAL'

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'tools/blender/lunar_hub.blend'))
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/lunar-hub.glb'),export_format='GLB',
                         export_cameras=False,export_animations=False,
                         export_draco_mesh_compression_enable=True,export_draco_position_quantization=16)
