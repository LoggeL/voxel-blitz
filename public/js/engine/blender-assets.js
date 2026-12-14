import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { loadRivetDetail } from './rivet-detail.js';
import { loadingScreen } from '../ui/loading-screen.js';
import { assetUrl } from '../boot/asset-url.js';

// Standard match models: operator, hands, grenades, and all non-Titanfall weapons.
export const CORE_ASSET_IDS = Object.freeze([
  'rivet', 'hands', 'grenades',
  'kestrel', 'peregrine', 'bison', 'fang', 'halo', 'hydra', 'ifrit', 'mastiff',
  'pike', 'torch', 'wasp', 'skua', 'doppler', 'doppler-world', 'quarry', 'quarry-world',
]);
// Mode-specific (Titanfall) weapon models: loaded in the secondary background
// task and awaited on demand when entering a Titanfall match or the Armory bench.
export const EXTRA_ASSET_IDS = Object.freeze([
  'thunderbolt', 'kraber', 'kraber-world', 'chargerifle', 'chargerifle-world', 'archer', 'archer-world',
]);
const CORE_STANDALONE_MAPS = Object.freeze([
  { name: 'rivet/silver-lens', flipY: false, ext: 'jpg' },
]);
const EXTRA_STANDALONE_MAPS = Object.freeze([
  { name: 'archer-olive', flipY: true, ext: 'webp' },
  { name: 'archer-tan', flipY: true, ext: 'webp' },
]);

// Geometry and decoded ImageGen maps belong to the page, not to a player or a
// preview. Only materials are cloned, so one skin/fade cannot affect another rig.
const templates = new Map();
const textures = new Map();
const contracts = new Map();
// Every map slot a baked-atlas asset ships besides the base colour.
const DATA_MAPS = Object.freeze(['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']);
let coreLoading;
let extraLoading;
let allLoading;
let activeBatches = 0;
let savedCacheEnabled = false;

export function imagegenMap(name) {
  return textures.get(`textures/${name}.jpg`) || null;
}

/** Authoring contract the exporter wrote into `asset.extras.contract` (markers, travel, paths), or null. */
export function blenderContract(id) {
  return contracts.get(id) || null;
}

function resolveBlenderUrl(rel) {
  const path = `/assets/blender/${rel}`;
  return assetUrl(path);
}

async function loadBatch(assetIds, standaloneMaps, { reportStep = null } = {}) {
  // The weapon set and supporting assets share palette texture files.
  // three.js only reuses a response through its loader cache, so enable it
  // while batches run and release the raw buffers once all batches settle.
  if (activeBatches === 0) {
    savedCacheEnabled = THREE.Cache.enabled;
    THREE.Cache.enabled = true;
  }
  activeBatches++;
  try {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => assetUrl(url));
    if (reportStep) {
      let items = 0;
      manager.onStart = (url, loaded, total) => { items = Math.max(items, total); report(reportStep, loaded, total); };
      manager.onProgress = (url, loaded, total) => { items = Math.max(items, total); report(reportStep, loaded, total); };
      loadingScreen?.step(reportStep, { status: 'active', done: 0, total: 1, detail: 'REQUESTING MODEL LIBRARY' });
    }
    const loader = new GLTFLoader(manager);
    const textureLoader = new THREE.TextureLoader(manager);
    const mapLoads = Promise.allSettled(standaloneMaps.map(async ({ name, flipY, ext }) => {
      const key = `textures/${name}.jpg`;
      if (textures.has(key)) return;
      const map = await textureLoader.loadAsync(resolveBlenderUrl(`textures/${name}.${ext}`));
      map.name = key;
      map.flipY = flipY;
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
      map.userData.pageOwned = true;
      textures.set(key, map);
    }));
    const modelLoads = Promise.allSettled(assetIds.map(async id => {
      if (templates.has(id)) return;
      const gltf = await loader.loadAsync(resolveBlenderUrl(`${id}.gltf`));
      if (id === 'rivet') await loadRivetDetail(gltf);
      const atlasId = id.replace(/-world$/, '');
      gltf.scene.traverse(object => {
        if (object.geometry) object.geometry.userData.pageOwned = true;
        for (const material of [].concat(object.material || [])) {
          if (material.userData.glass) material.depthWrite = false;
          for (const slot of DATA_MAPS) {
            const data = material[slot];
            if (!data) continue;
            data.userData.pageOwned = true;
            data.anisotropy = 4;
            if (material.userData.bakedAtlas && data.name) {
              const key = `atlas:${atlasId}:${data.name}:${data.channel}:${data.colorSpace}`;
              if (textures.has(key)) material[slot] = textures.get(key);
              else textures.set(key, data);
            }
          }
          const map = material.map;
          if (!map) continue;
          const key = map.name;
          if (textures.has(key)) material.map = textures.get(key);
          else {
            map.userData.pageOwned = true;
            map.anisotropy = 4;
            textures.set(key, map);
          }
          const bumpScale = material.userData.textureBumpScale;
          if (Number.isFinite(bumpScale) && bumpScale > 0) {
            material.bumpMap = material.map;
            material.bumpScale = bumpScale;
          }
        }
      });
      templates.set(id, gltf.scene);
      if (gltf.asset?.extras?.contract) contracts.set(id, gltf.asset.extras.contract);
    }));
    const [results, mapResults] = await Promise.all([modelLoads, mapLoads]);
    let missing = 0;
    for (const result of results) {
      if (result.status === 'rejected') { missing++; console.warn('[vb] Blender asset unavailable; using procedural model', result.reason); }
    }
    for (const result of mapResults) {
      if (result.status === 'rejected') console.warn('[vb] ImageGen texture unavailable; using solid material', result.reason);
    }
    if (reportStep) {
      loadingScreen?.step(reportStep, { status: missing === results.length ? 'failed' : 'done',
        detail: `${results.length - missing} / ${results.length} MODELS` });
    }
  } finally {
    activeBatches--;
    if (activeBatches === 0) {
      THREE.Cache.clear();
      THREE.Cache.enabled = savedCacheEnabled;
    }
  }
}

