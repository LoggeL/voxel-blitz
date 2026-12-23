// First-match tips for Conquest (docs/conquest.md, "Tips for the first matches"): the real ConquestHud and
// ConquestTips on a fake DOM, fed with the HUD fixtures and a clock of our own.
//
//   node tools/conquest-tips-test.mjs
import assert from 'node:assert/strict';
import { installFakeDom } from './lib/conquest-ui-dom.mjs';

const dom = installFakeDom({ width: 1440, height: 900 });
const { document } = dom;
const { ConquestHud } = await import('../public/js/ui/conquest-hud.js');
const { ConquestTips, MATCHES, TIPS_STORAGE_KEY } = await import('../public/js/ui/conquest/tips/index.js');
const { TIPS } = await import('../public/js/ui/conquest/tips/catalog.js');
const { TIP_RULES } = await import('../public/js/ui/conquest/tips/tracker.js');
const { displaySettings, setDisplaySetting } = await import('../public/js/ui/display-settings.js');
const { cameraPose, forwardFromAngles } = await import('../public/js/ui/conquest/projection.js');
const { conquestHudFixtures, fixtureMapMeta, FIXTURE_NOW } = await import('../public/js/capture/conquest-hud-fixtures.js');
const { KIT_IDS, KITS } = await import('../shared/conquest-contract.js');
const { encodeConquestFlag } = await import('../shared/conquest.js');
const { kitDeployable, kitGadget } = await import('../shared/conquest-kits.js');
const { resetKeybindings, setKeybinding } = await import('../public/js/keybindings.js');

const fixtures = conquestHudFixtures(), mapMeta = fixtureMapMeta();
const byId = id => structuredClone(fixtures.find(f => f.id === id) ?? assert.fail(`fixture ${id}`));
let now = 1000, checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (a, b, message) => { assert.deepEqual(a, b, message); checks++; };
const memory = (seed = {}) => { const map = new Map(Object.entries(seed)); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) }; };

/** A live HUD on fixture `f` with its tips; `run(ms)` lets time pass at 20 fps, `f` may be edited in between. */
function rig(f, { storage = memory(), visible = () => true } = {}) {
  const hud = new ConquestHud(document.body, { eventTarget: dom.window });
  const tips = ConquestTips.create(document.body, { mode: 'conquest', hud, visible, selfId: () => 'me', eventTarget: dom.window, storage, clock: () => now });
  const step = () => {
    hud.update({ match: f.match, mapMeta, self: f.self, players: f.players, vehicles: f.vehicles, camera: cameraPose(f.camera), nowMs: FIXTURE_NOW });
    tips.update({ camera: cameraPose(f.camera) });
  };
  const shown = () => (tips.root.hidden ? null : tips.root.dataset.tip);
  const run = ms => { const seen = []; for (const end = now + ms; now < end;) { now += 50; step(); if (shown() !== null && seen.at(-1) !== shown()) seen.push(shown()); } return seen; };
  const text = () => tips.text.textContent;
  const done = () => JSON.parse(storage.getItem(TIPS_STORAGE_KEY) ?? '{}').done ?? [];
  return { hud, tips, f, run, shown, text, done, storage, dispose() { tips.dispose(); hud.dispose(); } };
}
/** The player alone at a flag nobody is taking, no vehicle and no mate in need. */
function alone({ kitId = 'assault', flag = 'D', x = 60, id = 'neutralizing' } = {}) {
  const f = byId(id), at = mapMeta.conquest.flags.find(row => row.id === flag);
  Object.assign(f.self, { x: at.x + x, z: at.z });
  f.self.cq[0] = KIT_IDS.indexOf(kitId);
  f.players = [f.self];
  f.vehicles = [];
  f.match.conquest.flags = ['A', 'B', 'C', 'D', 'E'].map(flagId =>
    encodeConquestFlag({ id: flagId, control: flagId < 'C' ? 1 : flagId === 'C' ? 0 : -1, owner: flagId < 'C' ? 'alpha' : flagId === 'C' ? null : 'bravo', state: 'idle', alpha: 0, bravo: 0 }));
  return f;
}
const setFlag = (f, id, row) => { f.match.conquest.flags['ABCDE'.indexOf(id)] = encodeConquestFlag({ id, ...row }); };
const press = code => dom.window.dispatchEvent({ type: 'keydown', code, key: code, repeat: false, target: document.body });

