"""Build, bake and export the baked-atlas KRABER, CR-6 and ARCHER assets.

blender --background --factory-startup --python-exit-code 1 \
  --python tools/blender/titan-weapons/build.py -- kraber [chargerifle archer] [--fast] [--masters DIR]

Run make-decals.py first (system Python with PIL); rebuild.sh does both.
Writes public/assets/blender/<id>{,-world}.{gltf,bin}, WebP atlases under
public/assets/blender/textures/<id>/ and the manifest entries. PNG bake masters
go to --masters (default: a temporary directory).
"""
import importlib
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path[:0] = [str(HERE), str(HERE.parent / 'lib')]
import hardsurface as hs      # noqa: E402
import pbr_bake as pb         # noqa: E402
import runtime_gltf as rg     # noqa: E402
import kit                    # noqa: E402

OUT = ROOT / 'public/assets/blender'
MASKS = ROOT / 'docs/design/doppler/textures'
IDS = ('kraber', 'chargerifle', 'archer')
INK = (0.66, 0.66, 0.62)
QUALITY = {'albedo': 82, 'normal': 86, 'orm': 80}
ORM_SIZE = 1024

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FAST = '--fast' in argv
SIZE = 1024 if FAST else 2048
MASTERS = Path(argv[argv.index('--masters') + 1]) if '--masters' in argv else Path(tempfile.mkdtemp(prefix='vb-atlas-'))


def decal_factory(sign_images):
    def d(name, side, x, u0, u1, v0, v1, on, paint=INK, depth=0.14, reach=0.0012, centre=0.0):
        # `x` is the wall's half width about `centre` (a part baked off the gun's own axis).
        if name not in sign_images:
            sign_images[name] = pb.load_mask(HERE / f'decals/{name}.png')
        return {'image': sign_images[name], 'side': side, 'x': centre + side * abs(x), 'u0': u0, 'u1': u1, 'v0': v0, 'v1': v1,
                'on': on, 'paint': paint, 'depth': depth, 'reach': reach}
    return d


def runtime_material(name, key, spec):
    m = bpy.data.materials.new(f'{name} | {key}')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*spec['color'], 1)
    b.inputs['Roughness'].default_value = spec['rough']
    b.inputs['Metallic'].default_value = spec.get('metal', 0.0)
    if spec.get('alpha') is not None:
        b.inputs['Alpha'].default_value = spec['alpha']
    if spec.get('emissive'):
        b.inputs['Emission Color'].default_value = (*spec['emissive'], 1)
        b.inputs['Emission Strength'].default_value = spec['strength']
    m['runtime'] = key
    return m


