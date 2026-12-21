// Drop pods of the Iron Choir. The director names a spot and a load; the pod falls there with a ring on the
// ground as its warning, digs a small crater that hurts whoever stands in it, opens, and the load steps out.
// Until its doors are open the pod is a unit (`pod`, units/behaviors/pod.js): it flies, so AA, STINGERs and
// rifles take it, and every share of its health it loses is a share of the load dead. The empty shell stays as
// cover (voxels inside the drawn hull) until it is shot to pieces or `RULES.shells` newer ones lie around.
//
//   call({ x, z, units, delayMs })  -> false when there is no room for a pod or no place to land within `shift` m.
//                                      units: type ids, or { type, elite } to send one in ascended
//   pending                         units inside pods: called, falling, or waiting for room outside
//   tick(dt), reset()               InvasionPolicy
//
// fx: telegraph (style 'pod', key `pod:<serial>`) from the start of the fall, boom (style 'pod') on impact,
//     ['pod_shell', id, x, y, z, yaw256]   when it is empty and every `resendMs`
//     ['pod_gone', id]                      the shell is destroyed (or makes room for newer ones)
import { AIR, CORRUGATED_STEEL, FLUID_BLOCKS, STRUCTURE_GROUND, isSolidBlock } from '../../../../shared/world/blocks.js';
import { DOME } from '../../../../shared/invasion/fabricator.js';
import { unitDef } from '../../../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';