// Every sentence is short and names the way to do it on each device.
for (const tip of TIPS) for (const device of ['keyboard', 'touch', 'pad']) {
  const parts = tip.text({ id: 'C', name: 'JEEP' }, device), words = parts.map(p => (typeof p === 'string' ? p : 'K')).join('');
  ok(words.length <= 120 && /^[A-Z].*[.]$/.test(words) && !/\s\s|undefined/.test(words), `${tip.id} on ${device}: ${words}`);
}
for (const [kitId, kit] of Object.entries(KITS)) for (let i = 0; i < Math.max(1, kit.gadgets?.length ?? 0); i++) {
  const gadget = kitDeployable(kitId, i) ?? kitGadget(kitId, i);
  if (gadget) ok(TIPS.some(tip => tip.id === `kit:${gadget}`), `${kitId} has a tip for ${gadget}`);
}

// A flag close by: said after the spawn has settled, gone the moment the player takes it, never again.
{
  const r = rig(alone());
  eq(r.run(TIP_RULES.settleMs - 200), [], 'nothing right after the spawn');
  eq(r.run(1000), ['flag']);
  ok(/^Flag D is close/.test(r.text()), r.text());
  Object.assign(r.f.self, { x: r.f.self.x - 58 });
  r.run(600);
  eq(r.shown(), 'flag', 'standing there is not taking it yet');
  setFlag(r.f, 'D', { control: -0.8, owner: 'bravo', state: 'neutralizing', alpha: 1, bravo: 0 });
  r.run(400);
  eq([r.shown(), r.done()], [null, ['flag']], 'taking the flag ends it');
  eq(r.run(40000), [], 'each tip comes once');
  r.dispose();
}

// One at a time with a pause between; the kit's gadget, then its use.
{
  const f = alone({ kitId: 'medic' });
  f.vehicles = [{ ...byId('capturing').vehicles.find(v => v.team === 'alpha'), id: 'j', type: 'jeep', x: f.self.x + 20, y: f.self.y, z: f.self.z, seatOccupants: {} }];
  const r = rig(f);
  r.run(4000);
  eq([r.shown(), r.text()], ['vehicle', 'JEEP close by. Press T next to it to get in.'], 'the vehicle first');
  ok(setKeybinding('interact', 'KeyP').ok);
  r.run(100);
  eq(r.text(), 'JEEP close by. Press P next to it to get in.', 'the key follows a rebind');
  resetKeybindings();
  eq(r.run(TIP_RULES.showMs + TIP_RULES.gapMs - 2000), ['vehicle'], 'it leaves by itself, then a pause');
  r.run(3000);
  eq(r.shown(), 'flag', 'then the next');
  r.run(TIP_RULES.showMs + TIP_RULES.gapMs);
  eq([r.shown(), r.text()], ['kit:medcrate', 'Press 3 to put down a medical crate. Mates next to it heal.']);
  document.documentElement.classList.add('vb-touch-mode');
  r.run(100);
  eq([r.text(), r.tips.close.hidden], ['Tap MED to put down a medical crate. Mates next to it heal.', false], 'touch names its button and offers a close button');
  document.documentElement.classList.remove('vb-touch-mode');
  r.tips.handleEvent({ kind: 'supply_crate', crate: 'medcrate', owner: 'me', state: 'refused' });
  r.run(100);
  eq(r.shown(), 'kit:medcrate', 'a refused crate is not placed');
  r.tips.handleEvent({ kind: 'supply_crate', crate: 'medcrate', owner: 'me', state: 'placed' });
  r.run(100);
  eq(r.shown(), null, 'placing it ends the tip');
  r.dispose();
}

// Under fire nothing shows; a tip cut short early comes back in the quiet.
{
  const f = byId('revive');
  const r = rig(f);
  r.run(4000);
  eq([r.shown(), r.text()], ['revive', 'MERCER is down close by. Hold T next to them to revive.']);
  r.tips.handleEvent({ kind: 'hit', attacker: 'en1', victim: 'me', dmg: 10 });
  r.run(50);
  eq([r.shown(), r.done()], [null, []], 'a hit clears the line');
  eq(r.run(TIP_RULES.calmMs - 200), [], 'and keeps it clear');
  ok(r.run(TIP_RULES.gapMs).includes('revive'), 'later it returns');
  r.tips.handleEvent({ kind: 'revive', id: 'dn1', by: 'me' });
  r.run(100);
  ok(r.done().includes('revive') && r.shown() !== 'revive', 'a revive ends it');
  r.dispose();
}

