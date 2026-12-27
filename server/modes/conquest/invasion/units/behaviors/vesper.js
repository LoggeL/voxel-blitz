// Fixed-wing raider. A line of timed marks, cannon fire on that exact line, then a climbing turn.
// Each flight gets at most two passes. The aircraft never has to loiter over a flag to finish a wave.
import { UNIT_FLAG, UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { VESPER_MUZZLES } from '../../../../../../shared/invasion/units/vesper.js';
import { clamp, flat, round2, wrap } from '../util.js';
import { findAircraft } from './_antiair.js';

const sortie = api => api.policy.extras?.get('sortie');

export const TUNE = Object.freeze({
  approach: 109, speed: 31, height: 13, windupMs: 2350,
  rounds: 9, spacing: 3.25, gapMs: 112, passes: 2, lifetimeMs: 29000, exitMs: 3500,
  shot: Object.freeze({ radius: 3.3, damage: 46, structureDamage: 245, units: 245, terrain: 0.86 }),
  crash: Object.freeze({ radius: 5.4, damage: 98, structureDamage: 710, units: 320, spin: 1.8 }),
});
const ENGINES = ['engineL', 'engineR'];
const key = u => 'vesper:' + u.n;

// Keep the waypoints (and the wing tips) inside smaller maps too.
function point(api, x, z, pad = 9) {
  const { sx, sz } = api.policy.engine.world.dimensions;
  return { x: clamp(x, pad, sx - pad), z: clamp(z, pad, sz - pad) };
}

function fly(u, api, dt, to, altitude, speed) {
  const yaw = u.yaw, y = u.y, d = u.data;
  // A fast, 15 m wide plane needs more warning than a hovering gunship. Scan the next
  // second of flight across the whole span, including one-column masts and bridge towers.
  if (!(d.scan > api.now) || d.legX !== to.x || d.legZ !== to.z) {
    const k = Math.min(1, 38 / Math.max(1, flat(u, to)));
    const x = u.x + (to.x - u.x) * k, z = u.z + (to.z - u.z) * k;
    const x0 = Math.floor(Math.min(x, u.x) - 8), x1 = Math.max(x, u.x) + 8;
    const z0 = Math.floor(Math.min(z, u.z) - 8), z1 = Math.max(z, u.z) + 8;
    d.floor = 0;
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) d.floor = Math.max(d.floor, api.topY(i, j));
    d.scan = api.now + 200;
    d.legX = to.x; d.legZ = to.z;
  }
  const left = api.hover(u, dt, { x: to.x, z: to.z, altitude, speed });
  u.y = Math.max(u.y, Math.min(d.floor + 6, y + speed * dt * 0.75));
  u.vy = (u.y - y) / dt;
  // Small roll cue in aimYaw (the client receives aim relative to the body); wings level when firing.
  u.aimYaw = wrap(u.yaw + (u.state === S.ATTACK ? 0 : clamp(wrap(u.yaw - yaw) / dt * 0.11, -0.38, 0.38)));
  u.aimPitch = clamp(Math.atan2(u.vy, speed), -0.16, 0.18);
  return left;
}

function clear(u, api) {
  if (u.data.run) api.fx('tend', key(u));
  u.data.run = null;
  u.target = null;
}

function leave(u, api) {
  const d = u.data;
  if (d.phase === 'exit' || d.phase === 'crash') return;
  clear(u, api);
  d.phase = 'exit';
  d.until = api.now + TUNE.exitMs;
  // Continue beyond the line, then climb out. No last-second turn to shoot behind the aircraft.
  d.to = point(api, u.x - Math.sin(u.yaw) * 112, u.z - Math.cos(u.yaw) * 112);
  if (u.state !== S.STAGGER) api.setState(u, S.SPECIAL);
}

function crash(u, api) {
  if (u.motion?.kind === 'crash') return true;
  clear(u, api);
  if (!api.crash(u, TUNE.crash)) return false;
  u.data.phase = 'crash';
  // Mirror the fixed-step fall used by api.crash, including retained horizontal velocity.
  let { x, y, z } = u, vy = Math.min(0, u.vy), t = 0;
  do {
    vy = Math.max(-38, vy - 16 / 60);
    x += 0.7 * u.vx / 60; y += vy / 60; z += 0.7 * u.vz / 60;
    t += 1 / 60;
  } while (t < 7 && !api.solid(x, y, z));
  api.telegraph(x, api.topY(x, z), z, TUNE.crash.radius, t * 1000, 'rocket');
  return true;
}

