// ROSARY, a chain of heavy beads that rolls as one. Every bead is a unit of its own; the one in front thinks, the
// others follow the trail it leaves, one cable length apart.
//
//   roll    along the lanes, faster downhill. Who stands in the way is bowled over, light barricades go with him,
//           walls are knocked at bead by bead.
//   strike  a soldier in front of it: it winds up (WINDUP), then runs straight at where he was.
//   coil    a tower: it lays itself around it and squeezes (SPECIAL). The seams of the beads open while it does.
//   loose   a link or a bead is shot out: both halves roll on out of control, into walls, soldiers and their own.
//   dazed   (STAGGER) what is left of a long chain finds its head again; one or two beads go off instead.
//
// A chain is one plain object shared by its beads (`u.data.chain`); extras/bestiary keeps the list for the clients.
import { HEAD, LINK } from '../../../../../../shared/invasion/units/rosary.js';
import { MARK_A, MARK_B, ROSARY_SPACING } from '../../../../../../shared/invasion/extras/bestiary.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { clamp, round2, wrap, yawToward } from '../util.js';

export const ROSARY = Object.freeze({
  /** Beads of a chain for one player, and for each further one. */
  beads: 6, perHuman: 1, most: 9,
  roll: Object.freeze({ speed: 4.4, accel: 2.2, slope: 9, max: 9.5 }),
  /** What the front bead does to a wall it stands at, one knock per bead. */
  ram: Object.freeze({ everyMs: 1500, knockMs: 95, damage: 62, light: 3.2, back: 2.6 }),
  bowl: Object.freeze({ damage: 20, perSpeed: 2.2, knockback: 9, againMs: 1100, reach: 0.55 }),
  strike: Object.freeze({ sight: 19, min: 5, windupMs: 750, speed: 9.5, runMs: 1900, everyMs: 6500 }),
  coil: Object.freeze({ sight: 15, gap: 1.15, speed: 5.2, squeezeSpeed: 1.3, dps: 14, everyMs: 250, mostMs: 14000, againMs: 20000 }),
  loose: Object.freeze({ speed: 8.6, minMs: 3600, spreadMs: 1800, drag: 0.55, units: 170, structure: 230, againMs: 700 }),
  dazed: Object.freeze({ ms: 3000, least: 3 }),
  burst: Object.freeze({ radius: 3.2, damage: 34, units: 130, structureDamage: 160, gapMs: 130 }),
});

const R = ROSARY;
/** Built things that are not worth more than a bump. */
const LIGHT = new Set(['sandbags', 'ammo', 'wire', 'traps']);
const TOWERS = new Set(['mgturret', 'atturret', 'tesla', 'flame', 'mortar', 'railgun']);
const bestiary = api => api.policy.extras?.get('bestiary') ?? null;
const ahead = yaw => [-Math.sin(yaw), -Math.cos(yaw)];

/** Feet level for a bead at (x, z), next to height `y`; `y` itself when there is none near. */
function floorNear(api, x, y, z) {
  const top = Math.floor(y + 3.2);
  for (let by = top; by > y - 6 && by > 0; by--) if (api.solid(x, by - 1, z) && !api.solid(x, by, z)) return by;
  return y;
}

function dress(u, def) {
  if (u.def === def) return;
  u.def = u.body.unitDef = def;
}

/** Make `beads` one chain; the trail runs from its last bead to its first. */
function link(beads, api, more = {}) {
  const trail = beads.map(b => ({ x: b.x, y: b.y, z: b.z })).reverse();
  const chain = { beads, trail, mode: 'roll', v: R.roll.speed, yaw: beads[0].yaw, hits: new Map(), knocks: [], bowled: 0,
    strikeAt: api.now + 2500, coilAt: 0, ramAt: 0, spared: new Map(), credit: null, ...more };
  beads.forEach((b, i) => {
    b.data.chain = chain;
    if (i > 0) dress(b, LINK);
    else if (b.def === LINK) dress(b, HEAD);
  });
  bestiary(api)?.chains.add(chain);
  return chain;
}

function pose(chain, api, state, ms = 0) {
  for (const b of chain.beads) if (b.state !== state || ms) api.setState(b, state, ms);
}

