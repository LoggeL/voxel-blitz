// GIANTS' MASS. A third of the units, more than twice as tall, slower, and hard to put down; their weak points have grown
// with them. They look over walls. The client shakes the ground under their feet.
import { INVASION_RULES } from '../../../../../../../shared/invasion/rules.js';
import { unitDef } from '../../../../../../../shared/invasion/units/index.js';

export function create({ api }, def) {
  const { miniboss } = INVASION_RULES.director;
  return {
    plan(plan) {
      const shown = new Set();
      for (const push of plan.pushes) {
        let n = 0;
        const kept = push.units.filter(id => {
          const kind = unitDef(id);
          if (!kind || kind.boss || id === miniboss) return true;
          // Whoever is new this wave is shown, once.
          if (plan.fresh.includes(id) && !shown.has(id)) { shown.add(id); return true; }
          return n++ % def.less === 0;
        });
        push.units = kept.length >= 3 ? kept : push.units.slice(0, 3);
      }
      plan.reserves = 1 / def.less;
    },
    mould: kind => (kind.id === miniboss || kind.nav === 'air' ? null
      : { scale: def.size[kind.armor] ?? 1, hp: def.hp[kind.armor] ?? 1, damage: def.damage, worth: def.less }),
    spawn(u) { api.speedMul(u, 'litany', def.pace); },
  };
}