// The spot tip needs an enemy in plain sight: it must not give away one behind a wall.
{
  const f = alone();
  const c = f.camera, ahead = forwardFromAngles(c.yaw, c.pitch);
  f.players.push({ ...byId('neutralizing').players.find(p => p.id === 'en2'), x: c.x + ahead[0] * 40, y: c.y + ahead[1] * 40 - 1.2, z: c.z + ahead[2] * 40 });
  setFlag(f, 'D', { control: 1, owner: 'alpha', state: 'idle' });
  setFlag(f, 'E', { control: 1, owner: 'alpha', state: 'idle' });
  setFlag(f, 'C', { control: 1, owner: 'alpha', state: 'idle' });
  let seen = false;
  const r = rig(f, { visible: () => seen });
  eq(r.run(6000), [], 'behind cover: silence');
  seen = true;
  eq(r.run(500), ['spot']);
  ok(/Press Y /.test(r.text()));
  r.tips.handleEvent({ kind: 'spot', by: 'me', ids: ['en2'] });
  r.run(100);
  eq([r.shown(), r.done()], [null, ['spot']]);
  r.dispose();
}

// Tickets: Conquest only. In Breakthrough and Invasion that sentence would be wrong; Invasion gets no tip at all.
{
  const low = () => { const f = alone(); f.match.conquest.tickets = { alpha: 60, bravo: 200 }; f.self.x -= 400; f.self.z += 300; return f; };
  const r = rig(low());
  eq(r.run(5000), ['tickets']);
  r.dispose();
  const bt = rig(low());
  bt.run(100);
  const real = bt.hud._ingest.bind(bt.hud);
  const ingest = extra => { bt.hud._ingest = a => { const live = real(a); Object.assign(bt.hud.cq, extra); return live; }; bt.hud._render = () => {}; };
  ingest({ breakthrough: { attackers: 'alpha', sector: 0, sectors: [['A', 'B'], ['C'], ['D', 'E']] } });
  eq(bt.run(8000), [], 'Breakthrough');
  ingest({ breakthrough: null, invasion: { lines: [], front: 1 } });
  Object.assign(bt.f, alone());
  eq(bt.run(8000), [], 'Invasion');
  press('KeyO');
  eq(displaySettings().conquestTips, true, 'where the key belongs to the field manual');
  bt.dispose();
}

// The deploy screen: spawn on the squad, in its own header.
{
  const f = byId('capturing');
  Object.assign(f.self, { state: 'dead', hp: 0, respawnAt: FIXTURE_NOW + 3000 });
  const r = rig(f);
  eq(r.run(500), ['squad']);
  ok(r.tips.root.parentNode === r.hud.deploy.killer.parentNode, 'the line stands in the deploy header');
  r.hud.deploy.selection.spawn = 'squad:sq1';
  r.run(400);
  eq([r.shown(), r.done()], [null, ['squad']], 'picking a mate ends it');
  r.dispose();
}

// O hides them, O brings them back from the start; so does the setting. They retire after a few matches.
{
  const storage = memory(), r = rig(alone(), { storage });
  r.run(4000);
  press('KeyO');
  r.run(100);
  eq([displaySettings().conquestTips, r.text()], [false, 'Tips hidden. Press O to bring them back.']);
  eq(r.run(30000), [''], 'off means off');
  press('KeyO');
  r.run(100);
  eq([displaySettings().conquestTips, r.text(), r.done()], [true, 'Tips are on.', []]);
  ok(r.run(8000).includes('flag'), 'and they start over');
  ok(setKeybinding('reload', 'KeyO').ok);
  press('KeyO');
  eq(displaySettings().conquestTips, true, 'an action bound to O keeps the key');
  resetKeybindings();
  for (let i = 1; i <= MATCHES; i++) {
    r.f.match.phase = 'live';
    r.run(62000);
    eq(JSON.parse(storage.getItem(TIPS_STORAGE_KEY)).matches, i, 'a minute alive counts the match, once');
    r.f.match.phase = 'post';
    r.run(300);
    eq(r.shown(), null, 'no tip over the result');
  }
  eq(displaySettings().conquestTips, false, 'retired');
  r.dispose();
  setDisplaySetting('conquestTips', true);
  const again = rig(alone(), { storage });
  eq(again.run(4000), ['flag'], 'switched on in the menu, the next match has them again');
  again.dispose();
  const blocked = rig(alone(), { storage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } } });
  eq(blocked.run(4000), ['flag'], 'blocked storage only forgets');
  blocked.dispose();
  ok(!document.querySelector('.vb-cq-tips'), 'leaving the match removes the line');
}
console.log(`conquest tips: ${checks} checks ok`);
process.exit(0);