/** Put every bead behind the first on the trail, `ROSARY_SPACING` apart, and forget what lies behind the last. */
function tow(chain, dt) {
  const { beads, trail } = chain, lead = beads[0], last = trail[trail.length - 1];
  if (!last || Math.hypot(lead.x - last.x, lead.z - last.z) > 0.14) trail.push({ x: lead.x, y: lead.y, z: lead.z });
  let i = trail.length - 1, px = lead.x, py = lead.y, pz = lead.z, left = ROSARY_SPACING;
  for (let k = 1; k < beads.length; k++) {
    const b = beads[k];
    for (; i >= 0; i--) {
      const q = trail[i], d = Math.hypot(q.x - px, q.z - pz);
      if (d >= left) {
        const f = left / d;
        px += (q.x - px) * f; py += (q.y - py) * f; pz += (q.z - pz) * f;
        left = ROSARY_SPACING;
        break;
      }
      left -= d;
      px = q.x; py = q.y; pz = q.z;
    }
    const dx = px - b.x, dz = pz - b.z, front = beads[k - 1];
    b.vx = dx / dt; b.vz = dz / dt; b.vy = 0;
    b.x = px; b.z = pz;
    b.y += clamp(py - b.y, -12 * dt, 9 * dt);
    b.yaw = yawToward(front.x - b.x, front.z - b.z);
    b.aimYaw = b.yaw;
  }
  if (i > 40) trail.splice(0, i - 20);
}

/** Downhill it gains speed, uphill it loses some. */
function slope(chain) {
  const { trail, beads } = chain, lead = beads[0];
  let far = 0;
  for (let i = trail.length - 1; i > 0; i--) {
    far = Math.hypot(trail[i].x - lead.x, trail[i].z - lead.z);
    if (far > 2.4) return clamp((trail[i].y - lead.y) / far, -0.8, 0.8);
  }
  return 0;
}

function bowl(chain, api) {
  if (!(chain.v > 1.2)) return;
  const now = api.now, B = R.bowl;
  for (const b of chain.beads) {
    for (const t of api.enemiesNear(b.x, b.y, b.z, b.def.radius + (chain.mode === 'coil' ? 0.4 : 0.9))) {
      if (now < (chain.hits.get(t.id) ?? 0)) continue;
      chain.hits.set(t.id, now + B.againMs);
      if (!api.melee(b, t, { damage: B.damage + chain.v * B.perSpeed, range: B.reach, knockback: B.knockback + chain.v * 0.5 })) continue;
      api.fx('x_bestiary_bowl', round2(b.x), round2(b.y), round2(b.z));
    }
  }
}

/** Each bead knocks once at what the front one stands at. */
function knock(chain, api) {
  const now = api.now;
  while (chain.knocks.length && now >= chain.knocks[0].at) {
    const k = chain.knocks.shift(), s = api.policy.structures.get(k.id), lead = chain.beads[0];
    if (!s || s.stage >= 3) { chain.knocks.length = 0; break; }
    api.damageStructure(s, R.ram.damage * (LIGHT.has(s.kind) ? R.ram.light : 1), lead);
    api.fx('x_bestiary_knock', round2(lead.x), round2(lead.y + 0.7), round2(lead.z));
  }
}

function ram(chain, api, s) {
  const lead = chain.beads[0], now = api.now;
  if (now < chain.ramAt) return;
  chain.ramAt = now + R.ram.everyMs;
  chain.knocks = chain.beads.map((_, i) => ({ id: s.id, at: now + i * R.ram.knockMs }));
  chain.v = 1;
  api.setState(lead, S.ATTACK, chain.beads.length * R.ram.knockMs);
}

function towerNear(chain, api) {
  const lead = chain.beads[0], now = api.now;
  if (now < chain.coilAt || chain.beads.length < 3) return null;
  chain.coilAt = now + 900;
  let best = null, least = R.coil.sight;
  for (const s of api.structuresNear(lead.x, lead.z, R.coil.sight)) {
    if (!TOWERS.has(s.kind) || s.stage >= 3 || Math.abs(s.y - lead.y) > 3 || now < (chain.spared.get(s.id) ?? 0)) continue;
    if ([...bestiary(api)?.chains ?? []].some(c => c !== chain && c.tower?.id === s.id)) continue;
    const b = s.bounds, x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2, d = Math.hypot(x - lead.x, z - lead.z);
    if (d < least) { least = d; best = { id: s.id, x, z, y: s.y, r: Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + R.coil.gap }; }
  }
  return best;
}

function leaveTower(chain, api) {
  chain.spared.set(chain.tower.id, api.now + R.coil.againMs);
  chain.tower = null;
  chain.mode = 'roll';
  chain.v = 2;
  pose(chain, api, S.MOVE);
}

