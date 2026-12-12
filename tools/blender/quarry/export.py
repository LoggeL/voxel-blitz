"""One mesh per rigid group for full and remote QUARRY, sharing three maps."""

import bmesh
import bpy
import numpy as np

import geometry as geo
import pbr_bake as pb
import runtime_gltf as rg


def make_writer(name, uris, special):
    w = rg.Writer(name, 'Voxel Blitz | QUARRY baked-atlas export')
    albedo, normal, orm = w.textures(uris)
    w.doc['extensionsUsed'] = ['KHR_materials_emissive_strength']
    w.doc['asset']['extras'] = {
        'blenderAsset': name,
        'contract': {
            'markers': geo.MARKERS,
            'sightHeight': geo.MARKERS['sight'][1],
            'cellCount': 6,
            'maxJawAngle': 0.13,
            'needleSweep': -4.18,
        },
    }
    w.atlas = w.material(
        {
            'name': 'QUARRY | atlas',
            'pbrMetallicRoughness': {
                'baseColorFactor': [1, 1, 1, 1],
                'metallicFactor': 1.0,
                'roughnessFactor': 1.0,
                'baseColorTexture': {'index': albedo},
                'metallicRoughnessTexture': {'index': orm},
            },
            'normalTexture': {'index': normal, 'scale': 1.0},
            'occlusionTexture': {'index': orm, 'strength': 1.0},
            'extras': {'partMaterial': 'atlas', 'bakedAtlas': True},
        }
    )
    w.live = {}
    for key, spec in special.items():
        material = {
            'name': 'QUARRY | ' + key,
            'pbrMetallicRoughness': {
                'baseColorFactor': [*spec['color'], spec.get('alpha', 1)],
                'metallicFactor': 0,
                'roughnessFactor': spec['rough'],
            },
            'extras': {'partMaterial': key},
        }
        if 'alpha' in spec:
            material['alphaMode'] = 'BLEND'
            material['extras']['glass'] = True
        if 'emissive' in spec:
            material['emissiveFactor'] = spec['emissive']
            material['extensions'] = {'KHR_materials_emissive_strength': {'emissiveStrength': spec['strength']}}
        w.live[key] = w.material(material)
    return w


def compact(me, index, dropped, ratio):
    """Drop unresolvable details before simplification, retaining atlas seams."""
    bm = bmesh.new()
    bm.from_mesh(me)
    part = bm.faces.layers.int['part']
    source = bm.faces.layers.int['source']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[part] != index or f[source] in dropped], context='FACES')
    if not bm.faces:
        bm.free()
        return None
    data = bpy.data.meshes.new('simplified')
    bm.to_mesh(data)
    bm.free()
    ob = bpy.data.objects.new('simplified', data)
    bpy.context.scene.collection.objects.link(ob)
    merge = ob.modifiers.new('distance', 'DECIMATE')
    merge.ratio = ratio
    merge.use_collapse_triangulate = True
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    reduced = bpy.data.meshes.new_from_object(ob.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    if 'custom_normal' in reduced.attributes:
        reduced.attributes.remove(reduced.attributes['custom_normal'])
    for face in reduced.polygons:
        face.use_smooth = True
    reduced.set_sharp_from_angle(angle=0.66)
    arrays = rg.mesh_arrays(reduced, pb.ATLAS_UV)
    bpy.data.meshes.remove(reduced)
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(data)
    return arrays[:4]


def batch(arrays):
    flat = [[] for _ in range(4)]
    offset = 0
    for pos, norm, uv, tri in arrays:
        for i, v in enumerate([pos, norm, uv, tri + offset]):
            flat[i].append(v)
        offset += len(pos)
    return tuple(np.concatenate(values) for values in flat)


def primitive(w, arrays, mat, part):
    pos, norm, uv, tri = arrays

    # Match the delivery grids from tools/optimize-assets.mjs. Quantize
    # only our own buffers, preserving position and the existing library.
    def snap(data, k):
        snapped = np.floor(data * k + 0.5) / k
        snapped[snapped == 0] = 0
        return snapped

    assert np.isfinite(pos).all() and np.isfinite(norm).all() and np.isfinite(uv).all()
    return w.primitive(pos, snap(norm, 1024), snap(uv, 8192), tri, mat, {'part': part})[0]


def export_lods(directory, game, opaque, live, uris, special):
    me = game.data
    coords, nrm, uv, tri, poly = rg.mesh_arrays(me, pb.ATLAS_UV)
    ids = np.empty(len(me.polygons), np.int32)
    me.attributes['part'].data.foreach_get('value', ids)
    faceids = ids[poly]
    graph = bpy.context.evaluated_depsgraph_get()
    groups = {}
    for ob in live:
        evaluated = ob.evaluated_get(graph)
        arrays = rg.mesh_arrays(evaluated.to_mesh())[:4]
        groups.setdefault((ob['part'], ob['mat']), []).append(arrays)
        evaluated.to_mesh_clear()
    assert abs(float(coords[:, 2].min()) - geo.MARKERS['muzzle'][2]) < 2e-4
    dropped = {i for i, ob in enumerate(opaque) if any(tag in ob.name for tag in geo.WORLD_DROP)}
    entries = []
    for distant, asset in [(False, 'quarry'), (True, 'quarry-world')]:
        w = make_writer(asset, uris, special)
        for index, part in enumerate(geo.PARTS):
            prims = []
            subset = tri[faceids == index]
            if len(subset):
                arrays = (coords, nrm, uv, subset)
                if distant:
                    arrays = compact(me, index, dropped, 0.38)
                if arrays is not None:
                    prims.append(primitive(w, arrays, w.atlas, part))
            for (p, key), chunks in groups.items():
                if p == part:
                    prims.append(primitive(w, batch(chunks), w.live[key], part))
            if not prims:
                raise RuntimeError(f'Missing rig group {part} on {asset}')
            w.node(part, prims)
        for key, marker in geo.MARKERS.items():
            w.node(
                ('marker-' if key in geo.PARTS else '') + key,
                translation=marker,
                extras={'role': 'gameplay mount marker'},
            )
        size = w.write(directory / f'{asset}.gltf')
        entries.append(
            {
                'asset': asset,
                'draws': w.draws,
                'triangles': w.triangles,
                'geometry_bytes': size,
                'source_parts': len(opaque) + len(live) - (len(dropped) if distant else 0),
            }
        )
    return entries
