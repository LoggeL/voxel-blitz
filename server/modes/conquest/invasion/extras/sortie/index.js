import { DEFENDER_TEAM } from '../../../../../../shared/invasion/rules.js';
import { createAirstrip } from './airstrip.js';
import { createSalvage } from './salvage.js';
import { createMissions } from './missions.js';
import { createTools } from './tools.js';
import { createEngineering } from './engineering.js';

export function create(policy) {
  const airstrip = createAirstrip(policy), tools = createTools(policy), works = createEngineering(policy);
  const salvage = createSalvage(policy), missions = createMissions(policy, salvage);
  const recent = new Map();
  return {
    api: { airstrip, covers: works.covers, bridge: works.bridge, hasEcho: tools.hasEcho, consumeEcho: tools.consumeEcho,
      backfire: tools.backfire, lostGun: missions.lostGun, claimLost: missions.claimLost, dropGun: salvage.dropGun,
      aimLine: missions.aimLine, redirect: missions.redirect },
    reset() { airstrip.reset(); tools.reset(); works.reset(); salvage.reset(); missions.reset(); recent.clear(); },
    onWave(n,phase) { airstrip.onWave(n,phase); },
    onPlan(plan) { airstrip.onPlan(plan); missions.onPlan(plan); },
    onLineLost(line) { missions.onLineLost(line); },
    onUnitDamage(u,info,value) { return tools.damage(u,info,value); },
    onUnitDead(u,info) {
      if (u.type==='gargoyle' && info.silent) u.behavior.onDeath(u,u.api);
      if (u.type==='clapper' && info.silent && u.data.key) u.api.fx('tend',u.data.key);
      airstrip.onUnitDead(u,info); salvage.onUnitDead(u,info); missions.onUnitDead(u,info);
    },
    onAction(p,verb,args=[]) {
      const now = policy.now, id = String(p.id);
      if (p.team!==DEFENDER_TEAM || p.state!=='alive' || policy.roles?.isDown?.(p) || args.length) return {ok:false,reason:'action'};
      if (now<(recent.get(id)??0)) return {ok:false,reason:'cooldown'};
      recent.set(id,now+120);
      const result = works.act(p,verb) ?? missions.act(p,verb) ?? salvage.act(p,verb) ?? tools.act(p,verb) ?? {ok:false,reason:'action'};
      policy.fx.push(['x_sortie_ack',id,verb,result.ok ? (result.first ? 'first' : 'ok') : result.reason]);
      return result;
    },
    tick(dt) {
      airstrip.tick(dt); works.tick(dt); tools.tick(dt); missions.tick(dt); salvage.tick(dt);
      for (const [id,t] of recent) if (policy.now>=t) recent.delete(id);
    },
    snapshot() {
      const air=airstrip.snapshot(), gear=works.snapshot(), field=tools.snapshot();
      const loot=salvage.snapshot(), story=missions.snapshot();
      return air||gear||field||loot||story ? {air,gear,field,loot,story} : null;
    },
  };
}