function coil(chain, api, dt) {
  const { beads, tower } = chain, lead = beads[0], s = api.policy.structures.get(tower.id), now = api.now, C = R.coil;
  if (!s || s.stage >= 3 || now > chain.until) { leaveTower(chain, api); return; }
  const far = Math.hypot(lead.x - tower.x, lead.z - tower.z);
  if (!chain.wound && far > tower.r + 0.7) {
    // Up to it. A wall in between is knocked down first.
    chain.v = Math.min(C.speed, chain.v + R.roll.accel * dt);
    const moved = api.moveToward(lead, dt, tower.x, tower.z, { speed: chain.v });
    const wall = api.structureAhead(lead, 0.9);
    if (wall && wall.id !== tower.id) ram(chain, api, wall);
    else if (!moved && now > chain.since + 5000) leaveTower(chain, api);
    return;
  }
  if (!chain.wound) {
    chain.wound = 0.001;
    chain.angle = Math.atan2(lead.z - tower.z, lead.x - tower.x);
    chain.turn = wrap(lead.yaw - yawToward(-Math.sin(chain.angle), Math.cos(chain.angle)));
    chain.turn = Math.abs(chain.turn) < Math.PI / 2 ? 1 : -1;
  }
  const full = Math.min(Math.PI * 2 - ROSARY_SPACING / tower.r, (beads.length - 1) * ROSARY_SPACING / tower.r);
  const tight = chain.wound >= full;
  chain.v = tight ? C.squeezeSpeed : C.speed;
  const step = chain.v / tower.r * dt;
  chain.angle += step * chain.turn;
  chain.wound += step;
  const x = tower.x + Math.cos(chain.angle) * tower.r, z = tower.z + Math.sin(chain.angle) * tower.r;
  lead.vx = (x - lead.x) / dt; lead.vz = (z - lead.z) / dt; lead.vy = 0;
  lead.x = x; lead.z = z;
  lead.y += clamp(floorNear(api, x, tower.y, z) - lead.y, -9 * dt, 7 * dt);
  lead.yaw = yawToward(-Math.sin(chain.angle) * chain.turn, Math.cos(chain.angle) * chain.turn);
  if (!tight) return;
  if (lead.state !== S.SPECIAL) { pose(chain, api, S.SPECIAL); api.fx('x_bestiary_coil', round2(tower.x), round2(tower.y), round2(tower.z)); }
  if (now >= (chain.squeezeAt ?? 0)) {
    chain.squeezeAt = now + C.everyMs;
    api.damageStructure(s, C.dps * beads.length * C.everyMs / 1000, lead);
  }
}

/** Whom it runs at: a soldier on its level, in sight, not yet under its nose. */
function victim(chain, api) {
  const lead = chain.beads[0], X = R.strike;
  if (api.now < chain.strikeAt) return null;
  const t = api.findEnemy(lead, { range: X.sight, prefer: 'soldier' });
  if (!t || t.kind === 'structure' || Math.abs(t.y - lead.y) > 2.5 || Math.hypot(t.x - lead.x, t.z - lead.z) < X.min) return null;
  return t;
}

function roll(chain, api, dt) {
  const lead = chain.beads[0], now = api.now, P = R.roll;
  if (chain.mode === 'wind') {
    api.moveToward(lead, dt, lead.x, lead.z);
    const t = chain.prey?.ref;
    if (t?.state === 'alive' && now < chain.until - 250) { chain.to = { x: t.x, z: t.z }; api.face(lead, t.x, t.z, 6, dt); }
    chain.v = 0;
    if (now >= chain.until) {
      chain.mode = 'strike';
      chain.until = now + R.strike.runMs;
      chain.yaw = yawToward(chain.to.x - lead.x, chain.to.z - lead.z);
      pose(chain, api, S.ATTACK);
    }
    return;
  }
  if (chain.mode === 'strike') {
    chain.v = Math.min(R.strike.speed, chain.v + 22 * dt);
    const [fx, fz] = ahead(chain.yaw);
    const moved = api.moveToward(lead, dt, lead.x + fx * 4, lead.z + fz * 4, { speed: chain.v });
    const s = api.structureAhead(lead, 0.6);
    if (s) ram(chain, api, s);
    if (s || !moved || now >= chain.until) { chain.mode = 'roll'; chain.v *= 0.6; chain.strikeAt = now + R.strike.everyMs; pose(chain, api, S.MOVE); }
    return;
  }

  const tower = towerNear(chain, api);
  if (tower) { Object.assign(chain, { mode: 'coil', tower, wound: 0, since: now, until: now + R.coil.mostMs }); return; }
  const prey = victim(chain, api);
  if (prey) {
    Object.assign(chain, { mode: 'wind', prey, to: { x: prey.x, z: prey.z }, until: now + R.strike.windupMs });
    pose(chain, api, S.WINDUP, R.strike.windupMs);
    return;
  }
  const want = clamp(P.speed + slope(chain) * P.slope, 2.6, P.max);
  chain.v += clamp(want - chain.v, -4 * dt, P.accel * dt);
  // The last of a wave does not wait at the post: it goes after whoever is left.
  const hunt = api.policy.units.stragglers.active ? api.policy.units.stragglers.nearestHuman(lead) : null;
  if (hunt && Math.hypot(hunt.x - lead.x, hunt.z - lead.z) < 45) {
    const wall = api.structureAhead(lead, 0.7);
    if (wall) ram(chain, api, wall);
    else api.moveToward(lead, dt, hunt.x, hunt.z, { speed: chain.v });
  } else {
    const m = api.advance(lead, dt, { speed: chain.v });
    if (m.status === 'blocked' && m.structure) ram(chain, api, m.structure);
    else if (m.status === 'arrived') {
      // Rounds on the post: the ring stays full of rolling iron.
      const post = api.objective(), a = Math.atan2(lead.z - post.z, lead.x - post.x) + 0.6, r = Math.max(3.2, post.radius * 0.42);
      api.moveToward(lead, dt, post.x + Math.cos(a) * r, post.z + Math.sin(a) * r, { speed: chain.v });
    }
  }
  if (lead.stateUntil <= now) pose(chain, api, S.MOVE);
}

