// HELIUM CHOIR. Half the size and half the health, faster, and many more of them. The drawn unit and its hit zones share
// the scale (extras onMould).
import { INVASION_RULES } from '../../../../../../../shared/invasion/rules.js';
import { unitDef } from '../../../../../../../shared/invasion/units/index.js';

export function create({ api }, def) {
  const { heavyCost, maxUnits, miniboss } = INVASION_RULES.director;
  return {
    plan(plan) {
      const total = plan.pushes.reduce((n, push) => n + push.units.length, 0), more = Math.min(def.more, maxUnits / Math.max(1, total));
      for (const push of plan.pushes) {
        let owed = 0;
        push.units = push.units.flatMap(id => {
          const kind = unitDef(id);
          if (!kind || kind.boss || id === miniboss) return [id];
          owed += kind.cost < heavyCost ? more : 1;
          const n = Math.floor(owed);
          owed -= n;
          return Array(n).fill(id);
        });
      }
      plan.reserves = def.more;
    },
    mould: kind => (kind.id === miniboss ? null : { scale: def.size[kind.armor] ?? 1, hp: def.hp, damage: def.damage, worth: kind.cost < heavyCost ? 1 / def.more : 1 }),
    spawn(u) { api.speedMul(u, 'litany', def.pace); },
  };
}