/** Load standard arena/weapon/operator Blender models. */
export function loadCoreBlenderAssets() {
  return coreLoading ??= loadBatch(CORE_ASSET_IDS, CORE_STANDALONE_MAPS, { reportStep: 'models' });
}

/** Load secondary Titanfall weapon Blender models on demand or in background. */
export function loadExtraBlenderAssets() {
  return extraLoading ??= loadBatch(EXTRA_ASSET_IDS, EXTRA_STANDALONE_MAPS);
}

/** Load the full Blender model library (core + extra). */
export function loadBlenderAssets() {
  return allLoading ??= Promise.all([loadCoreBlenderAssets(), loadExtraBlenderAssets()]).then(() => {});
}

function report(step, loaded, total) {
  if (!Number.isFinite(total) || total <= 0) return;
  loadingScreen?.step(step, { done: loaded, total, detail: `${loaded} / ${total} FILES` });
}

/** True once the template of `id` is loaded (a world-model variant may be missing while its full model is not). */
export function hasBlenderAsset(id) {
  return templates.has(id);
}

/** Select rigid parts in gameplay joint coordinates; every returned material has one owner. */
export function createBlenderParts(id, { names, materialFor } = {}) {
  const template = templates.get(id);
  if (!template) return null;
  const materials = new Map();
  const parts = {};
  for (const source of template.children) {
    if (names && !names.includes(source.name)) continue;
    const part = new THREE.Group();
    part.name = source.name;
    part.userData.blenderAsset = id;
    if (source.userData.skeleton) part.userData.skeleton = source.userData.skeleton;
    const zero = new THREE.Vector3();
    source.traverse(object => {
      if (!object.isMesh) return;
      const mesh = object.clone(false);
      const offset = zero.clone();
      for (let node = object.parent; node; node = node.parent) {
        if (node.position) offset.add(node.position);
        if (node === source) break;
      }
      mesh.position.add(offset);
      const clone = original => {
        if (!materials.has(original)) materials.set(original, materialFor?.(original) || original.clone());
        return materials.get(original);
      };
      mesh.material = Array.isArray(object.material) ? object.material.map(clone) : clone(object.material);
      part.add(mesh);
    });
    parts[source.name] = part;
  }
  return parts;
}

// Standalone capture/preview pages expect every template present upon import.
// The main game page (window.__vbBoot) loads core models first and schedules
// Titanfall-only models in a secondary background task (`models-extra`).
if (typeof window !== 'undefined' && /^https?:$/.test(globalThis.location?.protocol)) {
  if (globalThis.__vbBoot) await loadCoreBlenderAssets();
  else await loadBlenderAssets();
}
