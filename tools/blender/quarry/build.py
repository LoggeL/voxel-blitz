"""Generate the editable QV-6 study, the full and reduced glTFs and the PBR atlas."""

import json
import subprocess
import sys
import time
from pathlib import Path

import bpy

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path[:0] = [str(HERE), str(HERE.parent / 'lib'), str(HERE.parent / 'titan-weapons')]
import hardsurface as hs  # noqa: E402
import pbr_bake as pb  # noqa: E402
import kit  # noqa: E402
import geometry as geo  # noqa: E402
from export import export_lods  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
BUILD = ROOT / '.artifacts/quarry'
DOC = ROOT / 'docs/design/blender/quarry'
ASSETS = ROOT / 'public/assets/blender'
STAGE = BUILD / 'delivery'
BUILD.mkdir(parents=True, exist_ok=True)
started = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
st = hs.Study('QUARRY')
geo.build(st)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
print(f'[quarry] {len(st.objects)} parts, {st.triangles()} triangles', flush=True)
if '--stats' in ARGS:
    for k in geo.PARTS:
        count = sum(len(ob.data.polygons) for ob in st.parts[k])
        print(k, len(st.parts[k]), count)
    sys.exit(0)

SPECS = kit.surfaces()
SPECS.update(
    {
        'orange': dict(
            base=kit.srgb(253, 102, 25),
            metal=0.08,
            rough=0.41,
            detail='speckle',
            grime=0.69,
            bump=1.4,
            mottle=0.10,
            wear=dict(color=kit.srgb(63, 56, 50), metal=0.55, rough=0.4, edge=1, scratch=0.32, radius=0.0018),
        ),
        'bone': dict(
            base=kit.srgb(235, 224, 202),
            metal=0.045,
            rough=0.432,
            detail='grain',
            grime=0.63,
            bump=1.55,
            mottle=0.07,
            wear=dict(color=kit.srgb(59, 51, 48), metal=0.31, rough=0.52, edge=1, scratch=0.23, radius=0.00175),
        ),
        'polished-copper': dict(
            base=kit.srgb(238, 127, 65), metal=0.69, rough=0.3, detail='brushed', grime=0.58, mottle=0.04
        ),
    }
)
SPECIAL = {
    'glass': dict(color=(0.26, 0.55, 0.72), rough=0.13, alpha=0.125),
    'cell': dict(color=(0.08, 0.76, 0.98), rough=0.21, emissive=(0.09, 0.84, 1.0), strength=1.15),
    'needle': dict(color=(1.0, 0.16, 0.012), rough=0.32, emissive=(1, 0.126, 0.008), strength=0.90),
    'field': dict(color=(0.028, 0.77, 0.94), rough=0.24, emissive=(0.04, 0.90, 1.0), strength=1.0),
}


def preview_material(key):
    spec = SPECIAL.get(key) or SPECS[key]
    mat = bpy.data.materials.new('QUARRY | ' + key)
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*(spec['color'] if key in SPECIAL else spec['base']), 1)
    shader.inputs['Roughness'].default_value = spec['rough']
    shader.inputs['Metallic'].default_value = spec.get('metal', 0)
    shader.inputs['Alpha'].default_value = spec.get('alpha', 1)
    if 'emissive' in spec:
        shader.inputs['Emission Color'].default_value = (*spec['emissive'], 1)
        shader.inputs['Emission Strength'].default_value = spec['strength'] * 2.7
    return mat


def coating(base, undercoat, masks):
    """Add mineral dust and isolated scuffs at a scale the atlas can resolve."""

    def tint(g):
        dust = g.remap(g.image(masks['smudge'], 0.087), 0.425, 0.545, 0.18, 0)
        powder = g.mix(dust, base, kit.srgb(93, 79, 65))
        scratch = g.remap(g.image(masks['scratches'], 0.262), 0.058, 0.52, 0, 0.87)
        speck = g.remap(g.noise(225, 3.5, 0.61), 0.636, 0.712, 0, 0.69)
        scuffs = g.math('MAXIMUM', scratch, speck)
        return g.mix(scuffs, powder, undercoat)

    return tint


def markings():
    out = []
    dark = kit.srgb(36, 37, 39)
    rust = kit.srgb(231, 83, 18)
    pale = kit.srgb(234, 221, 195)

    def sign(name, x, us, vs, paint, metal='bone'):
        image = pb.load_mask(BUILD / f'ink/{name}.png')
        # Side profiles read left to right on both the operator and off side.
        for s in (-1, 1):
            u0, u1 = us if s > 0 else us[::-1]
            out.append(
                dict(
                    image=image,
                    side=s,
                    x=s * x,
                    u0=u0,
                    u1=u1,
                    v0=vs[0],
                    v1=vs[1],
                    paint=paint,
                    on=[metal],
                    opacity=0.98,
                    depth=0.10,
                    reach=0.001,
                )
            )

    sign('mark', 0.0545, (0.318, 0.383), (0.072, 0.095), dark)
    sign('name', 0.0545, (0.320, 0.381), (0.057, 0.0665), dark)
    sign('bars', 0.0545, (0.330, 0.372), (0.034, 0.044), rust)
    sign('serial', 0.0465, (-0.006, 0.046), (0.076, 0.082), dark)
    sign('bars', 0.1455, (0.595, 0.625), (0.142, 0.149), dark)
    sign('coupler', 0.0445, (0.200, 0.258), (-0.095, -0.087), pale, 'graphite')
    return out