// Look for a front-line target, never a protected spawn at the rear. The inflatable regiment
// is a deliberate counter: place it among the oncoming machines before the jet commits.
function target(u, api, post) {
  const beacon = sortie(api)?.consumeEcho(u, post);
  if (beacon) return beacon;
  const candidates = api.enemiesNear(post.x, post.y ?? api.topY(post.x, post.z), post.z, 53);
  let best = post, weight = Infinity;
  for (const t of candidates) {
    if (t.y > api.topY(t.x, t.z) + 5 || flat(u, t) < 70) continue;
    const rank = (t.ref.decoy ? -200 : t.kind === 'vehicle' ? -23 : t.ref.bot ? 14 : 0) + flat(t, post);
    if (rank < weight) { best = t; weight = rank; }
  }
  return best;
}

function commit(u, api, post) {
  const t = target(u, api, post);
  const c = point(api, t.x, t.z, 16), d = flat(u, c) || 1;
  const dx = (c.x - u.x) / d, dz = (c.z - u.z) / d;
  const start = api.now + TUNE.windupMs;
  // Aim down the track. The pilot cannot correct once the first marker is shown.
  const run = u.data.run = { shots: [], i: 0, dx, dz, line: post.line,
    end: point(api, c.x + 36 * dx, c.z + 36 * dz), speed: clamp(d / 4.7, 17, TUNE.speed) };
  for (let i = 0; i < TUNE.rounds; i++) {
    const s = (i - (TUNE.rounds - 1) / 2) * TUNE.spacing;
    const x = round2(c.x + s * dx), z = round2(c.z + s * dz), y = round2(api.topY(x, z));
    const at = start + i * TUNE.gapMs;
    run.shots.push({ x, y, z, at });
    api.fx('telegraph', x, y, z, TUNE.shot.radius, at - api.now, 'shell', key(u));
  }
  u.data.phase = 'run';
  u.data.passes++;
  u.target = t.id ?? null;
  api.setState(u, S.WINDUP, TUNE.windupMs);
}

function fire(u, api, run, shot) {
  if (u.state !== S.ATTACK) api.setState(u, S.ATTACK);
  const o = api.localToWorld(u, VESPER_MUZZLES[run.i % 2].map(n => n * u.scale));
  const to = [shot.x, shot.y, shot.z];
  // The actual first contact (including a wall erected since lock) is where the burst lands.
  const { end } = api.hitscan(u, { from: o, to, range: Math.hypot(o[0] - shot.x, o[1] - shot.y, o[2] - shot.z) + 0.3,
    damage: 10, suppress: true, style: 'shell' });
  api.explode(end[0], end[1] + 0.16, end[2], { ...TUNE.shot, owner: u, style: 'shell' });
}

function bank(u, api, run) {
  const d = u.data;
  clear(u, api);
  if (d.passes >= TUNE.passes) return leave(u, api);
  // Cross the post before the turn. Pick the side with more room to turn in.
  const { sz } = api.policy.engine.world.dimensions;
  const side = run.end.z < sz * 0.5 ? 1 : -1;
  const p = api.objective();
  d.route = [run.end, point(api, run.end.x, run.end.z + side * 37),
    point(api, p.x + 45, p.z + side * 72), point(api, p.x + 105, p.z + side * 65),
    point(api, p.x + 119, p.z + side * 26)];
  d.phase = 'turn';
  api.setState(u, S.SPECIAL2);
}

