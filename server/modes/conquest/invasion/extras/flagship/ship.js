// The REQUIEM over the field: its course, its guns, its eye, its flak and its fall.
import { FLAGSHIP, PARTS, PHASE } from '../../../../../../shared/invasion/extras/flagship.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { exposed } from '../../strayfire.js';
import { airborne, warn } from '../../units/behaviors/_antiair.js';

const F = FLAGSHIP, C = F.course, G = F.gun, E = F.eye, A = F.flak, P = F.pods, X = F.crash, KEY = 'choir_flagship', LINE = 'flagship:eye';
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = k => { const t = clamp(k, 0, 1); return t * t * (3 - 2 * t); };
export const round2 = n => Math.round(n * 100) / 100;
const yaw256 = yaw => Math.round(yaw / (Math.PI * 2) * 256) & 255;

export function createShip(policy, { rand }) {
  const { units, engine } = policy, api = units.api, size = engine.dimensions ?? engine.world.dimensions;
  const post = () => policy.lines.objective(), k = () => policy.difficultyRules.damage, humans = () => Math.max(1, policy.humanCount?.() ?? 1);
  const at0 = post(), broadside = rand() < 0.5 ? 0 : Math.PI;
  const start = { x: Math.min(at0.x + C.from.ahead, size.sx - 14), y: at0.y + C.height + C.from.up, z: at0.z };

  const u = units.spawn(F.unit, start.x, start.y, start.z, { force: true, elite: false, yaw: Math.PI / 2 });
  if (!u) return null;
  const team = 1 + F.hpPerHuman * (humans() - 1);
  u.hpScale *= team;
  u.maxHp = u.hp = Math.round(u.maxHp * team);
  for (const zone of u.hpZones) u.partHp[zone.id] = zone.hp * u.hpScale;

  const bornAt = engine.now;
  let phase = PHASE.COME, fightAt = bornAt + C.arriveS * 1000, near = 0, swing = rand() * Math.PI * 2, x = start.x, y = start.y;
  let blindUntil = 0, salvoAt = fightAt + G.firstMs, eyeAt = fightAt + E.firstMs, podAt = fightAt + P.firstMs, nearAt = fightAt + C.nearS * 1000;
  /** Shots of the salvo that is on its way: { at, gun, point, n }. */
  let shots = [];
  /** The open eye: { from, to, y, openAt, burnAt, endAt, bursts, hurt }. */
  let eye = null, sink = null, credit = null;
  const mounts = PARTS.flaks.map((part, i) => ({ part, v: null, scanAt: i * 200, restUntil: 0, burst: null }));

  const now = () => engine.now;
  const flying = () => u.alive && phase !== PHASE.SINK;
  const blind = () => now() < blindUntil;
  const lost = id => api.partLost(u, id);
  const fx = (kind, ...args) => policy.fx.push([`x_flagship_${kind}`, ...args.map(v => (typeof v === 'number' ? round2(v) : v))]);
  const show = state => { if (u.state !== state) api.setState(u, state); };

  // --- the course ---------------------------------------------------------------------------------------

  function fly(dt) {
    const p = post(), age = (now() - bornAt) / 1000, wantX = Math.min(p.x + C.ahead - near * C.near, size.sx - 24), wantY = p.y + C.height - near * C.lower;
    let z = u.z;
    if (phase === PHASE.COME) {
      const t = smooth(age / C.arriveS);
      x = start.x + (wantX - start.x) * t;
      y = start.y + (wantY - start.y) * t;
      // It comes bow on and lays itself across the field at the end.
      u.yaw = wrap(Math.PI / 2 + wrap(broadside - Math.PI / 2) * smooth((age / C.arriveS - 0.45) / 0.55));
      if (age >= C.arriveS) { phase = PHASE.FIGHT; show(UNIT_STATE.IDLE); }
    } else {
      // Without its engines answering it only drifts.
      if (!blind()) swing += dt * Math.PI * 2 / C.swayS;
      const step = C.speed * dt;
      x += clamp(wantX - x, -step, step);
      y += clamp(wantY - y, -step * 0.4, step * 0.4);
      const wantZ = clamp(p.z + Math.sin(swing) * C.sway, 56, size.sz - 56);
      z += clamp(wantZ - z, -step, step);
    }
    const high = y + Math.sin(age * 0.45) * 0.6;
    u.vx = (x - u.x) / dt; u.vy = (high - u.y) / dt; u.vz = (z - u.z) / dt;
    u.x = x; u.y = high; u.z = z;
  }

  const motion = { kind: 'flagship', invulnerable: false, step(unit, dt) { if (phase === PHASE.SINK) fall(dt); else fly(dt); return false; } };
  u.motion = motion;
  api.setState(u, UNIT_STATE.MOVE);

  // --- the main guns ------------------------------------------------------------------------------------

  /** Something built, by what it is worth; mortar pits far behind the post are no safer than the wall. */
  function building() {
    const p = post(), list = policy.structures.list().filter(s => !s.building && s.def.block !== null && s.x > p.x - G.rear && s.x < p.x + 70);
    let pick = rand() * list.reduce((n, s) => n + (G.worth[s.kind] ?? G.worth.other), 0);
    for (const s of list) if ((pick -= G.worth[s.kind] ?? G.worth.other) <= 0) return { x: s.x + 0.5, z: s.z + 0.5 };
    return null;
  }

  function soldier() {
    const p = post(), list = exposed(policy, now()).filter(e => e.x > p.x - G.rear);
    const e = list[Math.floor(rand() * list.length)];
    // The shell is long on its way: it is laid at where he is going.
    return e ? { x: e.x + (e.vx || 0) * 1.1, z: e.z + (e.vz || 0) * 1.1 } : null;
  }

  function salvo() {
    const alive = PARTS.guns.map((_, i) => i).filter(i => !lost(PARTS.guns[i].id));
    alive.forEach((gun, turn) => {
      const aim = rand() < G.built ? building() ?? soldier() : soldier() ?? building();
      const p = aim ?? { x: post().x + (rand() - 0.3) * 40, z: post().z + (rand() - 0.5) * 70 };
      for (let n = 0; n < G.shells; n++) {
        const a = rand() * Math.PI * 2, r = n ? G.spread * (0.6 + 0.4 * rand()) : 0;
        shots.push({ at: now() + turn * G.staggerMs + n * G.gapMs, gun, x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, n });
      }
    });
  }

  function shoot({ gun, x: tx, z: tz, n }) {
    const part = PARTS.guns[gun];
    if (lost(part.id) || tx < 2 || tz < 2 || tx > size.sx - 2 || tz > size.sz - 2) return;
    if ((policy.lines.frontLine()?.def.deploy ?? []).some(d => Math.hypot(d.x - tx, d.z - tz) < G.deployClear)) return;
    const [px, py, pz] = api.localToWorld(u, [part.x, part.y, part.z]), d = Math.hypot(tx - px, tz - pz) || 1, ex = (tx - px) / d, ez = (tz - pz) / d, m = PARTS.muzzle, s = n % 2 ? m.side : -m.side;
    const to = [tx, api.topY(tx, tz), tz];
    fx('gun', gun, ...to, G.flightMs);
    api.lob(u, { from: [px + ex * m.ahead - ez * s, py - 0.6, pz + ez * m.ahead + ex * s], to, flightMs: G.flightMs,
      damage: G.damage * k(), radius: G.radius, structureDamage: G.structureDamage * k(), terrain: G.terrain, style: 'requiem' });
  }

  // --- the eye --------------------------------------------------------------------------------------------

  function openEye() {
    if (eye || blind() || phase !== PHASE.FIGHT) return false;
    const p = post(), crowd = exposed(policy, now()).filter(e => Math.abs(e.x - p.x) < 45);
    // Across the trench, where most of them are, from one end to the other.
    const mid = crowd.length ? crowd.reduce((n, e) => n + e.z, 0) / crowd.length : p.z, cx = crowd.length ? crowd.reduce((n, e) => n + e.x, 0) / crowd.length : p.x + 8;
    const x0 = clamp(cx, p.x - 6, p.x + 24) + E.ahead[0] + rand() * 4, x1 = x0 - E.ahead[1] * (rand() - 0.3), dir = rand() < 0.5 ? 1 : -1;
    const z0 = clamp(mid - dir * E.half, 8, size.sz - 8), z1 = clamp(mid + dir * E.half, 8, size.sz - 8);
    const length = Math.hypot(x1 - x0, z1 - z0), count = Math.max(2, Math.round(length / E.step)), burnAt = now() + E.chargeMs, bursts = [];
    for (let i = 0; i <= count; i++) {
      const bx = x0 + (x1 - x0) * i / count, bz = z0 + (z1 - z0) * i / count, at = burnAt + E.sweepMs * i / count;
      if ((policy.lines.frontLine()?.def.deploy ?? []).some(d => Math.hypot(d.x - bx, d.z - bz) < G.deployClear)) continue;
      const b = { x: bx, y: api.topY(bx, bz), z: bz, at };
      bursts.push(b);
      api.fx('telegraph', round2(b.x), round2(b.y), round2(b.z), E.radius, Math.round(at - now()), 'requiem_eye', LINE);
    }
    eye = { burnAt, endAt: burnAt + E.sweepMs, bursts, hurt: 0 };
    fx('eye', x0, z0, x1, z1, E.chargeMs, E.sweepMs);
    show(UNIT_STATE.SPECIAL);
    return true;
  }

  function shutEye() {
    if (!eye) return;
    if (eye.bursts.length) api.fx('tend', LINE);
    eye = null;
    eyeAt = now() + E.everyMs;
    if (flying()) show(blind() ? UNIT_STATE.STAGGER : UNIT_STATE.IDLE);
  }

  /** Hit hard into the open eye, or by an EMP: for a while nothing on it fires. */
  function strikeBlind(ms) {
    if (!flying()) return;
    blindUntil = Math.max(blindUntil, now() + ms);
    shots = [];
    for (const m of mounts) { m.v = null; m.burst = null; }
    shutEye();
    show(UNIT_STATE.STAGGER);
    salvoAt = Math.max(salvoAt, blindUntil + 1500);
    fx('blind', ms);
  }

  function burn() {
    const t = now();
    while (eye?.bursts.length && t >= eye.bursts[0].at) {
      const b = eye.bursts.shift();
      api.explode(b.x, b.y, b.z, { radius: E.radius, damage: E.damage * k(), structureDamage: E.structureDamage * k(), terrain: E.terrain, style: 'requiem_eye', weapon: KEY, owner: u });
    }
    if (eye && t >= eye.endAt) { shutEye(); fx('shut'); }
  }

  // --- flak ----------------------------------------------------------------------------------------------

  function flak(m, dt) {
    const t = now();
    if (lost(m.part.id) || t < m.restUntil) return;
    if (m.v && (!(m.v.hp > 0) || !airborne(m.v) || m.v.flaresUntil > t || Math.hypot(m.v.x - u.x, m.v.z - u.z) > A.range + 15)) { m.v = null; m.burst = null; m.restUntil = t + 900; return; }
    if (!m.v) {
      if (t < m.scanAt) return;
      m.scanAt = t + A.scanMs;
      let best = A.range;
      for (const e of api.vehiclesNear(u.x, u.z, A.range)) {
        const d = Math.hypot(e.x - u.x, e.z - u.z);
        if (airborne(e) && !(e.ref.flaresUntil > t) && d < best) { best = d; m.v = e.ref; }
      }
      if (m.v) m.burst = { from: t + A.lockMs, until: t + A.lockMs + A.burstMs, shotAt: t + A.lockMs, shots: 0, off: A.wide, turn: rand() * 6, v: null };
      return;
    }
    const v = m.v, b = m.burst;
    warn(v, t < b.from ? 1 : 2);
    const vx = v.vx || 0, vy = v.vy || 0, vz = v.vz || 0;
    if (b.v) b.off = Math.min(A.wide, b.off + Math.hypot(vx - b.v[0], vy - b.v[1], vz - b.v[2]) / A.jink * A.wide);
    b.v = [vx, vy, vz];
    if (t < b.from) return;
    b.off = Math.max(A.tight, b.off - (A.wide - A.tight) / A.settleS * dt);
    b.turn += dt * 5;
    const from = api.localToWorld(u, [m.part.x + Math.sign(m.part.x) * 1.4, m.part.y + 1, m.part.z]), lead = Math.hypot(v.x - from[0], v.y - from[1], v.z - from[2]) / A.velocity;
    const to = [v.x + vx * lead + Math.cos(b.turn) * b.off, v.y + 1.2 + vy * lead + Math.sin(b.turn) * b.off * 0.7, v.z + vz * lead + Math.sin(b.turn * 0.7) * b.off];
    while (t >= b.shotAt && t < b.until) {
      b.shotAt += A.gapMs;
      api.hitscan(u, { from, to, damage: A.damage, spread: A.spread, style: 'flak', range: A.range + 50, suppress: false });
      if (++b.shots % A.fuse.every) continue;
      const jitter = () => (rand() * 2 - 1) * A.fuse.scatter;
      api.explode(to[0] + jitter(), to[1] + jitter() * 0.6, to[2] + jitter(), { radius: A.fuse.radius, damage: A.fuse.damage, style: 'flak', owner: u });
    }
    if (t >= b.until) { m.v = null; m.burst = null; m.restUntil = t + A.restMs; }
  }

  // --- infantry ------------------------------------------------------------------------------------------

  function pods() {
    const p = post(), n = Math.min(P.max, P.base + P.perHuman * humans());
    return policy.droppods.call({ x: p.x + P.ahead[0] + rand() * (P.ahead[1] - P.ahead[0]), z: clamp(p.z + (rand() * 2 - 1) * P.across, 20, size.sz - 20),
      units: Array.from({ length: n }, (_, i) => P.load[i % P.load.length]) });
  }

  // --- hits ----------------------------------------------------------------------------------------------

  function drain(share) {
    u.hp -= share * u.maxHp;
    if (u.hp < 1) { u.hp = 1; bringDown(); }
  }

  function onDamage(info) {
    if (!flying()) return 0;
    if (info.attacker && !info.attacker.unitBody) credit = { attacker: info.attacker, weapon: info.weapon };
    if (info.zone === PARTS.eye.id && eye) {
      eye.hurt += info.amount;
      if (eye.hurt >= E.break * u.hpScale) { strikeBlind(E.blindMs); drain(E.share); return flying() ? info.amount : 0; }
    }
    // What a gun house cannot take does not go on into the hull.
    return info.zone in u.partHp && u.partHp[info.zone] > 0 ? Math.min(info.amount, u.partHp[info.zone]) : info.amount;
  }

  function onPartDestroyed(id) {
    if (!flying()) return;
    const gun = PARTS.guns.findIndex(g => g.id === id), part = gun >= 0 ? PARTS.guns[gun] : PARTS.flaks.find(f => f.id === id);
    if (!part) return;
    api.fx('boom', ...api.localToWorld(u, [part.x, part.y, part.z]).map(round2), gun >= 0 ? 7 : 4, 'requiem');
    if (gun < 0) return;
    const left = PARTS.guns.filter(g => !lost(g.id)).length;
    drain(G.share);
    if (!flying()) return;
    if (left) fx('lost', gun, left); else bringDown();
  }

  // --- the end ------------------------------------------------------------------------------------------

  /** True: the ship stages its own end. */
  function bringDown() {
    if (!flying()) return true;
    shots = [];
    shutEye();
    const area = policy.mapMeta?.conquest?.combatArea ?? { minX: 0, maxX: size.sx, minZ: 0, maxZ: size.sz };
    const to = { x: clamp(u.x + X.drift, area.minX + 20, Math.max(area.maxX, u.x) - 14), z: clamp(u.z, area.minZ + 50, area.maxZ - 50) };
    phase = PHASE.SINK;
    motion.invulnerable = true;
    u.hp = Math.max(1, u.hp);
    sink = { t: 0, from: { x: u.x, y: u.y, z: u.z }, to, ground: Math.min(...[-24, 0, 24].map(d => api.groundY(to.x, clamp(to.z + d, 2, size.sz - 2)))) };
    api.setState(u, UNIT_STATE.SPECIAL2);
    fx('down', to.x, to.z, X.ms, credit?.attacker ? String(credit.attacker.id) : '');
    return true;
  }

  function fall(dt) {
    sink.t += dt * 1000;
    const t = Math.min(1, sink.t / X.ms), nx = sink.from.x + (sink.to.x - sink.from.x) * smooth(t), nz = sink.from.z + (sink.to.z - sink.from.z) * smooth(t);
    const ny = sink.from.y + (sink.ground - X.sunk - sink.from.y) * (0.2 * t * t + 0.8 * t ** 3);
    u.vx = (nx - u.x) / dt; u.vy = (ny - u.y) / dt; u.vz = (nz - u.z) / dt;
    u.x = nx; u.y = ny; u.z = nz;
    u.aimPitch = -0.2 * smooth(t / 0.6) * (1 - smooth((t - 0.86) / 0.14));
    if (t >= 1) crash();
  }

  function crash() {
    const s = Math.sin(u.yaw), c = Math.cos(u.yaw), by = credit?.attacker ?? null;
    fx('crash', u.x, sink.ground, u.z, yaw256(u.yaw));
    for (let i = 0; i < X.blasts; i++) {
      const d = (i / (X.blasts - 1) - 0.5) * 2 * X.half, bx = u.x + s * d, bz = clamp(u.z + c * d, 2, size.sz - 2);
      api.explode(bx, api.groundY(bx, bz) + 1.2, bz, { radius: X.radius, damage: X.damage, structureDamage: X.structureDamage, units: X.units, terrain: 2.4,
        style: 'requiem', weapon: KEY, owner: u, credit: by, delayMs: 1 + i * X.spanMs / (X.blasts - 1) });
    }
    if (by) engine.killPlayer(u.body, by, credit.weapon, false);
    if (u.alive) units.kill(u);
  }

  const ship = {
    u,
    get phase() { return phase; },
    get flying() { return flying(); },
    get eye() { return eye; },
    get blind() { return blind(); },
    get step() { return near; },
    onDamage, onPartDestroyed, bringDown, openEye, salvo, pods,
    closer() { if (near < C.steps) fx('near', ++near); },
    onEmp() { strikeBlind(F.emp.ms); return true; },
    /** Straight to its place over the field (debug). */
    skip() { if (phase !== PHASE.COME) return; const gone = now() - bornAt, all = C.arriveS * 1000; if (gone < all) { start.x = x = post().x + C.ahead; start.y = y = post().y + C.height; phase = PHASE.FIGHT; u.yaw = broadside; show(UNIT_STATE.IDLE);
      const early = all - gone; salvoAt -= early; eyeAt -= early; podAt -= early; nearAt -= early; } },
    over(bx, bz, margin = 0) {
      if (!flying()) return false;
      const dx = bx - u.x, dz = bz - u.z, c = Math.cos(u.yaw), s = Math.sin(u.yaw);
      return Math.abs(dx * c - dz * s) < 9 + margin && Math.abs(dx * s + dz * c) < 46 + margin;
    },
    /** What the boss bar says it is doing. */
    barPhase() {
      const t = now();
      if (phase === PHASE.SINK) return { id: 'falling', ms: Math.max(0, X.ms - sink.t), of: X.ms };
      if (blind()) return { id: 'blind', ms: blindUntil - t, of: Math.max(E.blindMs, blindUntil - t) };
      if (eye) return t < eye.burnAt ? { id: 'eye', ms: eye.burnAt - t, of: E.chargeMs } : { id: 'burn', ms: Math.max(0, eye.endAt - t), of: E.sweepMs };
      return null;
    },
    /** After the units have moved. */
    tick(seconds) {
      if (!u.alive || phase === PHASE.SINK) return;
      if (u.motion !== motion) u.motion = motion;
      const t = now();
      if (phase !== PHASE.FIGHT) return;
      if (blind()) { eyeAt = Math.max(eyeAt, blindUntil + 6000); return; }
      if (u.state === UNIT_STATE.STAGGER) show(UNIT_STATE.IDLE);
      if (t >= salvoAt) { salvo(); salvoAt = t + G.everyMs; }
      if (shots.length) { const ready = shots.filter(s => t >= s.at); if (ready.length) { shots = shots.filter(s => t < s.at); ready.forEach(shoot); } }
      if (!eye && t >= eyeAt) openEye();
      burn();
      for (const m of mounts) flak(m, seconds);
      if (t >= podAt) {
        podAt = t + (units.mobileCount + (policy.droppods.pending ?? 0) < P.below + P.belowPerHuman * humans() && pods() ? P.everyMs : 4000);
      }
      if (t >= nearAt) { nearAt = t + C.nearS * 1000; ship.closer(); }
    },
  };
  u.data.ship = ship;
  fx('come');
  return ship;
}
