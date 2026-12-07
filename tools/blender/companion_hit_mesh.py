"""Bake a light, skinned copy for pointer hits on the web."""

import bpy


def make_hit_mesh(source, ratio):
    proxy = source.copy()
    proxy.data = source.data.copy()
    proxy.name = 'CompanionHitMesh'
    source.users_collection[0].objects.link(proxy)
    proxy.data.materials.clear()
    decimate = proxy.modifiers.new('Pointer mesh', 'DECIMATE')
    decimate.ratio = ratio
    proxy.modifiers.move(len(proxy.modifiers) - 1, 0)
    bpy.context.view_layer.objects.active = proxy
    proxy.select_set(True)
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    return proxy