# Original materials stay separately editable in the Blender study. The
# browser receives only the three baked maps and lights or glass.
keys = sorted({ob['mat'] for ob in st.objects})
if '--clay' in ARGS:
    import studio

    materials = {key: preview_material(key) for key in keys}
    for ob in st.objects:
        ob.data.materials.append(materials[ob['mat']])
    studio.render(ARGS[ARGS.index('--clay') + 1 :] or ['profile', 'rear', 'hero', 'fp'], BUILD)
    sys.exit(0)

masks_path = ROOT / 'docs/design/doppler/textures'
masks = {
    k: pb.load_mask(masks_path / f'{src}.png')
    for k, src in [('scratches', 'wear-scratches'), ('smudge', 'smudge-grunge'), ('stipple', 'stipple-height')]
}
for key in ('bone', 'orange', 'nitride', 'graphite'):
    spec = SPECS[key]
    exposed = spec['wear']['color'] if key in ('bone', 'orange') else kit.srgb(152, 144, 129)
    spec['tint'] = coating(spec['base'], exposed, masks)
stencils = markings()
materials = {
    key: preview_material(key) if key in SPECIAL else pb.surface('QUARRY | ' + key, SPECS[key], masks, stencils)
    for key in keys
}
for ob in st.objects:
    ob.data.materials.append(materials[ob['mat']])
if '--source' in ARGS:
    import studio

    markers = bpy.data.collections.new('Rig markers')
    scene.collection.children.link(markers)
    for marker, position in geo.MARKERS.items():
        anchor = bpy.data.objects.new('QUARRY | ' + marker, None)
        anchor.location = hs.blender(position)
        anchor.empty_display_size = 0.009
        markers.objects.link(anchor)
    for key, mat in materials.items():
        mat.diffuse_color = (*(SPECIAL[key]['color'] if key in SPECIAL else SPECS[key]['base']), 1)
    studio.workshop(st, markers, materials)
    # Pack the small lettering masks. Shared scratch textures remain relative
    # to the editable source, as in the other studies.
    for sign in stencils:
        if not sign['image'].packed_file:
            sign['image'].pack()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(DOC / 'quarry.blend'), compress=True, copy=True, relative_remap=True)
if '--studio' in ARGS:
    import studio

    studio.render(ARGS[ARGS.index('--studio') + 1 :] or ['hero', 'rear', 'profile'], BUILD, 'studio')
    sys.exit(0)

opaque = [ob for ob in st.objects if ob['mat'] not in SPECIAL]
live = [ob for ob in st.objects if ob['mat'] in SPECIAL]
mesh = pb.join_for_atlas(opaque, 'QUARRY', geo.PARTS)
for ob in st.objects:
    ob.hide_render = True
st.collection.hide_render = True
print('[quarry] packing UVs', flush=True)
pb.unwrap(mesh, margin=0.0014, shape='CONCAVE')
coverage, u0, u1 = pb.uv_coverage(mesh)
print(f'[quarry] coverage {coverage:.3f}, bounds {u0:.4f} to {u1:.4f}, {time.time() - started:.1f}s', flush=True)
size = 2048
maps = pb.bake(mesh, size, BUILD / 'maps', 'quarry', samples=32, ao_samples=80)
# Keep the previous models usable in a running local game until both new
# geometry buffers and all three WebP streams have finished writing.
STAGE.mkdir(exist_ok=True)
uris = []
for kind, q in (('albedo', 89), ('normal', 88), ('orm', 83)):
    dst = STAGE / f'quarry-{kind}.webp'
    subprocess.run(
        ['cwebp', '-quiet', '-q', str(q), '-m', '6', '-sharp_yuv', str(maps[kind]), '-o', str(dst)], check=True
    )
    uris.append('textures/quarry/' + dst.name)

entries = export_lods(STAGE, mesh, opaque, live, uris, SPECIAL)
manifest_path = ASSETS / 'manifest.json'
manifest = json.loads(manifest_path.read_text())
manifest['assets'] = sorted(
    [a for a in manifest['assets'] if a['asset'] not in ('quarry', 'quarry-world')] + entries,
    key=lambda a: a['asset'],
)
(STAGE / manifest_path.name).write_text(json.dumps(manifest, indent=2) + '\n')
(ASSETS / 'textures/quarry').mkdir(parents=True, exist_ok=True)
files = [entry['asset'] + ext for entry in entries for ext in ('.bin', '.gltf')]
for relative in [*uris, *files, manifest_path.name]:
    (STAGE / Path(relative).name).replace(ASSETS / relative)
report = {
    'atlas': size,
    'coverage': round(coverage, 4),
    'meshes': entries,
    'textures': {Path(u).name: (ASSETS / u).stat().st_size for u in uris},
}
(DOC / 'export-report.json').write_text(json.dumps(report, indent=2) + '\n')
print(f'[quarry] {time.time() - started:.1f}s', json.dumps(report))
