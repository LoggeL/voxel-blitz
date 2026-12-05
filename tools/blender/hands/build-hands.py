"""Build the first-person field gloves (four poses) and the three sleeve segments.

    blender --background --factory-startup --python-exit-code 1 \
      --python tools/blender/hands/build-hands.py [-- --fast]

Both gloves are right hands, with fingers pointing -Z, cuff +Z, back of hand +Y. The
game mirrors a pose for the left hand. The script fuses each glove's volumes into one
skin, lays armour, cuff and strap on it, unwraps everything into one atlas, paints
seams / stitching / weaves / wear per texel (paint.py), bakes the tangent normal and
occlusion maps, writes the runtime textures, saves the Blender study, renders studio
views and checks the anchor contract. export-game-assets.py then writes the glTF.
"""
import bpy
import bmesh
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent), str(HERE.parent / 'lib')]
import pbr_bake as pb                                   # noqa: E402
import paint                                             # noqa: E402
from field_sleeves import build_sleeves                  # noqa: E402
from glove import build_gloves, FINGERS, THUMB_BASE, POSES, skeleton   # noqa: E402
from rivet.model import MeshModel                        # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FAST = '--fast' in argv
ATLAS = 1024 if FAST else 2048
# HANDS_STUDY redirects the study (blend, renders, reports) without touching the stored one.
DOCS = Path(os.environ.get('HANDS_STUDY') or ROOT / 'docs/design/blender/hands').resolve()
TEXTURES = ROOT / 'public/assets/blender/textures/hands'
DOCS.mkdir(parents=True, exist_ok=True)
TEXTURES.mkdir(parents=True, exist_ok=True)

ASSET = 'HANDS'
SCENE_NAME = f'{ASSET} | Voxel Blitz hands study'
POSE_PARTS = list(POSES)
ARM_PARTS = ['forearm', 'upperarm', 'shoulder']
GROUPS = POSE_PARTS + ARM_PARTS
REVISION = 6

# --- arm segment contract (metres, each part in its own joint frame) --------
FOREARM_LEN = 0.31
UPPER_LEN = 0.34
WRIST_Z = 0.076
ARM_RADIUS = 0.080
SHOULDER_REACH = 0.16
CUFF_MIN_Z = 0.018
REACH = 0.25

# Material slots the skin system addresses: sRGB design colour, the painted mid value
# the texture multiplies it by, and the atlas texel weight.
SLOTS = {
    'glove leather': ('484b50', .70), 'ceramic armor': ('2c2e32', .74),
    'webbing': ('7a6546', .74), 'glove liner': ('2a2c30', .70), 'suit fabric': ('ffffff', 1.0),
}
TEXEL = {'trigger': 1.0, 'cradle': 1.0, 'grip': .82, 'support': .82,
         'forearm': .70, 'upperarm': .40, 'shoulder': .22}
LAYOUT = {name: (i*.34, 0.0, 0.0) for i, name in enumerate(GROUPS)}
FILES = {'albedo': 'hands-albedo.webp', 'normal': 'hands-normal.webp', 'orm': 'hands-orm.webp'}

started = time.time()


def say(*parts):
    print('[hands]', *parts, f'({time.time()-started:.0f}s)', flush=True)


def srgb_encode(c):
    return np.where(c <= .0031308, c*12.92, 1.055*np.power(np.maximum(c, 0), 1/2.4) - .055)


def factor(slot):
    colour, mid = SLOTS[slot]
    return tuple(float(v) for v in paint.srgb_to_linear(colour)/mid)


bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.name = SCENE_NAME
for obj in list(scene.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
scene.unit_settings.system = 'METRIC'


# --- fusing the glove skin ---------------------------------------------------
def fuse(volumes, name):
    verts, faces = [], []
    for v, f in volumes:
        offset = len(verts)
        verts.extend(v)
        faces.extend(tuple(offset+i for i in face) for face in f)
    mesh = bpy.data.meshes.new(name + ' volumes')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name + ' volumes', mesh)
    scene.collection.objects.link(obj)

    def evaluated(modifier_setup, source):
        modifier = modifier_setup(source)
        deps = bpy.context.evaluated_depsgraph_get()
        result = bpy.data.meshes.new_from_object(source.evaluated_get(deps))
        source.modifiers.remove(modifier)
        return result

    def remesh(source):
        modifier = source.modifiers.new('fuse', 'REMESH')
        modifier.mode = 'VOXEL'
        modifier.voxel_size = .0011 if FAST else .00068
        return modifier

    obj.data = evaluated(remesh, obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(5):
        bmesh.ops.smooth_vert(bm, verts=bm.verts, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    tree = BVHTree.FromBMesh(bm)
    triangles = len(bm.faces)
    bm.free()

    def decimate(source):
        modifier = source.modifiers.new('thin', 'DECIMATE')
        modifier.ratio = min(1.0, 7600/max(1, triangles))
        return modifier

    obj.data = evaluated(decimate, obj)
    out_verts = [tuple(v.co) for v in obj.data.vertices]
    out_faces = [tuple(p.vertices) for p in obj.data.polygons]
    bpy.data.objects.remove(obj, do_unlink=True)

    def cast(origin, direction):
        location, normal, _index, _dist = tree.ray_cast(Vector(origin), Vector(direction).normalized(), .2)
        return None if location is None else (tuple(location), tuple(normal))

    return out_verts, out_faces, cast


# --- parts -------------------------------------------------------------------
model = MeshModel()
build_gloves(model, fuse)
build_sleeves(model)
say('geometry built:', len(model.pieces), 'pieces')

PARTS = []
for index, piece in enumerate(model.pieces):
    mesh = bpy.data.meshes.new(piece.name)
    mesh.from_pydata(piece.verts, [], piece.faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = piece.smooth
    obj = bpy.data.objects.new(piece.name, mesh)
    material = bpy.data.materials.get(f'{ASSET} source | {piece.mat}') or bpy.data.materials.new(
        f'{ASSET} source | {piece.mat}')
    mesh.materials.append(material)
    obj['part'] = piece.part
    obj['hands_material'] = piece.mat
    obj['texel'] = TEXEL[piece.part]
    scene.collection.objects.link(obj)
    PARTS.append((obj, piece.part, piece.mat))
bpy.context.view_layer.update()

# --- contract assertions ---------------------------------------------------
points = [(Vector(obj.matrix_world @ v.co), obj.name, part) for obj, part, _ in PARTS for v in obj.data.vertices]
CONTRACT = []
palm_bounds, cuff_min_z = {}, {}
CUFF_WORDS = ('wrist', 'strap', 'sleeve', 'bracer')
for part in POSE_PARTS:
    title = part.title()
    owned = [(p, n) for p, n, g in points if g == part]
    palm_pts = [p for p, n in owned if n == f'{title} palm shell']
    mins = [min(p[i] for p in palm_pts) for i in range(3)]
    maxs = [max(p[i] for p in palm_pts) for i in range(3)]
    palm_bounds[part] = (mins, maxs)
    CONTRACT.append((f'{part} palm spans origin', all(lo < -.001 and hi > .001 for lo, hi in zip(mins, maxs)), True))
    cuff_min_z[part] = min(p[2] for p, n in owned if any(word in n for word in CUFF_WORDS))
    CONTRACT.append((f'{part} cuff z>{CUFF_MIN_Z}', cuff_min_z[part] > CUFF_MIN_Z, True))
    CONTRACT.append((f'{part} reach within {REACH}m', max(p.length for p, _ in owned), REACH))

arm_bounds = {}
for part, length in (('forearm', FOREARM_LEN), ('upperarm', UPPER_LEN)):
    owned = [p for p, _n, g in points if g == part]
    z_min, z_max = min(p.z for p in owned), max(p.z for p in owned)
    radius = max(math.hypot(p.x, p.y) for p in owned)
    arm_bounds[part] = {'z': [z_min, z_max], 'radius': radius}
    CONTRACT.append((f'{part} starts at its proximal joint', z_min < 0.0, True))
    CONTRACT.append((f'{part} reaches its distal joint', z_max > length, True))
    CONTRACT.append((f'{part} radius within {ARM_RADIUS}m', radius, ARM_RADIUS))
shoulder_pts = [p for p, _n, g in points if g == 'shoulder']
arm_bounds['shoulder'] = {'z': [min(p.z for p in shoulder_pts), max(p.z for p in shoulder_pts)],
                          'radius': max(math.hypot(p.x, p.y) for p in shoulder_pts)}
CONTRACT.append((f'shoulder reach within {SHOULDER_REACH}m', max(p.length for p in shoulder_pts), SHOULDER_REACH))
CONTRACT.append(('shoulder covers the joint',
                 min(p.z for p in shoulder_pts) < -.05 < .03 < max(p.z for p in shoulder_pts), True))

contract_failures = []
for name, measured, expected in CONTRACT:
    if isinstance(expected, bool):
        if measured != expected:
            contract_failures.append(f'{name}: got {measured}')
    elif measured > expected:
        contract_failures.append(f'{name}: measured {measured:.6f}, limit {expected}')


def audit_contact(tolerance=.0010):
    """Every authored part must meet another part of its own group."""
    deps = bpy.context.evaluated_depsgraph_get()
    findings = []
    for part in GROUPS:
        owned = [o for o, p, _ in PARTS if p == part]
        if len(owned) < 2:
            continue
        worlds, trees = {}, {}
        for obj in owned:
            evaluated = obj.evaluated_get(deps)
            mesh = evaluated.to_mesh()
            coords = [obj.matrix_world @ v.co for v in mesh.vertices]
            worlds[obj.name] = coords
            trees[obj.name] = BVHTree.FromPolygons(coords, [tuple(p.vertices) for p in mesh.polygons])
            evaluated.to_mesh_clear()
        for obj in owned:
            others = [n for n in trees if n != obj.name]
            if any(trees[obj.name].overlap(trees[n]) for n in others):
                continue
            nearest = min(trees[n].find_nearest(co)[3] for n in others for co in worlds[obj.name])
            if nearest > tolerance:
                findings.append(f'{part} | {obj.name}: nearest neighbour {nearest*1000:.2f} mm away')
    return findings


def audit_finger_gaps(minimum=.0003):
    """Beyond their roots, neighbouring finger stalls must not fuse into a mitten."""
    findings = []
    for pose in POSE_PARTS:
        chains = skeleton(pose)[:4]
        for left, right in zip(chains, chains[1:]):
            for k in (1, 2, 3):
                gap = (Vector(left['points'][k]) - Vector(right['points'][k])).length
                gap -= left['radii'][min(k, 3)] + right['radii'][min(k, 3)]
                if gap < minimum:
                    findings.append(f'{pose} | {left["name"]} / {right["name"]} joint {k}: gap {gap*1000:.2f} mm')
    return findings


floaters = audit_contact()
finger_gaps = audit_finger_gaps()
for label, lines in (('CONTRACT', contract_failures), ('FLOATING', floaters), ('FINGER GAP', finger_gaps)):
    say(f'{label} failures: {len(lines)}')
    for item in lines:
        say('  ', item)

# --- one atlas ---------------------------------------------------------------
sources = [o for o, _p, _m in PARTS]
for obj, part, _m in PARTS:
    obj.location = LAYOUT[part]
bpy.context.view_layer.update()
joined = pb.join_for_atlas(sources, f'{ASSET} atlas', GROUPS)
slot_of_source = [list(SLOTS).index(o['hands_material']) for o in sources]
for obj in sources:
    bpy.data.objects.remove(obj, do_unlink=True)
mesh = joined.data
# join() keeps the active object's frame: bake its transform into the vertices.
mesh.transform(joined.matrix_world)
joined.matrix_world = Matrix.Identity(4)
mesh.update()
source_index = np.empty(len(mesh.polygons), np.int32)
mesh.attributes['source'].data.foreach_get('value', source_index)
face_slot = np.array(slot_of_source, np.int32)[source_index]
face_part = np.empty(len(mesh.polygons), np.int32)
mesh.attributes['part'].data.foreach_get('value', face_part)
pb.unwrap(joined, margin=3/ATLAS, angle=62.0, shape='CONCAVE' if not FAST else 'AABB')
mesh = joined.data
say('unwrapped', pb.uv_coverage(joined))
while mesh.materials:
    mesh.materials.pop()
for slot in SLOTS:
    mesh.materials.append(bpy.data.materials.new(f'{ASSET} | {slot}'))
mesh.polygons.foreach_set('material_index', face_slot)
mesh.update()


# --- rasterise the atlas -----------------------------------------------------
def mesh_data(me):
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices)*3, np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    loop_vertex = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', loop_vertex)
    normals = np.empty(len(me.loops)*3, np.float32)
    me.corner_normals.foreach_get('vector', normals)
    normals = normals.reshape(-1, 3)
    uv = np.empty(len(me.loops)*2, np.float32)
    me.uv_layers[pb.ATLAS_UV].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    tri = np.empty(len(me.loop_triangles)*3, np.int32)
    me.loop_triangles.foreach_get('loops', tri)
    tri = tri.reshape(-1, 3)
    poly = np.empty(len(me.loop_triangles), np.int32)
    me.loop_triangles.foreach_get('polygon_index', poly)
    return co[loop_vertex], normals, uv, tri, poly


def rasterise(size):
    pos, nrm, uv, tri, poly = mesh_data(joined.data)
    position = np.zeros((size, size, 3), np.float32)
    normal = np.zeros((size, size, 3), np.float32)
    part = np.full((size, size), -1, np.int32)
    slot = np.full((size, size), -1, np.int32)
    pixels = uv*size - .5
    for t in range(len(tri)):
        a, b, c = tri[t]
        p0, p1, p2 = pixels[a], pixels[b], pixels[c]
        lo = np.maximum(np.floor(np.minimum(np.minimum(p0, p1), p2) - 1).astype(int), 0)
        hi = np.minimum(np.ceil(np.maximum(np.maximum(p0, p1), p2) + 1).astype(int), size-1)
        if lo[0] > hi[0] or lo[1] > hi[1]:
            continue
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0]+1), np.arange(lo[1], hi[1]+1))
        d = (p1[1]-p2[1])*(p0[0]-p2[0]) + (p2[0]-p1[0])*(p0[1]-p2[1])
        if abs(d) < 1e-9:
            continue
        w0 = ((p1[1]-p2[1])*(xs-p2[0]) + (p2[0]-p1[0])*(ys-p2[1]))/d
        w1 = ((p2[1]-p0[1])*(xs-p2[0]) + (p0[0]-p2[0])*(ys-p2[1]))/d
        w2 = 1 - w0 - w1
        # A hair of conservative coverage so shared edges leave no holes.
        slack = .6/max(1.0, math.sqrt(abs(d)))
        inside = (w0 >= -slack) & (w1 >= -slack) & (w2 >= -slack)
        strict = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        inside &= strict | (part[ys, xs] < 0)
        if not inside.any():
            continue
        x, y = xs[inside], ys[inside]
        weights = np.stack([w0[inside], w1[inside], w2[inside]], axis=1).astype(np.float32)
        position[y, x] = weights @ pos[[a, b, c]]
        normal[y, x] = weights @ nrm[[a, b, c]]
        part[y, x] = face_part[poly[t]]
        slot[y, x] = face_slot[poly[t]]
    normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-6)
    return position, normal, part, slot


