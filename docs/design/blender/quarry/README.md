# QV-6 QUARRY

![The QUARRY study in Blender, seen from the front left](hero.webp)

The [top concept](concepts/variants.png) pairs a bone ceramic shell with an
orange frame and exposed copper windings. In the working model both forks
rise above the frame and open sideways. This keeps the gap visible over the
rotor, even with the support hand in place. The gap stays empty until the
player captures a voxel. The game places the captured material at the
`core` marker.

The [operator study](concepts/perspective.png) informed the tilted dial,
braided return leads and guard around the rotor. The dial has a separate
pointer under a transparent lens. The removable pack owns the six lit
inserts, so spent cells stay dark as the pack comes out of its socket.

![The dial, field indicators and replaceable pack seen from behind](rear.webp)

## Source and runtime

The two images above are Cycles renders of the [editable study](quarry.blend).
Press F12 to render the front view with its six studio lights. The outliner
groups the parts by joint. Enable the `Rig markers` collection to inspect
their pivots. The file embeds the lettering masks and references the shared
[wear and rubber masks](../../doppler/textures/) by relative path.

The full and world exports use the same markers, rigid joint names and 2048 px
atlas. The world mesh drops small fasteners and wire surfaces before
simplification. Each model gets its own emissive materials. Both reuse the
page's base colour, tangent normal and packed occlusion, roughness and
metalness maps. The [export report](export-report.json) lists the triangle
counts, draw calls and file sizes.

The game reads the pivots from `asset.extras.contract`. The
[model builder](../../../../public/js/guns/models/quarry.js) attaches the
meshes to those pivots. A lightweight articulated fallback keeps the same
interface when a model cannot load or when tests run without a browser.

## Rebuild

From the repository root, use Blender 5.2, Python 3 with Pillow, and
`cwebp`. The lettering script uses DIN Alternate Bold on macOS. Set
`QUARRY_FONT` to a local TrueType file to substitute another face. Set
`BLENDER` to the Blender executable if it is outside the shell path.

```sh
tools/blender/quarry/rebuild.sh --source
tools/blender/quarry/rebuild.sh --studio hero rear
node tools/render-gun-views.mjs --weapon quarry --views hip,hero,left,right,rear
node tools/render-gun-views.mjs --weapon quarry --lod world --views hero,rear
node tools/quarry-animation-test.mjs
node tools/blender-assets-browser-test.mjs
```

The first command regenerates the source, both game models, textures,
manifest entries and export report. Use `--clay` for a geometry preview
without baking. Previews and studio renders go under `.artifacts/quarry/`.
The browser inspection commands use the actual game materials and save
their views under `.artifacts/gun-views/quarry/`.
