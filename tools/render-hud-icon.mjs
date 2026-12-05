// Render the HUD item icons (weapon slots, throwables, gadgets and the Conquest
// deployables) from the live game models in one icon studio, so all item art shares one style and shows the
// object the player actually gets. The studio lights each model with a warm key, a cool
// rim and a softbox environment (for the metals), then adds a light edge along the
// silhouette so dark guns stay readable on the dark ammo panel and kill feed.
//
//   node tools/render-hud-icon.mjs --weapon rocket        (any weapon, throwable or deployable id)
//   node tools/render-hud-icon.mjs --all [--out-dir DIR]
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { CRATE_TYPE_IDS, DEPLOYABLE_TYPE_IDS } from '../shared/conquest-contract.js';
import { startServer, stopServer } from './lib/server-process.mjs';
import { launchCdpSession } from './lib/cdp-session.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// SKIPJACK is named for its left-flank cassette; show that side (mirrored, muzzle right).
// The bubble gun's eyes and star sticker are on that flank too.
const HUD_SIDE = Object.freeze({ mgl: 'left', stinger: 'left', thunderbolt: 'left', selvedge: 'left', bubble: 'left' });
/** Slots supplied by a Blender asset: a missing asset must fail the render, not fall back. */
const BLENDER_HUD_ASSETS = Object.freeze({
  rifle: 'kestrel', smg: 'wasp', shotgun: 'mastiff', sniper: 'peregrine',
  lmg: 'bison', revolver: 'fang', rocket: 'torch', longarc: 'halo',
  lance: 'pike', flamethrower: 'ifrit', minigun: 'hydra', glaive: 'skua',
  mgl: 'skipjack', thunderbolt: 'thunderbolt', doppler: 'doppler', selvedge: 'selvedge',
  kraber: 'kraber', chargerifle: 'chargerifle', archer: 'archer',
});
/** Square three-quarter art, `[azimuth, elevation]` in radians from the model's +z face. */
const THROWABLE_VIEWS = Object.freeze({
  frag: [0.6, 0.28], pulse: [0.6, 0.28], smoke: [0.6, 0.28], molotov: [0.35, 0.16],
  limpet: [0.55, 0.36], atmine: [0.5, 0.66], beacon: [0.6, 0.36], sensor: [0.5, 0.56],
});

/** Throwables whose in-world body is Blender-authored (public/assets/blender/grenades.gltf). */
const AUTHORED_THROWABLES = Object.freeze(['frag', 'limpet', 'pulse', 'molotov', 'smoke']);

/**
 * Conquest deployables, drawn in the weapon slot box (same files the wheel, deploy
 * screen, touch button and kill feed load): three-quarter views, front to the right.
 */
const DEPLOYABLE_VIEWS = Object.freeze({
  mortar: [1.78, 0.24], fpv: [2.2, 0.38], ammocrate: [0.5, 0.5], medcrate: [0.5, 0.5],
});
/** Every id this studio renders. */
export const HUD_ICON_IDS = Object.freeze([...WEAPON_IDS, ...Object.keys(THROWABLE_VIEWS),
  ...DEPLOYABLE_TYPE_IDS, ...CRATE_TYPE_IDS]);

export function iconSpec(id) {
  if (WEAPON_IDS.includes(id)) {
    return { id, kind: 'weapon', width: 480, height: 240, asset: BLENDER_HUD_ASSETS[id] ?? null,
      left: HUD_SIDE[id] === 'left', file: `weapons/hud/${id}.png` };
  }
  if (DEPLOYABLE_VIEWS[id]) {
    return { id, kind: 'deployable', width: 480, height: 240, view: DEPLOYABLE_VIEWS[id],
      file: `weapons/hud/${id}.png` };
  }
  if (THROWABLE_VIEWS[id]) {
    return { id, kind: 'throwable', width: 256, height: 256, view: THROWABLE_VIEWS[id],
      authored: AUTHORED_THROWABLES.includes(id), file: `grenades/hud/${id}.png` };
  }
  throw new Error(`unknown icon id: ${id}`);
}