def dilate(images, covered, rounds):
    covered = covered.copy()
    for _ in range(rounds):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(covered, step, axis)
            take = near & ~covered
            if not take.any():
                continue
            for image in images:
                image[take] = np.roll(image, step, axis)[take]
            covered |= take


position, normal, part_map, slot_map = rasterise(ATLAS)
say('rasterised', float((part_map >= 0).mean()))
albedo = np.zeros((ATLAS, ATLAS, 3), np.float32)
rough = np.full((ATLAS, ATLAS), .8, np.float32)
height = np.zeros((ATLAS, ATLAS), np.float32)
for part_index, part in enumerate(GROUPS):
    for slot_index, slot in enumerate(SLOTS):
        mask = (part_map == part_index) & (slot_map == slot_index)
        if not mask.any():
            continue
        local = position[mask] - np.array(LAYOUT[part], np.float32)
        nrm = normal[mask]
        if slot == 'suit fabric':
            colour, r, h = paint.paint_sleeve(part, local, nrm)
            albedo[mask], rough[mask], height[mask] = colour, r, h
        else:
            layer = (paint.paint_skin(part, local, nrm) if slot == 'glove leather'
                     else paint.GLOVE_PAINT[slot](local, nrm))
            albedo[mask] = np.clip(layer.albedo, 0, 1)[:, None]
            rough[mask], height[mask] = layer.rough, layer.height
        say('painted', part, slot, int(mask.sum()))
