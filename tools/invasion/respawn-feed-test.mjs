// The two small rules of an Invasion death: a fallen soldier has 90 seconds to pick a spawn point, and the kill feed
// names the soldiers and the big machines one of them brought down, nothing else.
//   node tools/invasion/respawn-feed-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { CONQUEST_RULES } from '../../shared/conquest-contract.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { createMapState, getMapMeta } from '../../shared/world/templates.js';
import { CombatHudController } from '../../public/js/ui/combat-hud.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };

const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'), broadcast() {} });
const policy = game.mode.policy;
for (const system of [policy.wardamage, policy.allies, policy.outposts, policy.pickups]) system.tick = () => {};
policy.waves.step = () => null;
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
game.addClient('h1', 'h1');
const me = game.entities.get('h1');
run(200);
Object.assign(me, { state: 'alive', hp: 100, respawnAt: 0 });

// --- the time to choose -------------------------------------------------------------------------------
{
  ok(INVASION_RULES.deployTimeoutMs >= 60000 && CONQUEST_RULES.deployTimeoutMs === 15000, 'only Invasion waits longer');
  game.killPlayer(me, null, 'choir_bolt', false);
  eq(me.state, 'dead', 'down');
  // The moment of death is moved back instead of waiting it out.
  const waited = ms => { me.respawnAt = game.now - ms; run(TICK_MS); return me.state; };
  eq(waited(CONQUEST_RULES.deployTimeoutMs + 1000), 'dead', 'the 15 seconds of Conquest pick nothing for anybody');
  eq(waited(INVASION_RULES.deployTimeoutMs - 1000), 'dead', 'nor do 89');
  run(1200);
  eq(me.state, 'alive', 'after 90 seconds the server does');
}

// --- which machines are marked as big, and what the feed shows -------------------------------------------
{
  const drop = type => {
    const unit = policy.units.spawn(type, me.x + 30, policy.units.api.groundY(me.x + 30, me.z), me.z, { force: true });
    game.killUnit(unit.body, me, 'rifle', false);
    return game.tickEvents.find(e => e.vtype === type);
  };
  const abbot = drop('abbot'), acolyte = drop('acolyte');
  ok(abbot?.vbig === true && acolyte && acolyte.vbig === undefined, 'the server marks the big ones');

  const SHOWN = new Error('row');
  const shows = (event, invasion = '1') => {
    globalThis.document = { body: { dataset: invasion ? { invasion } : {} }, createElement() { throw SHOWN; } };
    const hud = { dom: { kf: {} }, _disposed: false, nameFor: String };
    try { CombatHudController.prototype.killfeed.call(hud, event, 'h1'); return false; }
    catch (error) { if (error !== SHOWN) throw error; return true; }
    finally { delete globalThis.document; }
  };
  ok(shows(abbot) && !shows(acolyte), 'an ABBOT by hand stands in the feed, an acolyte does not');
  ok(!shows({ ...abbot, w: 'tesla' }) && !shows({ ...abbot, w: 'mines' }) && !shows({ ...abbot, killer: null }), 'towers, mines and nobody get no row');
  ok(shows({ killer: 'choir:3', ktype: 'acolyte', victim: 'h1', w: 'choir_bolt' }), 'a fallen soldier always does');
  ok(shows(acolyte, null), 'other modes keep every row');
}

console.log(`invasion respawn and kill feed: ${checks} checks passed`);
process.exit(0);
