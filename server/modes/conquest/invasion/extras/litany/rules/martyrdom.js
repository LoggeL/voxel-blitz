// MARTYRDOM. Whatever dies blows up a moment later and takes its neighbours along, each of which blows up in turn: a shot
// into the crowd is worth ten beside it, and a machine killed at arm's length is not worth it. The kills of a chain are
// credited to whoever began it.
export function create({ policy, api, between }, def) {
  let due = [];
  return {
    reset() { due = []; },
    stop() { due = []; },
    dead(u, { silent, killer }) {
      // The last wave's own ending (finale.js) lays them down without fireworks.
      if (silent || u.def.static || u.def.boss || policy.finale.active || policy.finale.locked) return;
      const small = u.def.hp < 60 ? 0.6 : 1, [radius, damage, neighbours, walls] = def.blast[u.def.armor] ?? def.blast.light;
      due.push({ at: policy.now + between(def.delayMs), u, x: u.x, y: u.y + u.def.height * 0.4, z: u.z,
        radius: radius * (small + 1) / 2, damage: damage * small, units: neighbours * small, walls: walls * small,
        killer: killer && !killer.unitBody ? killer : null });
    },
    tick() {
      if (!due.length) return;
      const now = policy.now, list = due;
      due = [];
      let left = def.perTick;
      for (const b of list) {
        if (b.at > now || left <= 0) { due.push(b); continue; }
        left--;
        // Its victims queue their own blasts in `due` behind this one.
        api.explode(b.x, b.y, b.z, { radius: b.radius, damage: b.damage, structureDamage: b.walls, units: b.units, owner: b.u, credit: b.killer, style: 'shell' });
      }
    },
  };
}