covered = part_map >= 0
dilate([albedo, rough, height], covered, 10)

# --- bake tangent normal and occlusion ---------------------------------------
pb.use_gpu(scene)
world = scene.world = bpy.data.worlds.new(f'{ASSET} studio world')
world.light_settings.distance = .028


def new_image(name, size, data, float_buffer=False):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=float_buffer, is_data=data)
    if data:
        img.colorspace_settings.name = 'Non-Color'
    return img


def fill(img, array):
    rgba = np.ones((array.shape[0], array.shape[1], 4), np.float32)
    rgba[:, :, :3] = array if array.ndim == 3 else array[:, :, None]
    img.pixels.foreach_set(rgba.ravel())
    img.update()


def read(img):
    size = img.size[0]
    buf = np.empty(size*size*4, np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape(size, size, 4)[:, :, :3].copy()


height_image = new_image('hands-height', ATLAS, True, float_buffer=True)
fill(height_image, height)
bake_nodes = []
for material in joined.data.materials:
    material.use_nodes = True
    tree = material.node_tree
    bsdf = tree.nodes['Principled BSDF']
    uvn = tree.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = pb.ATLAS_UV
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = height_image
    tex.interpolation = 'Cubic'
    tex.extension = 'EXTEND'
    tree.links.new(uvn.outputs[0], tex.inputs['Vector'])
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 1.0
    bump.inputs['Distance'].default_value = 1.0
    tree.links.new(tex.outputs['Color'], bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    target = tree.nodes.new('ShaderNodeTexImage')
    tree.nodes.active = target
    bake_nodes.append(target)
bpy.ops.object.select_all(action='DESELECT')
joined.select_set(True)
bpy.context.view_layer.objects.active = joined
scene.render.bake.margin = 10
scene.render.bake.margin_type = 'EXTEND'
scene.render.bake.use_selected_to_active = False
scene.render.bake.target = 'IMAGE_TEXTURES'


def bake(kind, size, samples, **options):
    img = new_image(f'hands-bake-{kind}', size, True)
    for node in bake_nodes:
        node.image = img
    scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind, **options)
    return read(img)


normal_map = bake('NORMAL', ATLAS, 8 if FAST else 24, normal_space='TANGENT')
say('normal baked')
occlusion = bake('AO', ATLAS//2, 32 if FAST else 128)[:, :, 0]
say('occlusion baked')


def halve(array):
    return (array[0::2, 0::2] + array[1::2, 0::2] + array[0::2, 1::2] + array[1::2, 1::2])*.25


def save(name, array, size, data, quality):
    img = new_image(f'hands-out-{name}', size, data)
    fill(img, np.clip(array, 0, 1).astype(np.float32))
    img.file_format = 'WEBP'
    img.save(filepath=str(TEXTURES / FILES[name]), quality=quality)


ao_full = np.repeat(np.repeat(occlusion, 2, 0), 2, 1)
cavity = np.clip(.38 + .62*np.power(np.clip(ao_full, 0, 1), 1.15), 0, 1)
save('albedo', srgb_encode(np.clip(albedo*cavity[:, :, None], 0, 1)), ATLAS, False, 90)
normal_small = halve(normal_map)
vectors = normal_small*2 - 1
vectors /= np.maximum(np.linalg.norm(vectors, axis=2, keepdims=True), 1e-6)
save('normal', vectors*.5 + .5, ATLAS//2, True, 92)
orm = np.ones((ATLAS//2, ATLAS//2, 3), np.float32)
orm[:, :, 0] = np.clip(.22 + .78*occlusion, 0, 1)
orm[:, :, 1] = np.clip(halve(rough), .05, 1)
orm[:, :, 2] = 0
save('orm', orm, ATLAS//2, True, 90)
say('textures written')

# --- delivery materials (what the game shades), saved with the study ----------
loaded = {}
for key, name in FILES.items():
    img = bpy.data.images.load(str(TEXTURES / name), check_existing=False)
    if key != 'albedo':
        img.colorspace_settings.name = 'Non-Color'
    loaded[key] = img
for slot, material in zip(SLOTS, joined.data.materials):
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    bsdf = tree.nodes.new('ShaderNodeBsdfPrincipled')
    tree.links.new(bsdf.outputs[0], out.inputs['Surface'])
    uvn = tree.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = pb.ATLAS_UV

    def tex(key):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = loaded[key]
        tree.links.new(uvn.outputs[0], node.inputs['Vector'])
        return node

    mix = tree.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1
    mix.inputs[2].default_value = (*factor(slot), 1)
    tree.links.new(tex('albedo').outputs['Color'], mix.inputs[1])
    tree.links.new(mix.outputs[0], bsdf.inputs['Base Color'])
    split = tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(tex('orm').outputs['Color'], split.inputs[0])
    tree.links.new(split.outputs[1], bsdf.inputs['Roughness'])
    bsdf.inputs['Metallic'].default_value = 0
    nmap = tree.nodes.new('ShaderNodeNormalMap')
    nmap.uv_map = pb.ATLAS_UV
    tree.links.new(tex('normal').outputs['Color'], nmap.inputs['Color'])
    tree.links.new(nmap.outputs[0], bsdf.inputs['Normal'])
    material['hands_material'] = slot
    material['gltf_tint'] = list(factor(slot))

joined['groups'] = json.dumps(GROUPS)
joined['slots'] = json.dumps(list(SLOTS))
joined['layout'] = json.dumps(LAYOUT)
# Finger joints of every pose: the game re-curls the stalls around each weapon (hand-fit.js).
joined['skeletons'] = json.dumps({pose: [
    {'points': [[round(v, 6) for v in p] for p in chain['points']],
     'radii': [round(v, 6) for v in chain['radii']],
     'lateral': [round(v, 6) for v in chain['lateral']]} for chain in skeleton(pose)]
    for pose in POSE_PARTS})
scene['asset_id'] = 'hands'
scene['revision'] = REVISION
BLEND = DOCS / 'hands.blend'
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), copy=True, compress=True, check_existing=False)
bpy.ops.file.make_paths_relative()
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND), copy=True, compress=True, check_existing=False)
say('study saved')


# --- per-part copies for renders and the portable GLB --------------------------
def part_object(index, name):
    me = joined.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    layer = bm.faces.layers.int['part']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != index], context='FACES')
    bmesh.ops.translate(bm, verts=bm.verts, vec=-Vector(LAYOUT[name]))
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj['part'] = name
    scene.collection.objects.link(obj)
    return obj


