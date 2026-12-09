// Vehicle geometry stats (less-blocky vehicles, plan section 3 "Measuring"; Node only, no GPU).
// Per Conquest type and team: triangles and draw calls, intact GPU buffer KB, wreck and fragment
// KB, cold build ms (blueprint and geometry caches empty), second-team build ms, destroy ms (wreck
// plus every fragment meshed, the work today's destruction frame pays) and a hash of the intact
// vertex data (`--profile 0` must equal veh-base's hash, type by type).
//
//   node tools/vehicle-geo-stats.mjs [--types jeep,tank] [--profile 0|round|full|low|<json>]
//                                    [--root <checkout>] [--reps 3] [--prewarm] [--json]
//
// --root measures another checkout with this tool (veh-base has no copy of it); a root without
// voxel-model/geometry-profile.js only knows today's geometry and --profile is ignored there.
// --prewarm also runs the idle prebuild (voxel-model/prewarm.js) for the types and both teams.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ALL_TYPES = ['jeep', 'jeep_at', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'boat', 'mortar', 'fpv'];
const TEAMS = ['alpha', 'bravo'];

const args = process.argv.slice(2);
const flag = name => args.includes(`--${name}`);
const option = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] != null && !args[i + 1].startsWith('--')) return args[i + 1];
  const inline = args.find(a => a.startsWith(`--${name}=`));
  return inline ? inline.slice(name.length + 3) : fallback;
};
if (flag('help')) {
  console.log('node tools/vehicle-geo-stats.mjs [--types a,b] [--profile 0|round|full|low|<json>] [--root <dir>] [--reps n] [--prewarm] [--json]');
  process.exit(0);
}
const ROOT = path.resolve(option('root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const types = (option('types') || ALL_TYPES.join(',')).split(',').map(t => t.trim()).filter(Boolean);
const reps = Math.max(1, Number(option('reps', 3)) || 3);
const profileArg = option('profile');
if (profileArg != null && !profileArg.trim().startsWith('{')) process.env.VEHGEO = profileArg;

// Crew avatars draw a name label on a canvas: stub only that (as the model test does).
globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) }) }) };

const rootFile = rel => path.join(ROOT, rel);
const imp = rel => import(pathToFileURL(rootFile(rel)).href);
const optional = async rel => (existsSync(rootFile(rel)) ? imp(rel) : null);

const profileModule = await optional('public/js/vehicles/voxel-model/geometry-profile.js');
if (profileArg != null && profileModule?.setVehicleGeometryOverride) {
  const value = profileArg.trim().startsWith('{') ? JSON.parse(profileArg) : profileArg;
  profileModule.setVehicleGeometryOverride(value);
}
const { VEHICLE_MODEL_FACTORIES } = await imp('public/js/engine/vehicle-view.js');
const assemble = await imp('public/js/vehicles/voxel-model/assemble.js');
const common = await imp('public/js/vehicles/models/common.js');
const skin = await optional('public/js/vehicles/voxel-model/skin.js');
const prewarmModule = flag('prewarm') ? await optional('public/js/vehicles/voxel-model/prewarm.js') : null;

const profileKey = type => profileModule?.vehicleGeometryKey?.(type) ?? 'base';
const unknown = types.filter(type => !VEHICLE_MODEL_FACTORIES[type]);
if (unknown.length) throw new Error(`unknown vehicle types: ${unknown.join(', ')}`);

const bytesOf = geometry => {
  if (!geometry) return 0;
  let bytes = 0;
  for (const attribute of Object.values(geometry.attributes)) bytes += attribute.array.byteLength;
  if (geometry.index) bytes += geometry.index.array.byteLength;
  return bytes;
};
const voxelGeometries = (group, { visibleOnly = false } = {}) => {
  const set = new Set();
  group.traverse(object => {
    if (!object.isMesh || !object.geometry?.userData?.vehicleVoxel) return;
    if (visibleOnly && !isShown(object)) return;
    set.add(object.geometry);
  });
  return set;
};
function isShown(object) {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}
const sumBytes = geometries => { let total = 0; for (const g of geometries) total += bytesOf(g); return total; };
const coldCaches = () => {
  common.forgetBlueprints?.(() => true);
  assemble.clearVehicleGeometryCache();
};
// Hash of the intact vertex data in scene-graph order (attributes sorted by name, index last).
function vertexHash(group) {
  const hash = createHash('sha1');
  const seen = new Set();
  group.traverse(object => {
    const g = object.isMesh ? object.geometry : null;
    if (!g?.userData?.vehicleVoxel || seen.has(g)) return;
    seen.add(g);
    hash.update(object.name || '-');
    for (const name of Object.keys(g.attributes).sort()) {
      const a = g.attributes[name].array;
      hash.update(name);
      hash.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    }
    if (g.index) { const a = g.index.array; hash.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)); }
  });
  return hash.digest('hex').slice(0, 12);
}
const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];

// Warm the JIT on two small builds first, so the first measured type is not paying for it.
for (const type of ['jeep', 'tank']) VEHICLE_MODEL_FACTORIES[type]?.({ team: 'neutral' });

