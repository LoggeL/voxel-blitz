// MATINS flies one pass. A released bell is its own shootable unit.
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { flat, clamp } from '../util.js';

const key = u => 'bell:' + u.n;
function plot(u, api) {
  const post = api.objective();
  const gate = api.policy.structures?.list().find(s => s.kind === 'gate' && s.line === post.line && s.stage < 3 && !s.building);
  const x = gate ? (gate.bounds.x0 + gate.bounds.x1) / 2 : post.x;
  const z = gate ? (gate.bounds.z0 + gate.bounds.z1) / 2 : post.z;
  const len = Math.hypot(u.x - x, u.z - z) || 1, dx = (u.x - x) / len, dz = (u.z - z) / len;
  const { sx, sz } = api.policy.engine.world.dimensions;
  const marks = [];
  for (let i = 0; i < 4; i++) {
    const bx = clamp(x + dx * (3 - i) * 10, 2, sx - 2), bz = clamp(z + dz * (3 - i) * 10, 2, sz - 2);
    const y = i === 3 && gate ? gate.y : api.topY(bx, bz);
    const ms = 3200 + 625 * i;
    marks.push({ x: bx, y, z: bz, at: api.now + ms });
    api.fx('telegraph', bx, y, bz, i === 3 ? 6.4 : 2.2, ms, i === 3 ? 'rocket' : 'mortar', key(u));
  }
  Object.assign(u.data, { marks, release: api.now + 2050, line: post.line,
    exit: { x: clamp(x - dx * 126, 6, sx - 6), z: clamp(z - dz * 126, 6, sz - 6) } });
  api.setState(u, S.WINDUP, 2050);
}

function release(u, api, cut) {
  const d = u.data;
  if (d.empty) return;
  d.empty = true;
  if (cut) {
    api.fx('tend', key(u));
    d.marks = [{ x: u.x, y: api.topY(u.x, u.z), z: u.z, at: api.now + 1150 }];
    api.fx('telegraph', u.x, d.marks[0].y, u.z, 6.4, 1150, 'rocket', key(u));
  }
  const bell = api.spawn('clapper', u.x, u.y, u.z, { data: { marks: d.marks, key: key(u), cut,
    credit: cut ? d._credit?.attacker ?? null : null } });
  if (!bell) api.fx('tend', key(u));
  d.until = api.now + 5400;
  d.exit ??= { x: api.objective().x, z: api.objective().z };
  api.setState(u, S.SPECIAL);
}

export default {
  spawn(u, api) { u.data.until = api.now + 25500; api.setState(u, S.MOVE); },
  update(u, api, dt) {
    const d = u.data, post = api.objective();
    if (api.now >= d.until) return api.kill(u, { silent: true });
    if (d.empty) {
      if (api.hover(u, dt, { ...d.exit, speed: 31, altitude: 34 }) < 2) api.kill(u, { silent: true });
      return;
    }
    if (api.staggered(u, dt)) return;
    if (!d.marks && flat(u, post) < 97) plot(u, api);
    if (!d.marks) { api.hover(u, dt, post); return; }
    if (post.line !== d.line) { api.fx('tend', key(u)); d.marks = null; api.setState(u, S.MOVE); return; }
    api.hover(u, dt, { ...d.marks[0], speed: 21, altitude: 17 });
    if (api.now >= d.release) release(u, api, false);
  },
  onPartDestroyed(u, id, api) { if (id === 'rack') release(u, api, true); },
  onLethal(u, hit, api) {
    if (!u.data.empty) release(u, api, true);
    return api.crash(u, { radius: 5.2, damage: 76, structureDamage: 495, units: 440, spin: 1.7 });
  },
  onDeath(u, api) { if (!u.data.empty) api.fx('tend', key(u)); },
};
