"""Write the browser-facing HANDS glTF and geometry buffer from the saved study.

    blender --background --factory-startup docs/design/blender/hands/hands.blend \
        --python-exit-code 1 --python tools/blender/hands/export-game-assets.py

The runtime file is the compact delivery form `public/js/engine/blender-assets.js`
expects: one node per part (pose or arm segment) with identity transform and vertices in
glove- or joint-local space (the authoring frame is the consumed frame), one primitive
per material slot, all sampling the shared baked atlas under `textures/hands/`.
"""
import json
import os
import sys
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools/blender/lib'))
from runtime_gltf import Writer                          # noqa: E402

DOCS = Path(os.environ.get('HANDS_STUDY') or ROOT / 'docs/design/blender/hands').resolve()
OUT = ROOT / 'public/assets/blender'
BLEND = DOCS / 'hands.blend'
if not any(o.get('groups') for o in bpy.data.objects):
    bpy.ops.wm.open_mainfile(filepath=str(BLEND))
joined = next(o for o in bpy.data.objects if o.get('groups'))
groups = json.loads(joined['groups'])
slots = json.loads(joined['slots'])
layout = json.loads(joined['layout'])
skeletons = json.loads(joined['skeletons'])

me = joined.data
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
me.uv_layers['atlas'].data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2).copy()
uv[:, 1] = 1.0 - uv[:, 1]
tri = np.empty(len(me.loop_triangles)*3, np.int32)
me.loop_triangles.foreach_get('loops', tri)
tri = tri.reshape(-1, 3)
poly = np.empty(len(me.loop_triangles), np.int32)
me.loop_triangles.foreach_get('polygon_index', poly)
face_part = np.empty(len(me.polygons), np.int32)
me.attributes['part'].data.foreach_get('value', face_part)
face_slot = np.empty(len(me.polygons), np.int32)
me.polygons.foreach_get('material_index', face_slot)
positions = co[loop_vertex]

writer = Writer('hands', 'Voxel Blitz Blender runtime export')
albedo, normal, orm = writer.textures([f'textures/hands/hands-{kind}.webp' for kind in ('albedo', 'normal', 'orm')])
materials = {}
for index, slot in enumerate(slots):
    material = next(m for m in me.materials if m.get('hands_material') == slot)
    materials[index] = writer.material({
        'name': f'HANDS | {slot}',
        'pbrMetallicRoughness': {
            'baseColorFactor': [round(float(v), 5) for v in material['gltf_tint']] + [1],
            'baseColorTexture': {'index': albedo}, 'metallicRoughnessTexture': {'index': orm},
            'metallicFactor': 0.0, 'roughnessFactor': 1.0},
        'normalTexture': {'index': normal}, 'occlusionTexture': {'index': orm},
        'extras': {'partMaterial': slot}})

for part_index, part in enumerate(groups):
    offset = np.array(layout[part], np.float32)
    primitives = []
    for slot_index, slot in enumerate(slots):
        mask = (face_part[poly] == part_index) & (face_slot[poly] == slot_index)
        if not mask.any():
            continue
        # Weld per primitive so its vertex range stays compact.
        corners = tri[mask].reshape(-1)
        local = np.arange(len(corners)).reshape(-1, 3)
        primitive, _count = writer.primitive(positions[corners] - offset, normals[corners], uv[corners],
                                             local, materials[slot_index])
        primitives.append(primitive)
    if not primitives:
        raise SystemExit(f'part {part} has no geometry')
    writer.node(part, primitives, extras={'skeleton': skeletons[part]} if part in skeletons else None)

size = writer.write(OUT / 'hands.gltf')
(OUT / 'hands.gltf').write_text((OUT / 'hands.gltf').read_text() + '\n')
stats = {'asset': 'hands', 'source_parts': len(groups), 'draws': writer.draws,
         'triangles': writer.triangles, 'geometry_bytes': size}
manifest_path = OUT / 'manifest.json'
library = json.loads(manifest_path.read_text())
for index, item in enumerate(library['assets']):
    if item['asset'] == 'hands':
        library['assets'][index] = stats
        break
else:
    library['assets'].append(stats)
manifest_path.write_text(json.dumps(library, indent=2) + '\n')
print('[export]', json.dumps(stats))
