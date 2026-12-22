// Where two extras meet: what each of them gets right alone and only the pair can get wrong.
import assert from 'node:assert/strict';
import { createField, GROUND } from './units/_field.mjs';
import { parseInvasionAction } from '../../shared/invasion/actions.js';
import { ENCORE, encoreWave } from '../../shared/invasion/extras/encore.js';
import { litanyDef } from '../../shared/invasion/extras/litany.js';
import { OVERKILL, TRICKS } from '../../shared/invasion/extras/overkill.js';
import { createBell } from '../../server/modes/conquest/invasion/extras/bertha/bell.js';
import { LitanyDraw } from '../../server/modes/conquest/invasion/extras/litany/draw.js';
import { DECK, STRIDER_DECK } from '../../shared/invasion/extras/strider.js';
import { deckToWorld } from '../../shared/moving-deck.js';
import { voteModel } from '../../public/js/invasion/extras/encore/model.js';
import { defaultKeybindings } from '../../public/js/keybindings.js';

let checks = 0;
const ok = (value, text) => { checks++; assert.ok(value, text); };
const eq = (a, b, text) => { checks++; assert.deepEqual(a, b, text); };
const field = () => { const F = createField(); F.policy.debugEnabled = true; F.assault(); F.me = F.soldier('me', 200, 60); F.debug = text => F.policy.invasionAction(F.me, parseInvasionAction(`inv:debug:${text}`)); return F; };

