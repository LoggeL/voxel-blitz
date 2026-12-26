import assert from 'node:assert/strict';
import { CAREER_CATALOG, careerView, defaultCosmeticLoadout, reconcileCareerUnlocks, xpForLevel } from '../shared/career.js';
import { ProgressionTree, ArmoryScreen, progressionActionState, unlockSummary } from '../public/js/ui/progression.js';
import { careerRequest, careerSaveAttachments } from '../public/js/ui/career-store.js';
import { COSMETIC_AUDIO, COSMETIC_PREVIEW_GAIN, CosmeticAudition, cosmeticArtwork, cosmeticVolume } from '../public/js/ui/cosmetic-preview.js';
import { sliderToGain } from '../public/js/audio/volume-curve.js';

const profile = (extra = {}) => careerView({
  xp: 19600, kills: 250, pvpKills: 250, wins: 0, matches: 10,
  owned: ['amber', 'rookie'], equipped: { theme: 'amber', title: 'rookie', ...defaultCosmeticLoadout() },
  mastery: { rifle: { kills: 250, headshots: 20 } }, ...extra,
});
const rifle = CAREER_CATALOG.find(item => item.id === 'rifle-overdrive');
const lowMastery = profile({ mastery: { rifle: { kills: 249 } } });
assert.equal(progressionActionState(lowMastery, rifle).disabled, true, 'level alone cannot equip a mastery reward');
assert.equal(progressionActionState(profile({ xp: xpForLevel(rifle.level) - 1 }), rifle).disabled, true, 'mastery alone cannot bypass career level');
assert.equal(progressionActionState(profile({ xp: xpForLevel(rifle.level) - 1 }), rifle).label, 'UNLOCK VERTICAL FOREGRIP FIRST');
const almost = profile({ xp: xpForLevel(18) - 1 });
reconcileCareerUnlocks(almost);
assert.equal(progressionActionState(almost, CAREER_CATALOG.find(item => item.id === 'optic-scope4')).label, 'LEVEL 18 · 1 XP TO GO');
const grinding = profile({ mastery: { rifle: { kills: 249 } } });
reconcileCareerUnlocks(grinding);
assert.equal(progressionActionState(grinding, rifle).label, 'RAPTOR MASTERY · SPECIALIST · 249 / 250');
assert.equal(ArmoryScreen, ProgressionTree, 'ArmoryScreen aliases ProgressionTree');
const unlocked = profile();
reconcileCareerUnlocks(unlocked);
assert.equal(progressionActionState(unlocked, rifle).disabled, false, 'a completed node equips at no cost');
assert.equal(progressionActionState(unlocked, rifle).label, 'EQUIP');
unlocked.equipped.weaponSkins.rifle = rifle.id;
assert.equal(progressionActionState(unlocked, rifle).equipped, true, 'weapon skins use their weapon-specific slot');
assert.equal(progressionActionState(unlocked, CAREER_CATALOG.find(item => item.id === 'arctic')).disabled, false, 'HUD themes open by level like every other node');
assert.doesNotMatch(progressionActionState(unlocked, CAREER_CATALOG.find(item => item.id === 'arctic')).label, /credit/i, 'no label mentions a currency');
for (const level of [1, 12, 40, 100]) {
  for (const item of CAREER_CATALOG) {
    const state = progressionActionState(profile({ xp: xpForLevel(level) }), item);
    assert.doesNotMatch(state.label, /credit|buy|purchase|price|shop/i, `${item.id} action label at level ${level}`);
    if (!state.owned || state.locked) assert.equal(state.label, unlockSummary(state, item));
  }
}
assert.equal(progressionActionState(unlocked, CAREER_CATALOG.find(item => item.id === 'optic-reflex')).label, 'FIT ON WEAPON', 'attachments fit on the WEAPONS tab');
assert.equal(progressionActionState(unlocked, CAREER_CATALOG.find(item => item.id === 'optic-reflex')).disabled, true);