/** Cut the chain: `front` and `rear` go their own way, both out of control. */
function tear(chain, front, rear, api) {
  const list = bestiary(api), now = api.now, L = R.loose;
  list?.chains.delete(chain);
  const at = front.length ? front[front.length - 1] : rear[0];
  if (at) api.fx('x_bestiary_snap', round2(at.x), round2(at.y + 0.7), round2(at.z), front.length, rear.length);
  const credit = chain.credit;
  for (const beads of [front, rear]) {
    if (!beads.length) continue;
    const yaw = beads[0].yaw + (api.rand() - 0.5) * (beads === front ? 0.9 : 1.6);
    link(beads, api, { mode: 'loose', yaw, v: Math.max(L.speed * 0.75, Math.min(L.speed, chain.v + 3)), credit,
      until: now + L.minMs + api.rand() * L.spreadMs, bowled: chain.mode === 'loose' ? chain.bowled : 0 });
    pose(beads[0].data.chain, api, S.SPECIAL2);
  }
}

function smash(chain, api) {
  const now = api.now, L = R.loose, credit = chain.credit?.state ? chain.credit : null;
  for (const b of chain.beads) {
    for (const o of api.unitsNear(b.x, b.z, 0.35)) {
      const key = o.id;
      if (!o.alive || o.type === 'rosary' || o.def.nav === 'air' || Math.abs(o.y - b.y) > 2 || now < (chain.hits.get(key) ?? 0)) continue;
      chain.hits.set(key, now + L.againMs);
      o.body.markHit(null, [b.x, b.y + 0.7, b.z], 'he');
      const lethal = o.body.takeDamage(L.units, false, credit ?? b.body, 'choir_rosary');
      api.fx('x_bestiary_bowl', round2(o.x), round2(o.y), round2(o.z));
      if (!lethal) { api.stagger(o, 700); continue; }
      api.policy.engine.killPlayer(o.body, credit ?? b.body, 'choir_rosary', false);
      if (++chain.bowled === 3 && credit) api.policy.extras?.get('overkill')?.trick?.(credit.id, 'rosary_strike');
    }
  }
}

function loose(chain, api, dt) {
  const lead = chain.beads[0], now = api.now, L = R.loose;
  chain.v = clamp(chain.v + slope(chain) * R.roll.slope * dt - L.drag * dt, 0, R.roll.max + 1);
  chain.yaw = wrap(chain.yaw + Math.sin(now / 260 + lead.n) * 0.9 * dt);
  const [fx, fz] = ahead(chain.yaw), x0 = lead.x, z0 = lead.z;
  api.moveToward(lead, dt, lead.x + fx * 4, lead.z + fz * 4, { speed: chain.v });
  smash(chain, api);
  // Something hard: it takes its share, and the chain bounces off.
  if (Math.hypot(lead.x - x0, lead.z - z0) < chain.v * dt * 0.3 && now >= chain.ramAt) {
    chain.ramAt = now + 350;
    const s = api.structureAhead(lead, 0.8);
    if (s) api.damageStructure(s, L.structure, null);
    api.fx('x_bestiary_knock', round2(lead.x), round2(lead.y + 0.7), round2(lead.z));
    chain.yaw = wrap(chain.yaw + Math.PI + (api.rand() - 0.5) * 1.8);
    chain.v *= 0.8;
  }
  if (now < chain.until && chain.v > 1.4) return;
  if (chain.beads.length >= R.dazed.least) {
    chain.mode = 'dazed';
    chain.v = 0;
    chain.until = now + R.dazed.ms;
    pose(chain, api, S.STAGGER, R.dazed.ms);
  } else blow(chain, api);
}