copies = {name: part_object(i, name) for i, name in enumerate(GROUPS)}
triangles = {}
for name, obj in copies.items():
    obj.data.calc_loop_triangles()
    triangles[name] = len(obj.data.loop_triangles)
bpy.data.objects.remove(joined, do_unlink=True)

scene.render.engine = 'CYCLES'
scene.cycles.samples = 12 if FAST else 40
scene.cycles.use_denoising = True
scene.cycles.seed = 20261204
scene.render.resolution_x, scene.render.resolution_y = 1100, 700
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (.30, .34, .40, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = .55


def aim(obj, loc, target, up=(0, 1, 0)):
    forward = (Vector(target) - Vector(loc)).normalized()
    right = forward.cross(Vector(up)).normalized()
    real_up = right.cross(forward).normalized()
    obj.matrix_world = Matrix((right.to_tuple() + (0,), real_up.to_tuple() + (0,),
                               (-forward).to_tuple() + (0,), tuple(loc) + (1,))).transposed()


lights = []
for name, kind, energy, size in (('Hands sun', 'SUN', 2.6, None), ('Hands key', 'AREA', 5.0, .4),
                                 ('Hands rim', 'AREA', 4.0, .3)):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    if size:
        data.size = size
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    lights.append(obj)
bpy.context.view_layer.update()
aim(lights[0], (.2, .9, .35), (0, 0, 0))
aim(lights[1], (-.34, .30, -.12), (0, 0, 0))
aim(lights[2], (.30, .18, .34), (0, 0, 0))
camera_data = bpy.data.cameras.new('Hands camera')
camera_data.lens = 70
camera = bpy.data.objects.new('Hands camera', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
FOCUS = (-.006, -.008, .002)
SHOTS = [
    ('trigger', 'side', (-.42, .07, -.02), FOCUS),
    ('trigger', 'rear-quarter', (-.24, .24, .30), FOCUS),
    ('cradle', 'rear-quarter', (-.24, .24, .30), FOCUS),
    ('cradle', 'front', (-.20, .10, -.36), FOCUS),
    ('grip', 'palm', (-.12, -.40, -.10), FOCUS),
    ('support', 'back', (.02, .44, .06), FOCUS),
    ('forearm', 'side', (-.74, .30, .17), (0, 0, .155)),
    ('upperarm', 'side', (-.80, .32, .18), (0, 0, .17)),
]
renders = []
for name, view, location, focus in SHOTS:
    for other, obj in copies.items():
        obj.hide_render = obj.hide_viewport = other != name
    bpy.context.view_layer.update()
    aim(camera, location, focus)
    scene.render.filepath = str(DOCS / f'render-{name}-{view}.png')
    bpy.ops.render.render(write_still=True)
    renders.append(f'render-{name}-{view}.png')
    say('render', name, view)
for obj in copies.values():
    obj.hide_render = obj.hide_viewport = False

bpy.ops.object.select_all(action='DESELECT')
for obj in copies.values():
    obj.select_set(True)
GLB = DOCS / 'hands.glb'
wanted = {'filepath': str(GLB), 'export_format': 'GLB', 'use_selection': True, 'export_yup': False,
          'export_extras': True, 'export_image_format': 'NONE', 'export_animations': False,
          'export_cameras': False, 'export_lights': False}
supported = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
bpy.ops.export_scene.gltf(**{k: v for k, v in wanted.items() if k in supported})

manifest = {
    'asset': 'HANDS',
    'asset_id': 'hands',
    'revision': REVISION,
    'kind': 'original first-person field gloves, four poses, plus rigid sleeve segments (visual game asset)',
    'blender': bpy.app.version_string,
    'authoring_script': 'tools/blender/hands/build-hands.py',
    'animation_group_nodes': GROUPS,
    'triangles': sum(triangles.values()),
    'triangles_per_part': triangles,
    'materials': list(SLOTS),
    'material_factors_linear': {slot: [round(v, 5) for v in factor(slot)] for slot in SLOTS},
    'textures': [f'textures/hands/{name}' for name in FILES.values()],
    'axes': {'authoring': 'glove-local: fingers -z, back of hand +y, thumb -x, cuff +z (consumed verbatim)',
             'map': 'game_x = x, game_y = y, game_z = z (identity bake)'},
    'contract_points': {'knuckle_line_z': [f[2] for f in FINGERS], 'cuff_min_z': CUFF_MIN_Z, 'reach': REACH,
                        'thumb_base': list(THUMB_BASE)},
    'arm_segments': {'wrist_z_glove_local': WRIST_Z, 'forearm_length': FOREARM_LEN,
                     'upper_arm_length': UPPER_LEN, 'radius_limit': ARM_RADIUS,
                     'shoulder_reach': SHOULDER_REACH,
                     'measured': {part: {'z': [round(v, 6) for v in bounds['z']],
                                         'radius': round(bounds['radius'], 6)}
                                  for part, bounds in arm_bounds.items()}},
    'files': {'blend': 'docs/design/blender/hands/hands.blend', 'glb': 'docs/design/blender/hands/hands.glb',
              'renders': renders, 'validation': 'docs/design/blender/hands/validation.json'},
}
(DOCS / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
validation = {
    'asset': 'HANDS', 'revision': REVISION,
    'passed': not (contract_failures or floaters or finger_gaps),
    'failures': contract_failures + [f'floating: {x}' for x in floaters] + [f'finger gap: {x}' for x in finger_gaps],
    'measured': {
        'palm_bounds': {part: {'min': [round(v, 6) for v in b[0]], 'max': [round(v, 6) for v in b[1]]}
                        for part, b in palm_bounds.items()},
        'cuff_min_z': {part: round(v, 6) for part, v in cuff_min_z.items()},
        'triangles_per_part': triangles,
    },
}
(DOCS / 'validation.json').write_text(json.dumps(validation, indent=2) + '\n')
say('done', json.dumps(triangles))
if floaters or finger_gaps or contract_failures:
    raise RuntimeError('hands contract failed')