/** Runs inside weapon-capture.html (all authored assets loaded); returns a PNG as base64. */
async function studio(spec) {
  const T = await import('/js/vendor/three.module.js');
  const { buildGun, disposeGunModels } = await import('/js/guns/assemble.js');
  const { MaterialCache } = await import('/js/guns/kit.js');
  const SS = 3, width = spec.width * SS, height = spec.height * SS;
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 1.12;

  // Softbox room: without something to reflect, the metal parts render black.
  const room = new T.Scene();
  room.add(new T.Mesh(new T.BoxGeometry(10, 10, 10),
    new T.MeshBasicMaterial({ color: new T.Color(0.2, 0.22, 0.25), side: T.BackSide })));
  for (const [x, y, z, w, h, power] of [[0, 4.8, 0, 7, 7, 3.2], [4.8, 1, -1, 5, 2, 2.2], [-4.8, 1, 1, 5, 2, 1.4], [0, 0.5, 4.8, 3, 5, 1.2]]) {
    const panel = new T.Mesh(new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(power, power, power * 1.04), side: T.DoubleSide }));
    panel.position.set(x, y, z);
    panel.lookAt(0, 0, 0);
    room.add(panel);
  }
  const pmrem = new T.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, 0.04);

  const scene = new T.Scene();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.9;

  let root, release = () => {}, flameAnchor = null, flat = false;
  const cache = new MaterialCache();
  if (spec.kind === 'weapon') {
    const gun = buildGun(spec.id, cache);
    root = gun.root;
    if (spec.asset && gun.body.userData.blenderAsset !== spec.asset) throw new Error(`${spec.asset} runtime asset not loaded`);
    if (spec.id === 'stinger') {
      const maps = new Set();
      root.traverse(part => { if (part.material?.map?.name?.startsWith('stinger/')) maps.add(part.material.map.name); });
      if (maps.size !== 3) throw new Error('Stinger ImageGen textures not loaded');
    }
    gun.flash.grp.visible = false;
    // The game's rest pose: covers and gates stay present; loose reload rounds stay hidden.
    for (const name of ['hand_l', 'hand_r']) { const hand = root.getObjectByName(name); if (hand) hand.visible = false; }
    // The pick is carried tilted; its icon shows the classic 45-degree inventory item.
    if (gun.body.userData.pickaxe) {
      root.rotation.x = -(await import('/js/guns/models/iron-pickaxe.js')).PICKAXE_TILT;
      // Pixel art: show the authored colours with hard pixel edges, no studio light.
      flat = true;
      root.traverse(part => { if (part.isMesh) part.material = new T.MeshBasicMaterial({ color: part.material.color, toneMapped: false }); });
    }
    release = () => disposeGunModels([gun], cache);
  } else if (spec.kind === 'deployable') {
    // The models the world draws, in the WEST (olive) scheme.
    if (spec.id === 'mortar') {
      const model = (await import('/js/vehicles/models/mortar.js')).makeMortarModel({ team: 'alpha' });
      model.gun.rotation.x = 0.85; // a 49 degree lay: the wider silhouette reads in small slots
      model.animate(0); // sets the elevating screw to it
      root = model.group;
    } else if (spec.id === 'fpv') {
      const model = (await import('/js/vehicles/models/fpv.js')).makeFpvModel({ team: 'alpha' });
      model.animate(0); // shows the prop blur discs, as in flight
      root = model.group;
    } else {
      root = (await import('/js/engine/supply-crate-view.js')).buildSupplyCrateModel(spec.id);
    }
  } else {
    const { ProjectileFX } = await import('/js/weapons/projectiles.js');
    const fx = new ProjectileFX(new T.Scene());
    root = fx._buildVisual(spec.id).group;
    // The throwables with a Blender body must not silently fall back to their stand-ins.
    if (spec.authored && !root.userData.authoredMaterials) throw new Error(`${spec.id}: authored grenade model not loaded`);
    // The prop's flame is a plain cone; the icon paints a flame on the same wick instead.
    const flame = root.userData.flame;
    if (flame) {
      flame.visible = false;
      root.rotation.z = -0.42;
      root.updateMatrixWorld(true);
      flameAnchor = root.localToWorld(flame.position.clone());
    }
    // In-world glow shells and HDR cores (tuned for bloom) flatten a still image.
    root.traverse(part => {
      if (!part.isMesh) return;
      for (const material of [].concat(part.material)) {
        // The pulse's shock shell only; the Molotov's glass is transparent too and stays.
        if (material.transparent && spec.id === 'pulse') part.visible = false;
        else if (material.emissiveIntensity > 0.8) material.emissiveIntensity = 0.55;
      }
    });
    release = () => fx.dispose();
  }
  scene.add(root);
  root.updateMatrixWorld(true);

  // Camera basis: weapons are strict side profiles, items are three-quarter views.
  const toCamera = spec.kind === 'weapon' ? new T.Vector3(spec.left ? -1 : 1, 0, 0)
    : new T.Vector3(Math.sin(spec.view[0]) * Math.cos(spec.view[1]), Math.sin(spec.view[1]),
      Math.cos(spec.view[0]) * Math.cos(spec.view[1]));
  const right = new T.Vector3(0, 1, 0).cross(toCamera).normalize();
  const up = toCamera.clone().cross(right).normalize();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const point = new T.Vector3();
  const include = (world) => {
    [right, up, toCamera].forEach((axis, i) => {
      const value = world.dot(axis);
      min[i] = Math.min(min[i], value);
      max[i] = Math.max(max[i], value);
    });
  };
  root.traverseVisible(object => {
    // Glow shells do not count for the framing; a deployable's prop discs do.
    if (!object.isMesh || (spec.kind !== 'deployable'
      && [].concat(object.material).every(m => m.transparent || m.isShaderMaterial))) return;
    const position = object.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) include(point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld));
  });
  if (flameAnchor) include(flameAnchor.clone().add(new T.Vector3(0, 0.15, 0)));
  const mid = [0, 1, 2].map(i => (min[i] + max[i]) / 2);
  const center = new T.Vector3().addScaledVector(right, mid[0]).addScaledVector(up, mid[1]).addScaledVector(toCamera, mid[2]);
  const spanX = max[0] - min[0], spanY = max[1] - min[1], aspect = spec.width / spec.height;
  // Weapons keep the framing the per-weapon CSS optical scales were tuned for;
  // deployables share it, as they sit in the same slots.
  const half = spec.kind === 'throwable' ? Math.max(spanY, spanX) * 0.535 : Math.max(spanY, spanX / aspect) * 0.54;
  const camera = new T.OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.01, 40);
  camera.up.copy(up);
  camera.position.copy(center).addScaledVector(toCamera, 12);
  camera.lookAt(center);

  const light = (color, intensity, x, y, z) => {
    const lamp = new T.DirectionalLight(color, intensity);
    // Offsets in camera space, so every view is lit from the same screen directions.
    lamp.position.copy(center).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(toCamera, z);
    lamp.target.position.copy(center);
    scene.add(lamp, lamp.target);
  };
  scene.add(new T.HemisphereLight(0xe8f1ff, 0x6b5440, 1.5));
  light(0xffe8c8, 3.4, -2, 4, 3);       // warm key, upper left
  light(0xa9d2ff, 4.5, 2, 3, -2.5);     // cool rim from behind
  light(0xfff4e4, 0.8, 3, -1.5, 2);     // low fill
  renderer.render(scene, camera);

  const big = document.createElement('canvas');
  big.width = width; big.height = height;
  const context = big.getContext('2d', { willReadFrequently: true });
  if (spec.kind === 'weapon' && spec.left) { context.translate(width, 0); context.scale(-1, 1); }
  context.drawImage(renderer.domElement, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);

  // Grade: lift the shadows, then light the silhouette edge (strongest along the top).
  const image = context.getImageData(0, 0, width, height), data = image.data;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const open = (x, y) => x < 0 || y < 0 || x >= width || y >= height || alpha[y * width + x] < 96;
  const reach = Math.round(spec.width / 100) * SS;
  const lift = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lift[v] = 255 * (v / 255) ** 0.84;
  for (let y = 0; y < height && !flat; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!alpha[i]) continue;
    let top = 0, around = 0;
    for (let d = 1; d <= reach; d++) {
      const weight = 1 - (d - 1) / reach;
      if (!top && (open(x, y - d) || open(x - d, y - d))) top = weight;
      if (!around && (open(x - d, y) || open(x + d, y) || open(x, y + d))) around = weight;
      if (top && around) break;
    }
    const edge = Math.min(0.72, top * 0.72 + around * 0.34);
    [214, 230, 246].forEach((tone, c) => {
      const lit = lift[data[i * 4 + c]];
      data[i * 4 + c] = lit + (Math.max(lit, tone) - lit) * edge;
    });
  }
  context.putImageData(image, 0, 0);

  if (flameAnchor) {
    const at = flameAnchor.clone().add(new T.Vector3(0, -0.04, 0)).project(camera);
    const x = (at.x + 1) / 2 * width, y = (1 - at.y) / 2 * height;
    const size = 0.19 / (half * 2) * height;
    // Layered teardrops, deep orange outside to white-hot at the wick.
    const tongue = (scale, lean, from, to) => {
      const h = size * scale, w = h * 0.34;
      const paint = context.createLinearGradient(x, y, x + lean * h, y - h);
      paint.addColorStop(0, from); paint.addColorStop(1, to);
      context.fillStyle = paint;
      context.beginPath();
      context.moveTo(x + lean * h, y - h);
      context.bezierCurveTo(x + w * 0.25, y - h * 0.6, x + w * 1.25, y - h * 0.34, x + w * 0.6, y - h * 0.04);
      context.quadraticCurveTo(x, y + h * 0.12, x - w * 0.6, y - h * 0.04);
      context.bezierCurveTo(x - w * 1.2, y - h * 0.36, x - w * 0.1, y - h * 0.52, x + lean * h, y - h);
      context.fill();
    };
    context.shadowColor = 'rgba(255,130,20,0.85)';
    context.shadowBlur = size * 0.2;
    tongue(1, 0.16, 'rgba(255,122,18,0.98)', 'rgba(214,44,8,0.15)');
    context.shadowBlur = 0;
    tongue(0.68, 0.08, 'rgba(255,196,52,1)', 'rgba(255,128,20,0.55)');
    tongue(0.38, 0.02, 'rgba(255,250,222,1)', 'rgba(255,214,90,0.8)');
  }

  const output = document.createElement('canvas');
  output.width = spec.width; output.height = spec.height;
  const target = output.getContext('2d');
  target.imageSmoothingQuality = 'high';
  target.drawImage(big, 0, 0, spec.width, spec.height);
  const png = output.toDataURL('image/png').split(',')[1];
  const triangles = renderer.info.render.triangles;
  environment.dispose(); pmrem.dispose(); release(); renderer.dispose(); renderer.forceContextLoss();
  return { png, triangles };
}

