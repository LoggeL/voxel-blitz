import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { clamp } from '../util.js';

function detonate(u, api) {
  u.data.spent = true;
  api.explode(u.x, u.y + .68, u.z, { radius: 6.4, damage: 110, structureDamage: 1200, units: 860,
    terrain: 2.8, owner: u, credit: u.data.credit, style: 'rocket' });
  api.kill(u, { silent: true });
}
const start = (u, api) => ({ x: u.x, y: u.y, z: u.z, at: api.now });
export default {
  spawn(u, api) {
    const d = u.data;
    Object.assign(d, { from: start(u, api), i: 0 });
    if (!d.marks?.length) d.fuse = api.now + 6800;
    api.setState(u, d.fuse ? S.WINDUP : S.JUMP);
  },
  update(u, api, dt) {
    const d = u.data;
    if (d.fuse) {
      if (api.now >= d.fuse) detonate(u, api);
      return;
    }
    const a = d.from, b = d.marks[d.i], t = clamp((api.now - a.at) / Math.max(1, b.at - a.at), 0, 1);
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const floor = api.topY(x, z), arc = d.i === 0 ? 0 : (4.8 - d.i * .75);
    const y = d.i === 0 ? a.y + (b.y - a.y) * t * t : a.y + (b.y - a.y) * t + 4 * arc * t * (1 - t);
    u.vx = (x - u.x) / dt; u.vy = (y - u.y) / dt; u.vz = (z - u.z) / dt;
    u.x = x; u.y = y; u.z = z;
    if (t < 1 && y > floor + .1) return;
    // Test the live column and both lips. A trench may have been dug
    // either before the warning or during the flight.
    const dx = (b.x - a.x), dz = (b.z - a.z), k = 3.5 / (Math.hypot(dx, dz) || 1);
    const lip = Math.min(api.topY(x + dx*k, z + dz*k), api.topY(x - dx*k, z - dz*k));
    const caught = !d.cut && (lip - floor >= 2 || floor <= b.y - 2 || (d.i && a.y - floor >= 3 && b.y < a.y - 2));
    const wall = floor > y + 1.4 && t < .97 && api.solid(x, y + .5, z);
    if (!wall) u.y = floor;
    u.vx = u.vy = u.vz = 0;
    if (caught) {
      d.fuse = api.now + 6800;
      api.fx('tend', d.key);
      api.fx('telegraph', x, u.y, z, 6.4, 6800, 'rocket', d.key);
      api.fx('banner', d.key, 'BELL CAUGHT', 'SHOOT THE FUSE', 'own', 3200, x, z, 0, 2);
      api.setState(u, S.WINDUP, 6800);
    } else if (wall || ++d.i === d.marks.length) detonate(u, api);
    else {
      api.stomp(u, { radius: 2.15, damage: 28, units: 165, structureDamage: 85, knockback: 5 });
      d.from = start(u, api);
    }
  },
  onDeath(u, api) { if (u.data.key) api.fx('tend', u.data.key); },
};
