// The coins of the TITHE: supply that lies on the ground until a soldier walks over it. Moved supply, not income: it
// was taken out of the purse before, so it goes back in one to one. Only the interest of a kill is new.
//   ['x_bestiary_coin', id, fromX, fromY, fromZ, x, y, z, value]   a coin flies out
//   ['x_bestiary_take', id, playerId, value]
// Lying coins also ride the state (index.js), so a client that joins late or lost an event has them all.
import { COIN_RULES } from '../../../../../../shared/invasion/extras/bestiary.js';
import { DEFENDER_TEAM } from '../../../../../../shared/invasion/rules.js';

const C = COIN_RULES;
const round2 = n => Math.round(n * 100) / 100;

export function createCoins(policy) {
  const coins = new Map();
  let nextId = 1, checkAt = 0;
  const solid = (x, y, z) => policy.engine.solidAt(Math.floor(x), Math.floor(y), Math.floor(z));

  /** Where a coin thrown from (x, y, z) toward `a` comes to rest: open ground, a step up or a few down. */
  function landing(x, y, z, a, reach) {
    for (let r = reach; r > 0.3; r -= 0.7) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      for (let by = Math.floor(y + 1.6); by > y - 7 && by > 0; by--) {
        if (solid(px, by, pz)) break;
        if (solid(px, by - 1, pz)) return { x: px, y: by, z: pz };
      }
    }
    return { x, y, z };
  }

  function drop(x, y, z, value, reach = 2.4) {
    const now = policy.now, rand = () => policy.units.rand();
    const at = landing(x, y, z, rand() * Math.PI * 2, 0.8 + rand() * reach);
    if (coins.size >= C.max) {
      // Full: it joins the oldest pile instead of vanishing.
      const pile = coins.values().next().value;
      pile.value += value;
      pile.expiresAt = now + C.lifeMs;
      return pile;
    }
    const coin = { id: nextId++, ...at, value, armedAt: now + C.armMs, expiresAt: now + C.lifeMs };
    coins.set(coin.id, coin);
    policy.fx.push(['x_bestiary_coin', coin.id, round2(x), round2(y + 1), round2(z), round2(at.x), round2(at.y), round2(at.z), value]);
    return coin;
  }

  /** Knock `amount` of its loot out of the thief `u`, in coins; what is too little for one waits. */
  function spill(u, amount) {
    const d = u.data;
    d.change = Math.min(d.loot, (d.change ?? 0) + Math.max(0, amount));
    while (d.change >= C.least && d.loot >= 1) {
      const value = Math.max(1, Math.min(C.value, Math.round(d.change), Math.round(d.loot)));
      d.change -= value;
      d.loot = Math.max(0, d.loot - value);
      drop(u.x, u.y, u.z, value);
    }
  }

  return {
    drop, spill,
    get size() { return coins.size; },
    list: () => [...coins.values()],

    /** A hit for `damage`: the same share of the belly as of its health, a little less. */
    knock(u, damage) { spill(u, u.data.loot * 0.8 * Math.min(1, damage / Math.max(1, u.maxHp))); },

    /** It bursts: everything that is left, with interest. Returns what flew out. */
    burst(u) {
      const loot = Math.round(u.data.loot ?? 0);
      if (loot <= 0) return 0;
      const total = loot + Math.min(C.interestMax, Math.round(loot * C.interest)), n = Math.min(12, Math.ceil(total / 14));
      for (let i = 0, left = total; i < n; i++) {
        const value = i === n - 1 ? left : Math.round(total / n);
        left -= value;
        drop(u.x, u.y, u.z, value, 3.6);
      }
      u.data.loot = 0;
      policy.fx.push(['x_bestiary_burst', round2(u.x), round2(u.y + 0.9), round2(u.z), total]);
      return total;
    },

    reset() { coins.clear(); checkAt = 0; },

    tick() {
      const now = policy.now;
      if (!coins.size || now < checkAt) return;
      checkAt = now + C.checkMs;
      const takers = [];
      for (const p of policy.engine.entities.values()) {
        if (p.state === 'alive' && !p.vehicleId && !p.npcRole && policy.teamFor(p) === DEFENDER_TEAM && policy.roles?.isDown?.(p) !== true) takers.push(p);
      }
      for (const coin of coins.values()) {
        if (now >= coin.expiresAt) { coins.delete(coin.id); continue; }
        if (now < coin.armedAt) continue;
        for (const p of takers) {
          if ((p.x - coin.x) ** 2 + (p.z - coin.z) ** 2 > C.reach ** 2 || Math.abs(p.y - coin.y) > C.height) continue;
          coins.delete(coin.id);
          policy.economy.set(policy.economy.supply + coin.value);
          policy.fx.push(['x_bestiary_take', coin.id, String(p.id), coin.value]);
          break;
        }
      }
    },
  };
}