{ // PROCESSION closes the middle lane: the REFECTORY comes all the same.
  const { policy } = field(), strider = policy.extras.get('strider');
  let marched = 0;
  for (let seed = 1; seed <= 60; seed++) {
    policy.waves.seed = seed * 7919;
    policy.extras.call('reset');
    const wave = strider.waveOf(), draw = new LitanyDraw();
    draw.reset(policy.waves.seed);
    if (draw.of(wave) === 'procession') marched++;
    const n = policy.waves._plan(wave).pushes.flatMap(p => p.units).filter(id => id === 'refectory').length;
    if (n !== 1) eq(n, 1, `seed ${seed}: one REFECTORY`);
  }
  ok(marched > 0, 'the seeds include a procession on its wave');
}
{ // The bell shell: what flies comes down first, and the guards stay on their roof.
  const F = field(), { game, policy, units, api } = F, bell = createBell(policy), step = game.step.bind(game);
  game.step = (...args) => { const out = step(...args); bell.tick(); return out; };
  const u = F.spawn('zealot', 330, 60);
  F.run(300);
  api.fling(u, { dx: 1, dz: 0, dist: 14, apex: 7 });
  F.run(400);
  ok(u.y > GROUND + 2, 'thrown');
  bell.toll(u.x, u.z, 20, 9000, null, () => {});
  F.run(2500);
  ok(Math.abs(u.y - GROUND) < 0.3, 'it lands under the bell');
  F.clear();
  F.spawn('refectory', 330, 66, { yaw: Math.PI / 2 }).data.serveAt = Infinity;
  F.run(500);
  const crew = units.list().filter(g => g.motion?.kind === 'crew');
  ok(crew.length > 0, 'guards on the roof');
  bell.toll(330, 66, 20, 3000, null, () => {});
  F.run(1000);
  ok(crew.every(g => g.motion?.kind === 'crew'), 'they keep their posts');
}
{ // PROCESSION: nobody walks back to the lane from a cable, and a pulse stops the column's machines.
  const F = field(), { policy, units } = F;
  F.debug('x:litany_procession');
  F.run(200);
  const lane = [0, 1, 2, 3, 4].map(i => F.spawn('acolyte', 380, 56 + i * 2)), hung = F.spawn('acolyte', 300, 60);
  hung.y = GROUND + 12;
  hung.motion = { kind: 'rope', step(unit, dt) { unit.y = Math.max(GROUND, unit.y - 6 * dt); return unit.y <= GROUND; } };
  F.run(1500);
  const { columns } = policy.extras.module('litany').rules.procession;
  eq([columns[0]?.units.includes(hung), lane.every(u => columns[0]?.units.includes(u))], [false, true], 'the column is who came down the lane');
  F.run(2500);
  ok(hung.x < 312, 'the one from the cable stays in the field');
  lane[2].data._emp = { until: Infinity };
  lane[2].motion = null;
  F.run(200);
  eq(lane[2].motion, null, 'no marching under a pulse');
  eq(units.errors, 0, 'no unit errors');
}
{ // LOW GRAVITY holds on the kitchen's roof as on the ground: the client predicts the same jump there.
  const F = field(), { game, units } = F;
  const kitchen = F.spawn('refectory', 330, 66, { yaw: Math.PI / 2 });
  kitchen.data.serveAt = Infinity;
  for (const g of units.list()) if (g.type === 'acolyte') units.kill(g, { silent: true });
  const roof = () => deckToWorld(STRIDER_DECK, { ...kitchen, ...kitchen.lean }, 2, DECK.y + 0.4, -2, {}), w = roof();
  game.addClient('rider', 'rider');
  F.run(50);
  const p = game.entities.get('rider'), press = keys => { p.input = { ...(p.input ?? {}), keys, yaw: 0, pitch: 0, weapon: 0, seq: 1 }; };
  press({});
  Object.assign(p, { state: 'alive', hp: 100, x: w.x, y: w.y, z: w.z, vx: 0, vy: 0, vz: 0, takeDamage: () => false });
  F.run(800);
  const jump = () => { let top = 0, t = 0; press({ jump: true }); F.run(50); press({}); F.runUntil(() => { top = Math.max(top, p.y - roof().y + 0.4); return ++t > 5 && p.grounded; }, 6000); return top; };
  ok(p.deckRide, 'riding');
  const plain = jump();
  F.debug('x:litany_gravity');
  F.run(200);
  ok(p.deckRide && jump() > plain * 2, `a jump on the roof under LOW GRAVITY, without it ${plain.toFixed(1)} m`);
}
{ // LAST STAND: the module of a gun that fell comes back as free as it came.
  const F = field(), { policy } = F, { structures } = policy;
  policy.waves.phase = 'build';
  F.debug('x:encore_doctrine_laststand');
  policy.economy.supply = 5000;
  F.run(100);
  const place = structures.place('mgturret', { x: 300, y: GROUND, z: 60 }, 0, 'me');
  ok(place.ok, `a gun: ${place.reason}`);
  for (let i = 0; i < 400 && !place.structure.data.mod; i++) F.run(50);
  eq(place.structure.data.mod, 1, 'with its module');
  structures.upkeep.remember(place.structure);
  eq([...structures.upkeep.plans.values()].map(p => p.mod), [0], 'nobody pays for it later');
  policy.economy.supply = 5000;
  ok(structures.mount(place.structure, 2).ok, 'the other module, bought');
  structures.upkeep.remember(place.structure);
  eq([...structures.upkeep.plans.values()].map(p => p.mod), [2], 'that one is on the bill');
}
{ // Encore: every wave has a litany that suits it.
  const F = field(), { policy } = F, { waves } = policy;
  delete waves.step;
  waves.seed = 5 * 7919;
  F.debug('x:encore_wave_13');
  for (let wave = 14; wave <= 24; wave++) {
    for (let i = 0; i < 60 && !(waves.phase === 'build' && waves.wave === wave - 1); i++) {
      for (const u of policy.units.list()) policy.units.kill(u, { silent: true });
      waves.queue = []; waves.pods = [];
      F.run(50);
    }
    F.debug('skip');
    F.run(300);
    const id = policy.extras.get('litany').current(), { character } = encoreWave(waves.wave, waves.seed);
    eq([waves.wave, waves.phase, !!id, litanyDef(id)?.avoid.includes(character)], [wave, 'assault', true, false], `${id} on ${character}`);
  }
}
{ // The vote is over when the last one who had not voted leaves, and nobody votes by walking.
  const F = field(), { policy } = F;
  F.soldier('other', 202, 60);
  policy.waves.wave = 0; policy.waves.phase = 'build';
  policy.extras.module('encore').onWave(1, 'build');
  const vote = () => policy.extras.snapshot().x.encore.vote;
  const option = vote().options[0], left = () => (vote() ? vote().endsAt - policy.now : 0);
  policy.invasionAction(F.me, parseInvasionAction(`inv:x:encore:vote:${option}`));
  F.run(100);
  ok(left() > ENCORE.settleMs * 2, 'one is missing');
  const ids = policy.humanIds.bind(policy);
  policy.humanIds = () => ids().filter(id => String(id) !== 'other');
  F.run(100);
  ok(left() <= ENCORE.settleMs, 'and does not hold it up');
  const state = { phase: 'build', wave: 0, x: { encore: { vote: { kind: 'doctrine', options: ['glass', 'scrap', 'breaks', 'none'], endsAt: 0, votes: [] } } } };
  const codes = bindings => { const m = voteModel(state, { selfId: 'me', bindings }); return [...m.cards, m.none].map(c => c.code); };
  const keys = defaultKeybindings();
  eq(codes(keys), ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'], 'the arrows');
  const [walk] = Object.keys(keys).filter(id => keys[id].includes('KeyA'));
  eq(codes({ ...keys, [walk]: ['ArrowLeft'] }), ['Home', 'PageDown', 'End', 'PageUp'], 'unless somebody walks with them');
}
{ // Coming back does not refill the purse of a wave: two soldiers, and one of them leaves and returns three times.
  const F = field(), { game, policy } = F, overkill = policy.extras.get('overkill'), before = policy.economy.supply;
  for (let round = 0; round < 4; round++) {
    F.soldier('other', 202, 60);
    F.run(100);
    for (let i = 0; i < 30; i++) { for (const t of TRICKS) overkill.trick('other', t.id); F.run(17); }
    game.removeClient('other');
    F.run(100);
  }
  const paid = policy.economy.supply - before, { perWave } = OVERKILL.supply;
  ok(paid >= perWave * 0.9 && paid <= perWave * 2.1, `tricks pay, and not without end: ${paid}`);
}
console.log(`invasion x-seams: ${checks} checks passed`);