export const POD_RULES = Object.freeze({
  /** Pods called, falling or open at once, units in one, empty shells lying around. */
  cap: 6, load: 12, shells: 12,
  fallMs: 3200, height: 150,
  /** Metres east of the spot it comes in from, so it crosses the sky toward the line. */
  slant: 34,
  /** The ring, and what the impact does inside it. `crush` is for whoever stands right under it. */
  ring: 4.5, damage: 75, crater: 2.2, crushRadius: 1.9, crush: 260,
  /** Doors: this long after the impact; then one unit every `stepMs`. */
  openMs: 1000, stepMs: 240, retryMs: 400,
  /** The caller's spot may be moved this far to find ground. */
  shift: 12,
  clear: Object.freeze({ post: 16, deploy: 14, pad: 9, structure: 4, pod: 6, soldier: 0 }),
  /** Below this share of its voxels a shell falls apart. */
  shellShare: 0.45, shellCheckMs: 400, resendMs: 5000,
});
const R = POD_RULES;
/** The voxels of a shell [dx, dz, from, to]: a plus of columns inside the drawn rack, on the narrow engine block. */
const SHELL = [[0, 0, 0, 4], [1, 0, 1, 4], [-1, 0, 1, 4], [0, 1, 1, 4], [0, -1, 1, 4]];
const round2 = n => Math.round(n * 100) / 100;
const yaw256 = yaw => Math.round((((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 256) & 255;

export function createDropPods(policy) {
  const engine = policy.engine;
  /** Pods with a load: { id, x, y, z, load: [{ type, elite }], size, at, phase, u, lostAs, ... }. */
  let pods = [];
  /** Empty shells: { id, x, y, z, yaw, cells: [[x, y, z]], checkAt }. */
  let shells = [];
  let serial = 0, resendAt = 0;

  const units = () => policy.units;
  const api = () => policy.units.api;
  const block = (x, y, z) => engine.world.getBlock(x, y, z);

  // --- where ----------------------------------------------------------------------

  /** Feet level of open, fairly level ground at (x, z), or null. */
  function groundAt(x, z) {
    const cx = Math.floor(x), cz = Math.floor(z), tops = [];
    let soil = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const y = api().topY(cx + dx + 0.5, cz + dz + 0.5), id = block(cx + dx, y - 1, cz + dz);
      if (!(y > 1) || FLUID_BLOCKS.has(id) || FLUID_BLOCKS.has(block(cx + dx, y, cz + dz))) return null;
      if (STRUCTURE_GROUND.has(id)) soil++;
      tops.push(y);
    }
    // A roof, a tree or a wall is no ground: most of it has to be soil.
    if (soil < 6) return null;
    const mid = tops[4];
    return tops.every(y => Math.abs(y - mid) <= 2) ? mid : null;
  }

  function allowed(x, z) {
    const area = policy.mapMeta?.conquest?.combatArea, C = R.clear;
    if (area && (x < area.minX + 4 || x > area.maxX - 4 || z < area.minZ + 4 || z > area.maxZ - 4)) return false;
    const near = (p, r) => (p.x - x) ** 2 + (p.z - z) ** 2 < r * r;
    for (const line of policy.lines.lines) {
      if (line.state === 'lost') continue;
      if (near(line.def.post, C.post) || (line.def.deploy ?? []).some(p => near(p, C.deploy))
        || (line.def.vehiclePads ?? []).some(p => near(p, C.pad))) return false;
    }
    if (policy.structures.near(x, z, C.structure).length || policy.structures.blockingAt(x, z)) return false;
    if (pods.some(p => near(p, C.pod)) || shells.some(p => near(p, C.pod))) return false;
    // Through its own dome is no way in either.
    if (policy.outposts.list().some(o => near(o, o.alive ? DOME.radius + 3 : 8))) return false;
    const field = units().nav.field('infantry'), i = field ? field.index(x, z) : -1;
    return !field || (i >= 0 && Number.isFinite(field.cost[i]));
  }

  /** The landing spot nearest to (x, z), at most `shift` m away, or null. */
  function spot(x, z) {
    for (let r = 0; r <= R.shift; r += 3) {
      const n = r ? Math.max(6, Math.round(r * 1.4)) : 1;
      for (let k = 0; k < n; k++) {
        const a = k / n * Math.PI * 2 + r, px = Math.floor(x + Math.cos(a) * r) + 0.5, pz = Math.floor(z + Math.sin(a) * r) + 0.5;
        if (!allowed(px, pz)) continue;
        const y = groundAt(px, pz);
        if (y !== null) return { x: px, y, z: pz };
      }
    }
    return null;
  }

  // --- the fall ---------------------------------------------------------------------

  function launch(pod, now) {
    const post = policy.lines.objective(), yaw = Math.round(Math.atan2(pod.x - post.x, pod.z - post.z) / (Math.PI / 2)) * Math.PI / 2;
    const x0 = pod.x + R.slant, y0 = pod.y + R.height, dur = R.fallMs / 1000;
    const u = units().spawn('pod', x0, y0, pod.z, { yaw, elite: false, force: true, data: { pod: pod.id } });
    if (!u) return false;
    pod.u = u;
    pod.phase = 'fall';
    pod.landBy = now + R.fallMs;
    api().fx('telegraph', pod.x, pod.y, pod.z, R.ring, R.fallMs, 'pod', `pod:${pod.id}`);
    api().setState(u, UNIT_STATE.JUMP, R.fallMs);
    u.motion = { kind: 'pod', t: 0, step(unit, dt) {
      this.t = Math.min(1, this.t + dt / dur);
      // Fast, then the braking engine fires.
      const k = this.t * (1 + 0.45 * (1 - this.t));
      const nx = x0 + (pod.x - x0) * k, ny = y0 + (pod.y - y0) * k;
      unit.vx = (nx - unit.x) / dt; unit.vy = (ny - unit.y) / dt; unit.vz = 0;
      unit.x = nx; unit.y = ny;
      return this.t >= 1;
    } };
    return true;
  }

  function land(pod, now) {
    const u = pod.u;
    pod.phase = 'landed';
    pod.openAt = now + R.openMs;
    u.motion = null;
    u.x = pod.x; u.z = pod.z;
    // Whoever is right under it, before the crater moves anything.
    for (const p of [...engine.entities.values()]) {
      if (p.state !== 'alive' || p.vehicleId || Math.hypot(p.x - pod.x, p.z - pod.z) > R.crushRadius || Math.abs(p.y - pod.y) > 3) continue;
      if (p.takeDamage?.(R.crush, false, u.body, 'choir_shell')) engine.killPlayer(p, u.body, 'choir_shell', false);
    }
    api().explode(pod.x, pod.y + 0.6, pod.z, { radius: R.ring, damage: R.damage, structureDamage: 260, terrain: R.crater, style: 'pod', owner: u, weapon: 'choir_shell' });
    pod.y = u.y = Math.max(2, Math.min(pod.y, api().topY(pod.x, pod.z)));
    api().setState(u, UNIT_STATE.SPECIAL, R.openMs);
    pod.cells = [];
    const cx = Math.floor(pod.x), cz = Math.floor(pod.z);
    for (const [dx, dz, from, to] of SHELL) for (let dy = from; dy < to; dy++) {
      const x = cx + dx, y = pod.y + dy, z = cz + dz;
      if (block(x, y, z) !== AIR || policy.structures.atCell(x, y, z)) continue;
      if ([...engine.entities.values()].some(p => p.state === 'alive' && Math.abs(p.x - x - 0.5) < 0.9 && Math.abs(p.z - z - 0.5) < 0.9 && Math.abs(p.y - y) < 2)) continue;
      if (engine.world.setBlock(x, y, z, CORRUGATED_STEEL) === false) continue;
      engine.pushBlockDelta(x, y, z, CORRUGATED_STEEL);
      pod.cells.push([x, y, z]);
    }
  }

  // --- the load -----------------------------------------------------------------------

  /** One unit of the load is dead: killed by whoever hit the pod last, or by nobody. */
  function lose(pod, at) {
    const { type } = pod.load.pop(), credit = pod.u?.data._credit;
    const u = units().spawn(type, at.x + (units().rand() - 0.5) * 2.4, at.y + 1, at.z + (units().rand() - 0.5) * 2.4, { force: true, elite: false });
    if (!u) return;
    u.lastHit = pod.u?.lastHit ?? null;
    if (credit?.attacker) policy.onUnitKilled(u.body, credit.attacker, credit.weapon);
    else units().kill(u);
  }

  /** Damage kills the load share by share; the pod itself going down takes the rest. */
  function reap(pod) {
    const u = pod.u;
    if (!u) return;
    const standing = u.alive ? Math.ceil(pod.size * u.hp / u.maxHp) : 0;
    while (pod.load.length && pod.dead < pod.size - standing) { pod.dead++; lose(pod, u); }
    if (!u.alive) while (pod.load.length) lose(pod, u);
  }

  /** Down the ramp, from (x0, y0, z0) in the door to (x1, y1, z1) in front of it. */
  function stride(u, x0, y0, z0, x1, y1, z1) {
    u.x = x0; u.y = y0; u.z = z0;
    u.motion = { kind: 'ramp', t: 0, step(unit, dt) {
      this.t = Math.min(1, this.t + dt / 0.45);
      const k = this.t, nx = x0 + (x1 - x0) * k, ny = y0 + (y1 - y0) * k * k, nz = z0 + (z1 - z0) * k;
      unit.vx = (nx - unit.x) / dt; unit.vy = 0; unit.vz = (nz - unit.z) / dt;
      unit.x = nx; unit.y = ny; unit.z = nz;
      return this.t >= 1;
    } };
  }

  /** One unit steps out beside the pod, or false when there is no room or the match's caps are reached. */
  function stepOut(pod) {
    const next = pod.load[pod.load.length - 1], def = unitDef(next.type), post = policy.lines.objective();
    if (!def) { pod.load.pop(); return true; }
    const front = Math.atan2(post.z - pod.z, post.x - pod.x);
    for (let k = 0; k < 8; k++) {
      // The doors open all round; the one toward the post first.
      const turn = ((pod.turn + k) % 8), a = front + (turn & 1 ? -1 : 1) * Math.ceil(turn / 2) * Math.PI / 4;
      const r = 2.7 + def.radius, x = pod.x + Math.cos(a) * r, z = pod.z + Math.sin(a) * r;
      const y = policy.emplacements.floorAt(x, z, pod.y, 3, 3);
      if (y === null || policy.structures.blockingAt(x, z) || units().grid.query(x, z, def.radius * 0.8, []).some(u => u !== pod.u)) continue;
      const u = units().spawn(next.type, x, y, z, { yaw: Math.atan2(-(x - pod.x), -(z - pod.z)), elite: next.elite });
      if (!u) return false;
      stride(u, pod.x + Math.cos(a) * 1.7, pod.y + 1.1, pod.z + Math.sin(a) * 1.7, x, y, z);
      pod.turn += k + 1;
      pod.load.pop();
      return true;
    }
    return false;
  }

  // --- shells --------------------------------------------------------------------------

  function dropShell(shell, { burst = false } = {}) {
    shells = shells.filter(s => s !== shell);
    for (const [x, y, z] of shell.cells) {
      if (block(x, y, z) !== CORRUGATED_STEEL) continue;
      engine.world.setBlock(x, y, z, AIR);
      engine.pushBlockDelta(x, y, z, AIR);
    }
    policy.fx.push(['pod_gone', shell.id]);
    if (burst) api().fx('boom', round2(shell.x), round2(shell.y + 1.5), round2(shell.z), 2.4, 'core');
  }

  const row = s => ['pod_shell', s.id, round2(s.x), round2(s.y), round2(s.z), yaw256(s.yaw)];

  function becomeShell(pod, now) {
    const shell = { id: pod.id, x: pod.x, y: pod.y, z: pod.z, yaw: pod.u.yaw, cells: pod.cells, checkAt: now + R.shellCheckMs };
    pods = pods.filter(p => p !== pod);
    units().kill(pod.u, { silent: true });
    while (shells.length >= R.shells) dropShell(shells[0]);
    shells.push(shell);
    policy.fx.push(row(shell));
  }

  // --- the tick --------------------------------------------------------------------------

  function stepPod(pod, now) {
    if (pod.phase === 'called') {
      if (now >= pod.at && !launch(pod, now)) pod.at = now + R.retryMs;
      return;
    }
    const u = pod.u;
    reap(pod);
    if (!u.alive) {
      pods = pods.filter(p => p !== pod);
      // Shot down on the ground: what stood inside the hull goes with it.
      if (pod.cells) dropShell({ id: pod.id, ...pod });
      return;
    }
    if (pod.phase === 'fall') {
      // An EMP STRIKE cuts the engine: the pod drops like a stone and is on the ground when that says so.
      if (!u.motion && !u.data._emp) land(pod, now);
      else if (u.data._emp && u.y <= pod.y + 0.3) land(pod, now);
      return;
    }
    if (u.data._emp || now < pod.openAt) return;
    if (u.state !== UNIT_STATE.ATTACK) api().setState(u, UNIT_STATE.ATTACK);
    if (now < pod.nextAt) return;
    if (!pod.load.length) { if (now >= pod.openAt + 900) becomeShell(pod, now); return; }
    pod.nextAt = now + (stepOut(pod) ? R.stepMs : R.retryMs);
  }

  return {
    /** Units still inside pods, called or landed: hostiles that are on their way. */
    get pending() {
      let n = 0;
      for (const pod of pods) n += pod.load.length;
      return n;
    },
    /** Tests and tools. */
    get pods() { return pods; },
    get shells() { return shells; },
    spot,
    call({ x, z, units: list, delayMs = 0 } = {}) {
      const load = (Array.isArray(list) ? list : []).map(e => (typeof e === 'string' ? { type: e, elite: false } : { type: e?.type, elite: e?.elite }))
        .filter(e => { const def = unitDef(e.type); return def && !def.boss && !def.static && def.nav !== 'air'; });
      if (!load.length || load.length !== list.length || load.length > R.load || pods.length >= R.cap) return false;
      if (!Number.isFinite(x) || !Number.isFinite(z) || !policy.lines.frontLine()) return false;
      const at = spot(x, z);
      if (!at) return false;
      pods.push({ id: ++serial, ...at, load: load.reverse(), size: load.length, dead: 0, at: engine.now + Math.max(0, delayMs), phase: 'called',
        u: null, cells: null, turn: 0, openAt: 0, nextAt: 0 });
      return true;
    },
    tick() {
      const now = engine.now;
      for (const pod of [...pods]) stepPod(pod, now);
      for (const shell of [...shells]) {
        if (now < shell.checkAt) continue;
        shell.checkAt = now + R.shellCheckMs;
        const left = shell.cells.reduce((n, [x, y, z]) => n + (isSolidBlock(block(x, y, z)) ? 1 : 0), 0);
        if (left < Math.max(1, shell.cells.length * R.shellShare)) dropShell(shell, { burst: true });
      }
      if (shells.length && now >= resendAt) {
        resendAt = now + R.resendMs;
        for (const shell of shells) policy.fx.push(row(shell));
      }
    },
    /** The world restore takes the voxels, the unit system the pods. */
    reset() { pods = []; shells = []; resendAt = 0; },
  };
}