/** Render `ids` in one browser session; `write(spec, png, triangles)` receives each icon. */
export async function renderHudIcons(ids, write) {
  const specs = ids.map(iconSpec);
  const server = startServer({ entry: 'tools/capture-server.mjs' });
  let browser;
  try {
    browser = await launchCdpSession(`http://127.0.0.1:${await server.port}/weapon-capture.html?weapon=rifle&state=held`);
    await browser.page.waitFor(`document.documentElement.dataset.captureReady === 'true'`, { timeoutMs: 20000 });
    for (const spec of specs) {
      const data = await browser.page.evaluate(`(${studio.toString()})(${JSON.stringify(spec)})`);
      if (browser.page.errors.length) throw new Error(`${spec.id}: ${browser.page.errors.join('\n')}`);
      await write(spec, Buffer.from(data.png, 'base64'), data.triangles);
    }
  } finally { await browser?.close(); await stopServer(server); }
}

async function main() {
  const argv = process.argv.slice(2);
  const options = { ids: [], outDir: null };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--all') options.ids.push(...HUD_ICON_IDS);
    else if (arg === '--weapon' && argv[index + 1]) options.ids.push(argv[++index]);
    else if (arg === '--out-dir' && argv[index + 1]) options.outDir = path.resolve(argv[++index]);
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!options.ids.length) throw new Error('pass --weapon <id> or --all');
  await renderHudIcons(options.ids, async (spec, png, triangles) => {
    const output = options.outDir ? path.join(options.outDir, path.basename(spec.file))
      : path.join(PROJECT_ROOT, 'public', 'assets', spec.file);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, png);
    console.log(`hud icon: ${spec.id} -> ${path.relative(PROJECT_ROOT, output)} (${triangles} triangles, ${png.length} bytes)`);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`hud icon render failed: ${error.message}`);
    process.exit(1);
  });
}