const rows = [];
for (const type of types) {
  const make = VEHICLE_MODEL_FACTORIES[type];
  const samples = { cold: [], second: [], destroy: [] };
  let perTeam = null;
  skin?.resetSkinStats?.();
  for (let rep = 0; rep < reps; rep++) {
    coldCaches();
    const t0 = performance.now();
    const alpha = make({ team: 'alpha' });
    const t1 = performance.now();
    const bravo = make({ team: 'bravo' });
    const t2 = performance.now();
    samples.cold.push(t1 - t0);
    samples.second.push(t2 - t1);
    const built = { alpha, bravo };
    const teamRows = {};
    for (const team of TEAMS) {
      const model = built[team];
      const intact = voxelGeometries(model.group);
      const entry = { tris: model.stats.triangles, draws: model.stats.draws, intactKB: sumBytes(intact) / 1024, hash: vertexHash(model.group) };
      let wreckBytes = 0, fragBytes = 0, fragTris = 0, frags = 0, destroy = 0;
      if (model.setWreck && model.fragmentSources) {
        const td = performance.now();
        model.setWreck(true);
        const sources = model.fragmentSources();
        const fragGeometries = sources.map(source => model.fragmentGeometry(source));
        destroy = performance.now() - td;
        for (const g of voxelGeometries(model.group, { visibleOnly: true })) if (!intact.has(g)) wreckBytes += bytesOf(g);
        for (const g of fragGeometries) {
          fragBytes += bytesOf(g?.opaque) + bytesOf(g?.glass);
          fragTris += (g?.opaque?.userData?.triangles || 0) + (g?.glass?.userData?.triangles || 0);
        }
        frags = sources.length;
        model.setWreck(false);
      }
      if (team === 'alpha') samples.destroy.push(destroy);
      teamRows[team] = { ...entry, wreckKB: wreckBytes / 1024, fragKB: fragBytes / 1024, fragTris, frags };
    }
    perTeam = teamRows;
  }
  const skinCounters = skin?.skinStats?.() ?? null;
  for (const team of TEAMS) {
    const r = perTeam[team];
    rows.push({
      type, team, profile: profileKey(type), tris: r.tris, draws: r.draws,
      intactKB: Math.round(r.intactKB), wreckKB: Math.round(r.wreckKB), fragKB: Math.round(r.fragKB), frags: r.frags, fragTris: r.fragTris,
      coldMs: team === 'alpha' ? +median(samples.cold).toFixed(1) : null,
      secondTeamMs: team === 'bravo' ? +median(samples.second).toFixed(1) : null,
      destroyMs: team === 'alpha' ? +median(samples.destroy).toFixed(1) : null,
      hash: r.hash,
      skinMoved: skinCounters ? Math.round(skinCounters.verticesMoved / reps) : null,
      skinDemoted: skinCounters ? Math.round(skinCounters.demoted / reps) : null,
    });
  }
}

const totals = {};
for (const team of TEAMS) {
  const list = rows.filter(r => r.team === team);
  totals[team] = {
    tris: list.reduce((s, r) => s + r.tris, 0), intactKB: list.reduce((s, r) => s + r.intactKB, 0),
    wreckKB: list.reduce((s, r) => s + r.wreckKB, 0), fragKB: list.reduce((s, r) => s + r.fragKB, 0),
  };
}
totals.coldMs = +rows.reduce((s, r) => s + (r.coldMs || 0) + (r.secondTeamMs || 0), 0).toFixed(1);
totals.destroyMs = +rows.reduce((s, r) => s + (r.destroyMs || 0), 0).toFixed(1);
totals.bothTeamsIntactMB = +((totals.alpha.intactKB + totals.bravo.intactKB) / 1024).toFixed(2);
totals.bothTeamsAllVariantsMB = +((totals.alpha.intactKB + totals.bravo.intactKB + totals.alpha.wreckKB + totals.bravo.wreckKB
  + totals.alpha.fragKB + totals.bravo.fragKB) / 1024).toFixed(2);

let prewarm = null;
if (prewarmModule?.prewarmVehicleGeometry) {
  // From empty caches, as after a map load (the prebuild builds the models it needs itself).
  coldCaches();
  const t0 = performance.now();
  prewarm = await prewarmVehicleGeometryWithTimeout(prewarmModule.prewarmVehicleGeometry, types);
  prewarm = { ...prewarm, wallMs: +(performance.now() - t0).toFixed(1) };
}
async function prewarmVehicleGeometryWithTimeout(fn, list) {
  const run = fn(list, { teams: TEAMS, factories: VEHICLE_MODEL_FACTORIES, yieldControl: () => new Promise(resolve => setTimeout(resolve, 0)), sliceMs: 8 });
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('prewarm did not finish within 60 s')), 60_000).unref());
  return Promise.race([run, timeout]);
}

const meta = { root: ROOT, profile: profileArg ?? 'default', profileModule: !!profileModule, reps };
if (flag('json')) {
  console.log(JSON.stringify({ meta, rows, totals, prewarm }));
} else {
  console.log(`vehicle-geo-stats  root ${ROOT}  profile ${meta.profile}${profileModule ? '' : ' (no geometry profile in this root: today\'s geometry)'}  reps ${reps}`);
  console.table(rows);
  console.log('totals', JSON.stringify(totals));
  if (prewarm) console.log('prewarm', JSON.stringify(prewarm));
  console.log(JSON.stringify({ meta, rows, totals, prewarm }));
}
