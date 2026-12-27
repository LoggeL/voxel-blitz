// The shrine is empty on the walk to a lost trailer. There is exactly
// one claim: another bearer's arrival or a defender's rescue wins the race.
import { UNIT_FLAG, UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { flat } from '../util.js';
import { show, hold, aimY } from './_common.js';

const sortie = api => api.policy.extras?.get('sortie');
function arm(u, api, weapon) {
  u.data.mark = weapon === 'rail' ? UNIT_FLAG.markA : 0;
  Object.assign(u.data, { weapon, fetching: false, next: api.now + 1150 });
  if (weapon === 'rail') api.fx('banner', 'lost-rail', 'PALLBEARER • CAPTURED RAILGUN',
    'BREAK BOTH GOLD CLAMPS', 'danger', 4500, u.x, u.z, 0, 3);
  api.setState(u, S.MOVE);
}
function advance(u, api, dt) {
  const move = api.advance(u, dt);
  if (move.status === 'blocked' && move.structure) api.damageStructure(move.structure, u.def.wallDps * dt, u);
  api.crush(u, dt, { structureDps: u.def.wallDps });
  show(u, api, S.MOVE);
}
function fire(u, api) {
  const d = u.data, rail = d.weapon === 'rail', from = api.localToWorld(u, [0, 4.12, -3.4]);
  const { end } = api.hitscan(u, { from, to: d.target, damage: rail ? 60 : 16, range: rail ? 156 : 94,
    style: rail ? 'shell' : 'bolt', suppress: true, spread: rail ? 0 : .018 });
  if (rail) api.explode(...end, { radius: 3.4, damage: 49, units: 35, structureDamage: 675, owner: u, style: 'shell' });
  if (--d.shots > 0) d.next = api.now + 158;
  else {
    d.next = api.now + (rail ? 4700 : 2950);
    d.target = null;
    api.setState(u, S.SPECIAL2, 550);
  }
}
export default {
  spawn(u, api) {
    const loot = sortie(api)?.lostGun();
    if (loot && flat(u, loot) < 225) {
      Object.assign(u.data, { mark: UNIT_FLAG.markB, fetching: true, expires: api.now + 24500 });
      api.setState(u, S.SPECIAL);
    } else arm(u, api, 'stilt');
  },
  update(u, api, dt) {
    const d = u.data, now = api.now, post = api.objective();
    if (api.staggered(u, dt)) { d.target = null; return; }
    if (d.fetching) {
      const lost = sortie(api)?.lostGun();
      if (!lost || now > d.expires) return arm(u, api, 'stilt');
      if (flat(u, lost) < 5) { arm(u, api, sortie(api)?.claimLost() ? 'rail' : 'stilt'); return; }
      show(u, api, S.SPECIAL);
      api.moveToward(u, dt, lost.x, lost.z, { speed: 8.5 });
      api.crush(u, dt);
      return;
    }
    if (d.target && d.weapon) {
      hold(u, api, dt);
      api.face(u, d.target[0], d.target[2], 3, dt);
      if (now >= d.next) {
        if (u.state !== S.ATTACK) api.setState(u, S.ATTACK, 1300);
        fire(u, api);
      }
      return;
    }
    if (!d.weapon || now < d.next) return advance(u, api, dt);
    const rail = d.weapon === 'rail', range = rail ? 132 : 71;
    const t = api.enemiesNear(u.x, u.y, u.z, range).find(t => api.canSee(u, t.x, t.y + aimY(t), t.z));
    if (!t && flat(u, post) > range * .82) return advance(u, api, dt);
    const x = t?.x ?? post.x, z = t?.z ?? post.z;
    const y = t ? t.y + aimY(t) : api.topY(x, z) + .55;
    d.target = [x, y, z];
    api.aim(u, x, y, z);
    const delay = rail ? 1900 : 1430;
    d.next = now + delay; d.shots = rail ? 1 : 7;
    api.telegraph(x, y - .8, z, rail ? 3.4 : 1.8, delay, rail ? 'shell' : 'bolt');
    api.setState(u, S.WINDUP, delay);
  },
  onPartDestroyed(u, id, api) {
    api.custom(u, 'part', id);
    if (api.partsLost(u, ['clawL', 'clawR']) !== 2) return;
    if (u.data.weapon) sortie(api)?.dropGun(u, u.data.weapon);
    Object.assign(u.data, { mark: UNIT_FLAG.markB, weapon: null, target: null, fetching: false });
    api.stagger(u, 2400);
  },
};