const saved = Object.fromEntries(['fetch', 'window', 'localStorage', 'Audio', 'document'].map(name => [name, globalThis[name]]));
const events = [];
globalThis.window = { dispatchEvent(event) { events.push(event); } };
const result = payload => ({ ok: true, json: async () => payload });
try {
  let sent;
  globalThis.fetch = async (url, options) => { sent = { url, options }; return result(unlocked); };
  const shop = { requestVersion: 0, profile: null, render() {} };
  await ProgressionTree.prototype.request.call(shop, 'standard', true, { slot: 'weaponSkin', weapon: 'rifle' });
  assert.equal(sent.url, '/api/career/equip');
  assert.equal(sent.options.credentials, 'same-origin');
  assert.equal(sent.options.headers['X-VB-Career'], '1');
  assert.deepEqual(JSON.parse(sent.options.body), { item: 'standard', equipOnly: true, slot: 'weaponSkin', weapon: 'rifle' });
  assert.equal(events.at(-1).type, 'vb-career-change');
  assert.equal(events.at(-1).detail, unlocked, 'accepted authority reaches runtime');

  const pending = [];
  globalThis.fetch = () => new Promise(resolve => pending.push(resolve));
  const older = ProgressionTree.prototype.request.call(shop);
  const newest = ProgressionTree.prototype.request.call(shop, 'rifle-overdrive', true);
  pending[1](result(unlocked)); await newest;
  const acceptedEvents = events.length;
  pending[0](result(lowMastery));
  assert.equal(await older, null);
  assert.equal(shop.profile, unlocked);
  assert.equal(events.length, acceptedEvents, 'stale profile never emits a cosmetic change');
  const beforeLogout = ProgressionTree.prototype.request.call(shop);
  shop.requestVersion++;
  shop.profile = null;
  pending[2](result(unlocked));
  assert.equal(await beforeLogout, null);
  assert.equal(shop.profile, null, 'identity changes invalidate in-flight profile requests');
  assert.equal(events.length, acceptedEvents);
  const failed = ProgressionTree.prototype.request.call(shop);
  pending[3]({ ok: false, json: async () => ({ error: 'Not earned' }) });
  await assert.rejects(failed, /Not earned/);
  assert.equal(events.length, acceptedEvents, 'rejected equip never changes runtime cosmetics');
  const changed = { ...shop, accounts: { user: { id: 'old' }, async refresh() { this.user = { id: 'new' }; } } };
  await assert.rejects(ProgressionTree.prototype.request.call(changed, rifle.id), /session changed/);
  assert.equal(pending.length, 4, 'account switch is detected before an equip POST');

  // saveAttachments: same header, identity and latest-wins discipline as equip.
  globalThis.fetch = async (url, options) => { sent = { url, options }; return result(unlocked); };
  const bench = { requestVersion: 0, profile: null, render() { this.rendered = (this.rendered || 0) + 1; } };
  const setup = { optic: 'reflex', grip: 'standard', counter: 'standard' };
  assert.equal(await ProgressionTree.prototype.saveAttachments.call(bench, 'rifle', setup), unlocked);
  assert.equal(sent.url, '/api/career/attachments');
  assert.equal(sent.options.method, 'POST');
  assert.equal(sent.options.credentials, 'same-origin');
  assert.equal(sent.options.headers['X-VB-Career'], '1');
  assert.equal(sent.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(sent.options.body), { weapon: 'rifle', attachments: setup });
  assert.equal(bench.profile, unlocked);
  assert.equal(bench.rendered, 1);
  assert.equal(events.at(-1).detail, unlocked, 'a saved setup reaches runtime');
  const queued = [];
  globalThis.fetch = () => new Promise(resolve => queued.push(resolve));
  const staleSave = careerSaveAttachments(bench, 'rifle', setup);
  await Promise.resolve();
  const poll = careerRequest(bench);
  queued[1](result(lowMastery)); await poll;
  const settled = events.length;
  queued[0](result(unlocked));
  assert.equal(await staleSave, null, 'a save answered after a newer request is stale');
  assert.equal(bench.profile, lowMastery);
  assert.equal(events.length, settled, 'a stale save never emits a cosmetic change');
  const rejected = careerSaveAttachments(bench, 'rifle', setup);
  await Promise.resolve();
  queued[2]({ ok: false, json: async () => ({ error: 'Unlock this part first' }) });
  await assert.rejects(rejected, /Unlock this part first/);
  assert.equal(events.length, settled, 'a rejected save never changes runtime cosmetics');
  const switched = { ...bench, accounts: { user: { id: 'old' }, async refresh() { this.user = { id: 'new' }; } } };
  await assert.rejects(careerSaveAttachments(switched, 'rifle', setup), /session changed/);
  assert.equal(queued.length, 3, 'account switch is detected before an attachment POST');
  const closed = { ...bench, disposed: true };
  const late = careerSaveAttachments(closed, 'rifle', setup);
  await Promise.resolve();
  queued[3](result(unlocked));
  assert.equal(await late, null, 'a disposed armory ignores late answers');
  // The ProgressionTree method delegates to the store with the same body.
  let delegated;
  globalThis.fetch = async (url, options) => { delegated = JSON.parse(options.body); return result(unlocked); };
  await ProgressionTree.prototype.request.call({ requestVersion: 0, render() {} }, 'arctic', true);
  assert.deepEqual(delegated, { item: 'arctic', equipOnly: true });

  const storage = new Map();
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null };
  assert.equal(cosmeticVolume('death'), COSMETIC_AUDIO.death.defaultVolume);
  storage.set('vb-cosmetic-kill-volume', '0');
  assert.equal(cosmeticVolume('kill'), 0, 'explicit mute survives reload');
  storage.set('vb-cosmetic-victory-volume', 'NaN');
  assert.equal(cosmeticVolume('victory'), COSMETIC_AUDIO.victory.defaultVolume, 'invalid stored volume uses its default');
  storage.set('vb-cosmetic-kill-volume', '2');
  assert.equal(cosmeticVolume('kill'), 1);

  const audioInstances = [];
  globalThis.Audio = class {
    constructor(src) { this.src = src; this.currentTime = 0; this.events = {}; audioInstances.push(this); }
    addEventListener(name, handler) { this.events[name] = handler; }
    play() { return new Promise((resolve, reject) => { this.resolve = resolve; this.reject = reject; }); }
    pause() { this.paused = true; }
  };
  const audition = new CosmeticAudition();
  const kit = CAREER_CATALOG.find(item => item.id === 'arcade');
  const firstPlay = audition.play(kit, 'kill');
  assert.equal(audioInstances[0].src, '/assets/audio/cosmetics/arcade/kill.ogg');
  const secondPlay = audition.play(kit, 'death');
  assert.equal(audioInstances[0].paused, true, 'switching cues stops the previous cue immediately');
  audioInstances[0].reject(new Error('interrupted'));
  await firstPlay;
  assert.equal(audition.active, 'arcade:death', 'a canceled play promise cannot clear the new cue');
  audioInstances[1].resolve(); await secondPlay;
  assert.ok(Math.abs(audioInstances[1].volume - sliderToGain(COSMETIC_AUDIO.death.defaultVolume) * COSMETIC_PREVIEW_GAIN) < 1e-9,
    'preview uses that cue volume along the perceptual curve');
  await audition.play(kit, 'death');
  assert.equal(audition.active, null, 'clicking the current preview toggles it off');
  assert.equal(audioInstances.length, 2);
  const thirdPlay = audition.play(kit, 'victory');
  audition.stop();
  audioInstances[2].reject(new Error('dialog closed'));
  await thirdPlay;
  assert.equal(audition.active, null, 'dialog close cancels even pending playback');

  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.style = { setProperty() {} }; this.events = {}; }
    append(child) { this.children.push(child); }
    setAttribute() {}
    addEventListener(name, handler) { this.events[name] = handler; }
  }
  globalThis.document = { createElement: tag => new Element(tag) };
  const container = new Element('div');
  const preview = cosmeticArtwork(container, rifle);
  assert.equal(preview.className, 'vb-cosmetic-reward-art');
  assert.equal(preview.children[0].src, '/assets/cosmetics/rifle-overdrive.webp');
  preview.children[0].events.error();
  assert.equal(preview.children[0].hidden, true);
  assert.match(preview.children[1].textContent, /preview unavailable/);
  assert.equal(preview.style.backgroundPosition, undefined, 'missing new artwork never maps onto the legacy atlas');
  const veteran = cosmeticArtwork(container, CAREER_CATALOG.find(item => item.id === 'veteran'));
  assert.equal(veteran.style.backgroundPosition, '100% 100%', 'legacy atlas artwork remains attached to its original ID');
  console.log('Progression UI: dual unlock gates, free equip, per-weapon reset, attachment saves, session authority, stale response isolation, volume persistence and non-overlapping audio previews passed.');
} finally {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
}
