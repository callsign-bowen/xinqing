"""Build the forest sign's travelling parrot with two shoulder pivots."""
from pathlib import Path
import bpy
import math
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = []
groups = {}
palette = {}
def paint(obj, color):
    if color not in palette:
        rgb = tuple(int(color[i:i+2], 16)/255 for i in (0, 2, 4))
        linear = tuple(((c+.055)/1.055)**2.4 if c>.04045 else c/12.92 for c in rgb)
        palette[color] = (*linear, 1)
    attr = obj.data.color_attributes.new(name="Plumage", type="FLOAT_COLOR", domain="POINT")
    attr.data.foreach_set("color", list(palette[color])*len(obj.data.vertices))
    parts.append(obj)
    return obj

def oval(name, pos, size, color, angle=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=pos)
    obj=bpy.context.object
    obj.name=name
    obj.scale=size
    obj.rotation_euler.y=angle
    for face in obj.data.polygons: face.use_smooth=True
    return paint(obj,color)

def rod(name,a,b,r,color):
    delta=Vector(b)-Vector(a)
    obj=oval(name,(Vector(a)+Vector(b))/2,(r,r,delta.length/2+r*.4),color)
    obj.rotation_euler=delta.to_track_quat('Z','Y').to_euler()

def block(name,pos,size,r,color):
    bpy.ops.mesh.primitive_cube_add(size=1,location=pos)
    obj=bpy.context.object
    obj.name=name
    obj.dimensions=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    bevel=obj.modifiers.new("Rounded edges","BEVEL")
    bevel.width=r
    bevel.segments=3
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    paint(obj,color)

def finish(name,pivot):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in parts: obj.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]
    bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    obj=parts[0]
    obj.name=name
    bpy.context.scene.cursor.location=pivot
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    obj.data.materials.append(material)
    groups[name]=obj
    parts.clear()

material=bpy.data.materials.new("Painted travel plumage")
material.use_nodes=True
shader=next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
colors=material.node_tree.nodes.new("ShaderNodeVertexColor")
colors.layer_name="Plumage"
material.node_tree.links.new(colors.outputs["Color"],shader.inputs["Base Color"])
shader.inputs['Roughness'].default_value=.56

oval("Pear shaped belly",(0,0,.49),(.32,.27,.46),"42A799")
oval("Nape",(0,-.025,.91),(.31,.275,.31),"3DAC9D")
oval("Apricot bib",(0,-.225,.65),(.205,.068,.184),"F7AC38")
for side in (-1,1):
    oval("Ivory cheek",(side*.154,-.248,.88),(.113,.055,.122),"FFEDBE")
    oval("Mandarin cheek",(side*.244,-.183,.893),(.067,.069,.082),"F4AE3C")
    oval("Eye rim",(side*.139,-.244,1.018),(.093,.058,.111),"F9F2DE")
    oval("Golden iris",(side*.139,-.291,1.017),(.062,.027,.078),"AC8836")
    oval("Pupil",(side*.139,-.312,1.026),(.045,.017,.062),"211F2C")
    oval("Catchlight",(side*.139-.014,-.326,1.053),(.014,.007,.017),"FFF9E8")
    oval("Ankle",(side*.122,-.015,.10),(.042,.044,.082),"685F70")
    for toe in (-1,0,1):
        rod("Gripping toe",(side*.122,-.02,.043),(side*.122+toe*.045,-.13+.015*abs(toe),.022),.014,"635966")
    rod("Back toe",(side*.122,.01,.037),(side*.122,.085,.018),.017,"635966")
    strap=[(side*.21,.17,.79),(side*.245,-.01,.866),(side*.215,-.19,.768),(side*.142,-.278,.475)]
    for a,b in zip(strap,strap[1:]): rod("Leather strap",a,b,.019,"82452C")
    oval("Tail plume",(side*.055,.265,.23),(.069,.079,.245),"287B89",side*.19)
oval("Lower mandible",(0,-.29,.854),(.086,.079,.069),"312D38")
# Successive elliptical sections curl the upper bill into a tapered hook.
verts=[]; faces=[]; rings=[(.997,-.273,.094,.061),(.965,-.307,.107,.082),(.914,-.33,.094,.088),(.861,-.365,.062,.06),(.81,-.384,.011,.018)]
for z,y,rx,ry in rings:
    for i in range(20):
        t=i*math.tau/20
        verts.append((rx*math.cos(t),y+ry*math.sin(t),z))
for j in range(len(rings)-1):
    for i in range(20):
        a=j*20+i;b=j*20+(i+1)%20
        faces.append((a,a+20,b+20,b))
faces.extend([tuple(range(20)),tuple(reversed(range(80,100)))])
mesh=bpy.data.meshes.new("Hooked bill");mesh.from_pydata(verts,[],faces);mesh.update()
obj=bpy.data.objects.new("Graphite bill",mesh);bpy.context.collection.objects.link(obj)
for face in mesh.polygons: face.use_smooth=True
paint(obj,"4D4956")
block("Camera case",(0,-.281,.414),(.279,.105,.186),.026,"924F32")
block("Brass camera top",(0,-.288,.496),(.28,.105,.045),.012,"CA9954")
block("Viewfinder",(0,-.291,.532),(.09,.063,.034),.008,"D4AC68")
for y,r,c in [(-.343,.078,"D7AD65"),(-.357,.065,"393541"),(-.371,.048,"29384B")]:
    oval("Camera lens",(0,y,.42),(r,.016,r),c)
oval("Lens reflection",(-.016,-.385,.438),(.013,.004,.011),"98C1CA")
finish("TravelParrot",(0,0,0))
for side,name in [(-1,"WingLeft"),(1,"WingRight")]:
    oval("Shoulder",(side*.267,.015,.608),(.122,.188,.253),"308F92",-side*.14)
    for row,(level,length,colors) in enumerate([(.388,.18,["324E88","376BA1","385C96"]),(.494,.147,["528A97","77AD70","4C9B91"]),(.604,.115,["508E98","75649A","408D91"])]):
        for i,c in enumerate(colors):
            oval("Layered flight feather",(side*(.324+.012*row),.025+(i-1)*.081,level+.02*i),(.061,.066,length),c,-side*.19)
    finish(name,(side*.255,0,.765))
    groups[name].parent=groups["TravelParrot"]

bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"tools/blender/travel_parrot.blend"))
bpy.ops.export_scene.gltf(filepath=str(ROOT/"scene-runtime/studies/forest-camp-natural-v4/travel-parrot.glb"),export_format="GLB")
