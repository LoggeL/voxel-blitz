"""Small studio for checking the asset at the bench and from the player eye."""

from pathlib import Path
import bpy

import hardsurface as hs
import pbr_bake as pb

VIEWS = {
    'hero': ((-0.81, 0.455, -1.16), (0, 0.017, -0.338), 48),
    'profile': ((-1.6, 0.01, -0.30), (0, 0.01, -0.30), 0.81),
    'rear': ((-0.765, 0.41, 0.62), (0, 0.018, -0.254), 45),
    'top': ((0, 1.4, -0.300), (0, 0.03, -0.3), 1.39),
    'fp': ((-0.184, 0.213, 0.360), (-0.184, 0.213, -1), 17.6),
    'gauge': ((-0.254, 0.233, 0.313), (-0.006, 0.068, 0.021), 75),
    'front': ((0, 0.074, -1.6), (0, 0.071, -0.21), 0.55),
    'jaws': ((-0.282, 0.27, -0.859), (0, 0.061, -0.523), 36),
}


def setup(mode='studio'):
    scene = bpy.context.scene
    rig = bpy.data.collections.new('Studio')
    scene.collection.children.link(rig)
    pb.use_gpu(scene)
    scene.cycles.samples = 10 if mode == 'clay' else 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = (1300, 740) if mode == 'clay' else (1920, 1080)
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('warm horizon')
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes['Background']
    axis = nt.nodes.new('ShaderNodeSeparateXYZ')
    view = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(view.outputs['Generated'], axis.inputs[0])
    shift = nt.nodes.new('ShaderNodeMapRange')
    shift.inputs[1].default_value = -0.32
    shift.inputs[2].default_value = 0.53
    nt.links.new(axis.outputs[2], shift.inputs[0])
    colors = nt.nodes.new('ShaderNodeValToRGB')
    colors.color_ramp.elements[0].color = (0.041, 0.051, 0.073, 1)
    colors.color_ramp.elements[1].color = (0.008, 0.011, 0.018, 1)
    nt.links.new(shift.outputs[0], colors.inputs[0])
    nt.links.new(colors.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.0

    def lamp(label, pos, power, span, color, width=None, target=(0, 0.03, -0.24)):
        data = bpy.data.lights.new(label, 'AREA')
        data.energy, data.size, data.color = power, span, color
        if width:
            data.shape = 'RECTANGLE'
            data.size_y = width
        ob = bpy.data.objects.new(label, data)
        rig.objects.link(ob)
        ob.location = hs.blender(pos)
        ob.rotation_euler = (hs.blender(target) - ob.location).to_track_quat('-Z', 'Y').to_euler()
        return ob

    lamp('softbox', (-0.75, 1.15, 0.39), 43, 1.05, (1, 0.91, 0.80))
    lamp('key', (-0.25, 0.84, -1.1), 29, 1.22, (1, 0.96, 0.93))
    lamp('edge', (1.0, 0.38, -0.58), 51, 0.25, (0.67, 0.83, 1), 1.35)
    lamp('paint', (-0.9, 0.2, -0.12), 10, 0.26, (1, 0.94, 0.90), 1.15)
    lamp('sole', (0.09, -0.8, -0.4), 9, 1.35, (0.67, 0.77, 1.0))
    lamp('back', (0.28, 0.11, 1.1), 11, 0.75, (0.84, 0.93, 1))

    camera = bpy.data.cameras.new('lens')
    ob = bpy.data.objects.new('camera', camera)
    rig.objects.link(ob)
    scene.camera = ob
    camera.clip_start = 0.01
    frame('hero')
    return rig


def frame(name):
    ob = bpy.context.scene.camera
    camera = ob.data
    pos, at, lens = VIEWS[name]
    ob.location = hs.blender(pos)
    ob.rotation_euler = (hs.blender(at) - ob.location).to_track_quat('-Z', 'Y').to_euler()
    camera.shift_x, camera.shift_y = {'hero': (-0.057, 0.031), 'rear': (-0.029, -0.013)}.get(name, (0, 0))
    if lens < 2:
        camera.type = 'ORTHO'
        camera.ortho_scale = lens
    else:
        camera.type = 'PERSP'
        camera.lens = lens


def arrange(tree):
    """Space the generated material nodes so individual layers stay editable."""
    columns = {}
    edges = {}
    for link in tree.links:
        edges.setdefault(link.to_node, []).append(link.from_node)

    def visit(node, col):
        if columns.get(node, -1) >= col:
            return
        columns[node] = col
        for parent in edges.get(node, ()):
            visit(parent, col + 1)

    for node in tree.nodes:
        if node.type in ('OUTPUT_MATERIAL', 'OUTPUT_WORLD'):
            visit(node, 0)
    levels = {}
    for node, col in columns.items():
        height = levels.get(col, 0)
        node.location = (300 - col * 320, -height)
        levels[col] = height + (620 if node.type == 'BSDF_PRINCIPLED' else 440)
    for node in tree.nodes:
        if node not in columns:
            node.location = (300, 360)


def workshop(st, markers, materials):
    """Make the saved Blender file ready to inspect, edit and render."""
    rig = setup()
    scene = bpy.context.scene
    rig.hide_viewport = True
    markers.hide_viewport = True
    arrange(scene.world.node_tree)
    for mat in materials.values():
        arrange(mat.node_tree)
    for part, objects in st.parts.items():
        group = bpy.data.collections.new(part)
        st.collection.children.link(group)
        for ob in objects:
            group.objects.link(ob)
            st.collection.objects.unlink(ob)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.overlay.show_floor = False
                space.overlay.show_axis_x = space.overlay.show_axis_y = False
                space.clip_start = 0.001
                space.shading.color_type = 'MATERIAL'
                space.shading.show_cavity = True
                view = space.region_3d
                view.view_location = hs.blender((0, 0.01, -0.31))
                view.view_rotation = scene.camera.rotation_euler.to_quaternion()
                view.view_distance = 1.16


def render(views, out, mode='clay'):
    scene = bpy.context.scene
    if not scene.camera:
        setup(mode)
    out = Path(out)
    out.mkdir(exist_ok=True, parents=True)
    for name in views:
        frame(name)
        scene.render.filepath = str(out / (mode + '-' + name + '.png'))
        bpy.ops.render.render(write_still=True)