// A defending pilot can peel off the second pass. Keep the nose chasing
// a lead point in actual world space. A break turn, terrain or flares can
// shake the attacker. It flies on to the line if it never acquires the jet.
function chase(u, api, dt) {
  const d = u.data, v = api.policy.engine.vehicles?.vehicles?.get(d.hunted);
  if (!v || v.grounded || v.hp <= 0 || !v.occupantId || api.now >= d.until ||
      flat(u, v) > (d.scramble ? 370 : 226) || v.flaresUntil > api.now) return leave(u, api);
  const x = v.x + v.vx * .35, z = v.z + v.vz * .35;
  const to = point(api, x, z);
  api.fly(u, dt, { ...to, y: Math.max(api.topY(to.x, to.z)+8, v.y+1.5), speed: 59 });
  const a = Math.atan2(u.x - v.x, u.z - v.z);
  u.aimYaw = u.yaw + clamp(wrap(a - u.yaw), -.48, .48);
  u.aimPitch = clamp(Math.atan2(v.y - u.y, flat(u,v)), -.54, .54);
  if (api.now < d.nextShot) return;
  d.nextShot = api.now + 205;
  if (Math.abs(wrap(a-u.yaw)) > .47 || !api.canSee(u,v.x,v.y+1,v.z)) return;
  if (u.state !== S.ATTACK) api.setState(u,S.ATTACK);
  api.hitscan(u, { from: api.localToWorld(u, VESPER_MUZZLES[u.body.shotSeq%2]),
    to:[v.x,v.y+1.1,v.z], range:168, damage:19, spread:.019, style:'flak' });
}

export default {
  spawn(u, api) {
    Object.assign(u.data, { phase: 'inbound', passes: 0, expires: api.now + TUNE.lifetimeMs });
    if (u.data.scramble) {
      Object.assign(u.data,{mark:UNIT_FLAG.markA,phase:'chase',hunted:u.data.scramble,until:api.now+10200,nextShot:api.now+1800});
      api.setState(u,S.WINDUP,1800);
    } else api.setState(u, S.MOVE);
  },

  update(u, api, dt) {
    const d = u.data, now = api.now;
    if (now >= d.expires) { clear(u, api); api.kill(u, { silent: true }); return; }
    if (d.phase === 'return') return sortie(api)?.airstrip.service(u, dt);
    if (u.state === S.STAGGER || d._blindUntil > now) leave(u, api);
    if (d.phase === 'chase') return chase(u, api, dt);
    if (d.phase === 'exit') {
      if (now >= d.until || fly(u, api, dt, d.to, 34, 36) < 3) api.kill(u, { silent: true });
      return;
    }
    const post = api.objective();
    if (d.phase === 'inbound') {
      const distance = flat(u, post);
      // A point-blank scripted spawn needs a run-up. The normal air entries already provide one.
      if (distance < 69 && !d.passes) d.setup ??= point(api, post.x + TUNE.approach, post.z + 18);
      if (d.setup) {
        if (fly(u, api, dt, d.setup, 23, 32) < 3) d.setup = null;
        return;
      }
      if (distance > TUNE.approach) { fly(u, api, dt, post, 24, TUNE.speed); return; }
      const v = d.passes && !sortie(api)?.hasEcho() ? findAircraft(u, api, 157) : null;
      if (v?.type === 'plane') {
        Object.assign(d, { phase:'chase', hunted:v.id, until:now+5000, nextShot:now+1230 });
        api.setState(u,S.WINDUP,1230);
        api.fx('banner', 'pursuit', 'VESPER • ON YOUR SIX', 'BREAK TURN OR FLARES', 'danger', 2400, v.x,v.z,0,3);
        return;
      }
      commit(u, api, post);
    }
    if (d.phase === 'run') {
      const r = d.run;
      if (post.line !== r.line) { leave(u, api); return; }
      fly(u, api, dt, r.end, TUNE.height, r.speed);
      while (r.i < r.shots.length && now >= r.shots[r.i].at && u.alive && d.run === r) {
        fire(u, api, r, r.shots[r.i]);
        r.i++;
      }
      if (d.run === r && r.i === r.shots.length) bank(u, api, r);
      return;
    }
    if (d.phase === 'turn') {
      if (fly(u, api, dt, d.route[0], 24, TUNE.speed) < 3) d.route.shift();
      if (!d.route.length) { d.phase = 'inbound'; api.setState(u, S.MOVE); }
    }
  },

  onDamage(_u, hit) { return hit.amount; },
  onPartDestroyed(u, id, api) {
    api.custom(u, 'part', id);
    if (api.partsLost(u, ENGINES) === 2) crash(u, api);
    else {
      clear(u, api);
      if (!sortie(api)?.airstrip.book(u)) leave(u, api);
    }
  },
  onLethal(u, _hit, api) { return crash(u, api); },
  onDeath(u, api) { clear(u, api); },
};