/** One or two beads are no chain: they go off, one after the other. */
function blow(chain, api) {
  const credit = chain.credit?.state ? chain.credit : null, B = R.burst;
  bestiary(api)?.chains.delete(chain);
  chain.over = true;
  for (const b of [...chain.beads]) {
    if (!b.alive) continue;
    api.explode(b.x, b.y + 0.7, b.z, { radius: B.radius, damage: B.damage, structureDamage: B.structureDamage, units: B.units, owner: b, credit, style: 'shell' });
    if (b.alive) api.policy.engine.killPlayer(b.body, credit, 'choir_rosary', false);
    if (b.alive) api.kill(b);
  }
}

/** A bead is gone: what was in front of it and what was behind it part ways. */
function mend(chain, api) {
  const gone = chain.over ? -1 : chain.beads.findIndex(b => !b.alive);
  if (gone < 0) return;
  const front = chain.beads.slice(0, gone).filter(b => b.alive), rear = chain.beads.slice(gone + 1).filter(b => b.alive);
  chain.credit = chain.beads[gone].data._credit?.attacker ?? chain.credit;
  chain.over = true;
  tear(chain, front, rear, api);
}

/** Beads that were cleared off the field without a death: the rest closes up, nothing breaks. */
function close(chain) {
  if (chain.over || chain.beads.every(b => b.alive)) return;
  chain.beads = chain.beads.filter(b => b.alive);
  if (chain.beads[0]?.def === LINK) dress(chain.beads[0], HEAD);
}

function drive(chain, api, dt) {
  const lead = chain.beads[0], now = api.now;
  if (lead.state === S.STAGGER && chain.mode !== 'dazed' && now < lead.stateUntil) {
    chain.v = 0;
    api.moveToward(lead, dt, lead.x, lead.z);
    tow(chain, dt);
    return;
  }
  if (lead.motion) { tow(chain, dt); return; }
  if (chain.mode === 'dazed') {
    api.moveToward(lead, dt, lead.x, lead.z);
    if (now >= chain.until) { chain.mode = 'roll'; chain.v = 1; pose(chain, api, S.MOVE); }
  } else if (chain.mode === 'loose') loose(chain, api, dt);
  else if (chain.mode === 'coil') coil(chain, api, dt);
  else roll(chain, api, dt);
  if (chain.over) return;
  if (chain.knocks.length) knock(chain, api);
  tow(chain, dt);
  if ((chain.beat = !chain.beat)) bowl(chain, api);
}

export default {
  spawn(u, api) {
    if (u.data.chain) { dress(u, LINK); return; }
    const team = Math.max(0, (api.policy.humanCount?.() ?? 1) - 1), count = u.data.beads ?? Math.min(R.most, R.beads + R.perHuman * team);
    const beads = [u], [fx, fz] = ahead(u.yaw), holder = {};
    for (let i = 1; i < count; i++) {
      const x = u.x - fx * i * ROSARY_SPACING, z = u.z - fz * i * ROSARY_SPACING, y = floorNear(api, x, u.y, z);
      const free = !api.solid(x, y + 0.5, z) && Math.abs(y - u.y) < 3;
      const b = api.spawn('rosary', free ? x : u.x, free ? y : u.y, free ? z : u.z, { force: true, yaw: u.yaw, data: { chain: holder } });
      if (b) beads.push(b);
    }
    link(beads, api);
  },

  update(u, api, dt) {
    if (!u.data.chain?.beads) return;
    close(u.data.chain);
    const chain = u.data.chain;
    u.data.mark = (chain.beads[0] === u ? MARK_A : 0) | (chain.mode === 'loose' ? MARK_B : 0);
    if (chain.beads[0] === u && !chain.over) drive(chain, api, dt);
  },

  onDeath(u, api) { if (u.data.chain?.beads) mend(u.data.chain, api); },

  onPartDestroyed(u, id, api) {
    const chain = u.data.chain, i = chain?.beads?.indexOf(u) ?? -1;
    if (id !== 'link' || i < 0 || i >= chain.beads.length - 1) return;
    chain.credit = u.data._credit?.attacker ?? chain.credit;
    tear(chain, chain.beads.slice(0, i + 1), chain.beads.slice(i + 1), api);
  },
};