def build(weapon):
    started = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    pb._TAPS.clear()
    geo = importlib.import_module(f'geo_{weapon}')
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    st = hs.Study(geo.NAME)
    geo.build(st)

    # ------------------------------------------------------------ surfaces
    masks = {'scratches': pb.load_mask(MASKS / 'wear-scratches.png'), 'smudge': pb.load_mask(MASKS / 'smudge-grunge.png'),
             'stipple': pb.load_mask(MASKS / 'stipple-height.png')}
    specs = kit.surfaces()
    if hasattr(geo, 'extra_surfaces'):
        specs.update(geo.extra_surfaces(specs, kit.srgb))
    decals = geo.decals(decal_factory({}))
    used = sorted({ob['mat'] for ob in st.objects})
    materials = {}
    for key in used:
        if key in kit.RUNTIME:
            materials[key] = runtime_material(geo.NAME, key, kit.RUNTIME[key])
        else:
            materials[key] = pb.surface(f'{geo.NAME} | {key}', specs[key], masks, decals)
    for ob in st.objects:
        ob.data.materials.append(materials[ob['mat']])
    # parts that move in play (lid, loose round) bake away from the shell that would occlude them
    offsets = getattr(geo, 'BAKE_OFFSETS', {})
    for ob in st.objects:
        if ob['part'] in offsets:
            ob.data.transform(Matrix.Translation(hs.blender(offsets[ob['part']])))

    # ------------------------------------------------------------ atlas
    parts = list(geo.PARTS)
    opaque = [ob for ob in st.objects if ob['mat'] not in kit.RUNTIME]
    clear = [ob for ob in st.objects if ob['mat'] in kit.RUNTIME]
    game = pb.join_for_atlas(opaque, geo.NAME, parts)
    sources = [ob.name for ob in opaque]
    for ob in st.objects:
        ob.hide_render = True
    st.collection.hide_render = True
    pb.unwrap(game, shape='AABB' if FAST else 'CONCAVE')
    coverage, uv_min, uv_max = pb.uv_coverage(game)
    masters = MASTERS / weapon
    paths = pb.bake(game, SIZE, masters, weapon, samples=10 if FAST else 20, ao_samples=24 if FAST else 64)

    # ------------------------------------------------------------ textures
    tex_dir = OUT / 'textures' / weapon
    tex_dir.mkdir(parents=True, exist_ok=True)
    uris = []
    for name in ('albedo', 'normal', 'orm'):
        dst = tex_dir / f'{weapon}-{name}.webp'
        cmd = ['cwebp', '-quiet', '-q', str(QUALITY[name]), '-m', '6']
        if name != 'albedo':
            cmd.append('-sharp_yuv')
        if name == 'orm' and SIZE > ORM_SIZE:
            cmd += ['-resize', str(ORM_SIZE), str(ORM_SIZE)]
        subprocess.run(cmd + [str(paths[name]), '-o', str(dst)], check=True)
        uris.append(f'textures/{weapon}/{dst.name}')

    # ------------------------------------------------------------ geometry
    me = game.data
    pos, nrm, uv, tri, poly = rg.mesh_arrays(me, pb.ATLAS_UV)
    part_of_poly = np.empty(len(me.polygons), np.int32)
    me.attributes['part'].data.foreach_get('value', part_of_poly)
    tri_part = part_of_poly[poly]
    for index, part in enumerate(parts):
        if part in offsets:
            pos[np.unique(tri[tri_part == index])] -= np.array(offsets[part], np.float32)

    dg = bpy.context.evaluated_depsgraph_get()
    runtime_prims = {}
    for ob in clear:
        cme = ob.evaluated_get(dg).to_mesh()
        cpos, cnrm, cuv, ctri, _ = rg.mesh_arrays(cme)
        cpos = cpos - np.array(offsets.get(ob['part'], (0, 0, 0)), np.float32)
        runtime_prims.setdefault((ob['part'], ob['mat']), []).append((cpos.copy(), cnrm.copy(), cuv.copy(), ctri.copy()))
        ob.evaluated_get(dg).to_mesh_clear()

    def writer(asset):
        w = rg.Writer(asset, 'Voxel Blitz baked-atlas runtime export')
        albedo, normal, orm = w.textures(uris)
        w.atlas = w.material({
            'name': f'{geo.NAME} | atlas',
            'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 1.0, 'roughnessFactor': 1.0,
                                     'baseColorTexture': {'index': albedo}, 'metallicRoughnessTexture': {'index': orm}},
            'normalTexture': {'index': normal, 'scale': 1.0},
            'occlusionTexture': {'index': orm, 'strength': 1.0},
            'extras': {'partMaterial': 'atlas', 'bakedAtlas': True}})
        w.runtime = {}
        for key in sorted({k for _, k in runtime_prims}):
            spec = kit.RUNTIME[key]
            definition = {
                'name': f'{geo.NAME} | {key}',
                'pbrMetallicRoughness': {'baseColorFactor': [*spec['color'], spec.get('alpha', 1.0)],
                                         'metallicFactor': spec.get('metal', 0.0), 'roughnessFactor': spec['rough']},
                'extras': {'partMaterial': key}}
            if spec.get('alpha') is not None:
                definition['alphaMode'] = 'BLEND'
                definition['extras']['glass'] = True
            if spec.get('emissive'):
                definition['emissiveFactor'] = list(spec['emissive'])
                definition['extensions'] = {'KHR_materials_emissive_strength': {'emissiveStrength': spec['strength']}}
                w.doc['extensionsUsed'] = ['KHR_materials_emissive_strength']
            w.runtime[key] = w.material(definition)
        return w

    def reduced(part_index, dropped, ratio):
        """Atlas faces of one part without the dropped detail sources, collapsed to `ratio`."""
        bm = bmesh.new()
        bm.from_mesh(me)
        part_layer = bm.faces.layers.int['part']
        source_layer = bm.faces.layers.int['source']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[part_layer] != part_index or f[source_layer] in dropped],
                         context='FACES')
        if not bm.faces:
            bm.free()
            return None
        mesh = bpy.data.meshes.new('lod')
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new('lod', mesh)
        bpy.context.scene.collection.objects.link(ob)
        mod = ob.modifiers.new('collapse', 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        graph = bpy.context.evaluated_depsgraph_get()
        graph.update()
        out = bpy.data.meshes.new_from_object(ob.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
        if 'custom_normal' in out.attributes:
            out.attributes.remove(out.attributes['custom_normal'])
        for polygon in out.polygons:
            polygon.use_smooth = True
        out.set_sharp_from_angle(angle=0.66)
        lpos, lnrm, luv, ltri, _ = rg.mesh_arrays(out, pb.ATLAS_UV)
        bpy.data.meshes.remove(out)
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(mesh)
        return lpos, lnrm, luv, ltri

    bounds = {}

    def write(target, lod=None):
        for index, part in enumerate(parts):
            prims = []
            if lod is None:
                sel = tri_part == index
                if sel.any():
                    prims.append(target.primitive(pos, nrm, uv, tri[sel], target.atlas, {'part': part})[0])
                    pts = pos[tri[sel].reshape(-1)]
                    bounds[part] = (pts.min(axis=0), pts.max(axis=0))
            else:
                arrays = reduced(index, *lod)
                if arrays is not None:
                    arrays = (arrays[0] - np.array(offsets.get(part, (0, 0, 0)), np.float32), *arrays[1:])
                    prims.append(target.primitive(*arrays, target.atlas, {'part': part})[0])
            for (cpart, cmat), chunks in runtime_prims.items():
                if cpart != part:
                    continue
                offset, P, N, U, T = 0, [], [], [], []
                for cpos, cnrm, cuv, ctri in chunks:
                    P.append(cpos); N.append(cnrm); U.append(cuv); T.append(ctri + offset)
                    offset += len(cpos)
                prims.append(target.primitive(np.concatenate(P), np.concatenate(N), np.concatenate(U),
                                              np.concatenate(T), target.runtime[cmat], {'part': part, 'clear': cmat})[0])
            if prims:
                target.node(part, prims)
        for name, marker in geo.MARKERS.items():
            target.node(name if name not in parts else f'marker-{name}', translation=marker,
                        extras={'role': 'gameplay mount marker'})
        contract = {'markers': {k: [round(float(v), 5) for v in p] for k, p in geo.MARKERS.items()},
                    'sightHeight': geo.MARKERS['sight'][1], **getattr(geo, 'CONTRACT', {})}
        target.doc['asset']['extras']['contract'] = contract

    full = writer(weapon)
    write(full)
    size = full.write(OUT / f'{weapon}.gltf')
    dropped = {i for i, name in enumerate(sources) if any(key in name for key in geo.WORLD_DROP)}
    world = writer(f'{weapon}-world')
    write(world, (dropped, geo.WORLD_RATIO))
    world_size = world.write(OUT / f'{weapon}-world.gltf')

    # the brake / crown face must sit on the gameplay muzzle
    front = float(min(bounds[p][0][2] for p in bounds if p in ('body',)))
    if abs(front + geo.MUZZLE_U) > 2e-4 and getattr(geo, 'CHECK_MUZZLE', True):
        raise SystemExit(f'[{weapon}] muzzle face at z={front:.5f}, expected {-geo.MUZZLE_U}')

    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    entries = [{'asset': weapon, 'source_parts': len(st.objects), 'draws': full.draws, 'triangles': full.triangles,
                'geometry_bytes': size},
               {'asset': f'{weapon}-world', 'source_parts': len(sources) - len(dropped), 'draws': world.draws,
                'triangles': world.triangles, 'geometry_bytes': world_size}]
    keys = {e['asset'] for e in entries}
    manifest['assets'] = sorted([a for a in manifest['assets'] if a['asset'] not in keys] + entries,
                                key=lambda a: a['asset'])
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    report = {'weapon': weapon, 'atlas': SIZE, 'coverage': round(coverage, 3), 'uv': [uv_min, uv_max],
              'full': entries[0], 'world': entries[1],
              'textures': {Path(u).name: (OUT / u).stat().st_size for u in uris},
              'bounds': {p: [[round(float(v), 4) for v in lo], [round(float(v), 4) for v in hi]]
                         for p, (lo, hi) in bounds.items()},
              'seconds': round(time.time() - started, 1)}
    print('[report]', json.dumps(report))


for weapon in [a for a in argv if a in IDS] or IDS:
    build(weapon)
