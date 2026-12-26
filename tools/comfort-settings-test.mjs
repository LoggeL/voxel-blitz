#!/usr/bin/env node
/** HUD size, the colours of the two sides and the volume per kind of sound: storage, limits, colours, audio routing. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakeDom, fire } from './lib/fake-dom.mjs';
import { VISIONS, colorDistance, contrast } from './lib/color-vision.mjs';

const page = installFakeDom({ width: 1440 });
page.window.innerHeight = 900;
globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
const css = name => readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
const storage = (initial = {}) => {
  const items = new Map(Object.entries(initial));
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) };
};
const broken = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };

// ---------------------------------------------------------------- HUD size
const { HUD_ROOM, HUD_SIZE, HUD_SIZE_KEY, HudSize, hudPx, hudSize, hudSizeLimit, hudSizeStep } = await import('../public/js/ui/hud-scale.js');
assert.deepEqual([80, 130, 100], [HUD_SIZE.min, HUD_SIZE.max, HUD_SIZE.standard]);
assert.deepEqual([null, '', 'x', 12, 400, 113, '95'].map(hudSizeStep), [100, 100, 100, 80, 130, 115, 95]);
for (const [w, h] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080], [3840, 2160]]) {
  const limit = hudSizeLimit(w, h);
  assert.ok(limit > 100 && limit <= HUD_SIZE.max, `${w}x${h} can enlarge, up to ${limit}`);
  assert.ok(w / limit * 100 >= HUD_ROOM.width && h / limit * 100 >= HUD_ROOM.height, `${w}x${h} at ${limit}% keeps the room the HUD needs`);
}
assert.equal(hudSizeLimit(1280, 720), 115);
for (const [w, h] of [[390, 844], [844, 390], [1024, 600], [0, 0]]) assert.equal(hudSizeLimit(w, h), 100);
const root = page.document.documentElement;
{
  const saved = storage({ [HUD_SIZE_KEY]: '130' }), scales = [];
  const size = new HudSize(saved);
  size.subscribe(scale => scales.push(scale));
  assert.equal(size.value, 130);
  assert.equal(size.scale, size.limit / 100, 'the window limits what is applied, not what is saved');
  assert.equal(root.style.getPropertyValue('--hud-scale'), String(size.scale));
  assert.ok(root.classList.contains('vb-hud-large'));
  size.set(81);
  assert.ok(!root.classList.contains('vb-hud-large'));
  assert.deepEqual([size.value, size.scale, saved.getItem(HUD_SIZE_KEY)], [80, 0.8, '80']);
  size.set(100);
  assert.equal(root.style.getPropertyValue('--hud-scale'), '', 'at 100 percent the page is as it ships');
  assert.deepEqual(scales, [0.8, 1]);
  root.classList.add('vb-touch-mode');
  size.set(80);
  assert.equal(size.scale, 1, 'the touch layout keeps its size');
  root.classList.remove('vb-touch-mode');
  size.apply();
  assert.equal(size.scale, 0.8);
  size.set(100);
  const lost = new HudSize(broken);
  lost.set(90);
  assert.equal(lost.scale, 0.9, 'works without storage');
  lost.set(100);
}
hudSize.set(80);
assert.equal(hudPx(80), 100);
hudSize.set(100);
{
  const sheet = css('styles/hud-scale.css').replace(/\/\*[^]*?\*\//g, '').split('zoom:')[0];
  for (const id of ['match-header', 'vitals-dock', 'ammo', 'killfeed']) assert.match(sheet, new RegExp(`#${id}\\b`));
  for (const part of ['crosshair', 'hitmarker', 'scope', 'marker', 'world', 'reticle', 'damage-direction', 'touch', 'bigmap', 'deploy']) {
    assert.doesNotMatch(sheet, new RegExp(part), `${part} keeps its size`);
  }
  assert.match(css('styles/css-bundles.json'), /styles\/hud-scale\.css/);
}

// ---------------------------------------------------------------- colours of the two sides
const colors = await import('../public/js/ui/team-colors.js');
const { TEAM_COLOR_PAIRS, TEAM_COLORS_KEY, setTeamColors, teamColorPair, teamMain, teamPalette, teamTone } = colors;
const PANEL = '#0b1319', visions = Object.keys(VISIONS), [standard, ...others] = TEAM_COLOR_PAIRS;
assert.ok(Math.abs(colorDistance('#000000', '#ffffff') - 100) < 0.1);
assert.ok(colorDistance('#ff0000', '#8f7000', 'deuteranopia') < colorDistance('#ff0000', '#8f7000') / 2, 'the simulation confuses red and olive');
assert.deepEqual(others.map(pair => pair.suits).sort(), ['deuteranopia', 'protanopia', 'tritanopia']);
const apart = (pair, vision) => colorDistance(pair.own, pair.enemy, vision);
for (const vision of visions) assert.ok(apart(standard, vision) >= 24, `the standard pair stays apart with ${vision}`);
for (const pair of others) {
  assert.ok(apart(pair, pair.suits) >= 35, `${pair.id}: ${apart(pair, pair.suits).toFixed(0)} apart with ${pair.suits}`);
  assert.ok(apart(pair, pair.suits) >= 1.25 * apart(standard, pair.suits), `${pair.id} is clearer than the standard pair with ${pair.suits}`);
}
for (const pair of TEAM_COLOR_PAIRS) for (const vision of visions) {
  assert.ok(apart(pair, vision) >= 16, `${pair.id} never merges (${vision})`);
  // 4.5 is WCAG's floor for small text, 3 its floor for marks and large text.
  const floor = vision === 'normal' || !pair.suits || vision === pair.suits ? 4.5 : 3;
  for (const side of [pair.own, pair.enemy]) {
    assert.ok(contrast(side, PANEL, vision) >= floor, `${pair.id} ${side} reads on the panel with ${vision}`);
  }
}

// The shipped pair changes nothing; another one keeps each tone's place between dark and light.
assert.equal(teamColorPair(), standard);
const live = teamPalette({ own: '#4cc3ff', enemy: 0xff8a3d, neutral: '#cfd8dc' }, { own: 'own', enemy: 'enemy' });
assert.deepEqual({ ...live }, { own: '#4cc3ff', enemy: 0xff8a3d, neutral: '#cfd8dc' });
assert.equal(teamMain('enemy', '#ff5a4a'), '#ff5a4a');
const heard = [], off = colors.onTeamColors(pair => heard.push(pair.id));
for (const pair of others) {
  setTeamColors(pair.id);
  assert.deepEqual({ ...live }, { own: pair.own, enemy: Number.parseInt(pair.enemy.slice(1), 16), neutral: '#cfd8dc' });
  assert.equal(root.style.getPropertyValue('--side-enemy'), pair.enemy);
  assert.equal(teamMain('enemy', '#ff5a4a'), pair.enemy);
  for (const side of ['own', 'enemy']) {
    const dim = teamTone(side, side === 'own' ? '#0e3a52' : '#55260a');
    assert.ok(contrast(dim, '#000000') < 3.2 && contrast(pair[side], dim) >= 3, `${pair.id}: the dim ${side} tone stays a dark ground`);
  }
}
assert.equal(page.store.get(TEAM_COLORS_KEY), others.at(-1).id);
setTeamColors('no such pair');
assert.equal(teamColorPair(), standard);
assert.equal(root.style.getPropertyValue('--side-own'), '');
assert.deepEqual(heard, [...others.map(pair => pair.id), standard.id]);
off();
for (const sheet of ['style.css', 'styles/menu-base.css']) {
  assert.match(css(sheet), new RegExp(`--side-own:\\s+${standard.own};`));
  assert.match(css(sheet), new RegExp(`--side-enemy:\\s+${standard.enemy};`));
}

// ---------------------------------------------------------------- volume per kind of sound
const { SOUND_CHANNELS, SoundMixPreference, channelBus, soundMix } = await import('../public/js/audio/sound-mix.js');
const { sliderToGain } = await import('../public/js/audio/volume-curve.js');
{
  const saved = storage({ 'vb-volume-vehicles': '37', 'vb-volume-voice': 'loud', 'vb-volume-ambience': '900' });
  const mix = new SoundMixPreference(saved), levels = {};
  assert.deepEqual(SOUND_CHANNELS.map(({ id }) => mix.get(id)), [100, 37, 100]);
  mix.subscribe((id, level) => { levels[id] = level; });
  assert.deepEqual(levels, { voice: 1, vehicles: 0.37, ambience: 1 });
  mix.set('voice', -5); mix.set('vehicles', 'x'); mix.set('unknown', 5);
  assert.deepEqual([levels.voice, levels.vehicles, saved.getItem('vb-volume-voice'), saved.getItem('vb-volume-unknown')], [0, 0.37, '0', null]);
  assert.equal(new SoundMixPreference(broken).set('voice', 20), 20, 'works without storage');
}
class Param {
  constructor(value = 0) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
  cancelScheduledValues() {}
}
const node = kind => new Proxy({ kind, to: [], connect(target) { this.to.push(target); return target; }, disconnect() { this.to.length = 0; }, start() {}, stop() {} },
  { get: (own, key) => (key in own || typeof key === 'symbol' ? own[key] : (own[key] = new Param(key === 'gain' ? 1 : 0))) });
class FakeAudioContext {
  constructor() {
    Object.assign(this, { state: 'running', currentTime: 0, sampleRate: 100, destination: node('destination'), made: [] });
    for (const kind of ['Gain', 'BiquadFilter', 'Delay', 'WaveShaper', 'DynamicsCompressor', 'BufferSource', 'StereoPanner']) {
      this[`create${kind}`] = () => { const made = node(kind); this.made.push(made); return made; };
    }
  }
  createBuffer(channels, length) { const data = new Float32Array(length); return { duration: 1, getChannelData: () => data }; }
  addEventListener() {} removeEventListener() {}
}
page.window.AudioContext = FakeAudioContext;
const { sfx } = await import('../public/js/audio/sfx.js');
const { engine } = sfx.objectiveAudio();
soundMix.set('vehicles', 40);
assert.equal(engine.ensure(), true);
const shared = engine.ctx.made.length;
assert.equal(engine.ctx.made.some(made => made.to.includes(engine.bus) && made.kind === 'Gain' && made.gain.value === sliderToGain(0.4)), false,
  'the shared graph is built without the kinds');
for (const { id } of SOUND_CHANNELS) {
  const channel = channelBus(engine, id);
  assert.notEqual(channel, engine.bus);
  assert.equal(channel, engine.channel(id), 'one gain per kind');
  assert.deepEqual(channel.to, [engine.bus], `${id} runs into the master bus, so SOUND EFFECTS still rules it`);
  assert.ok(Math.abs(channel.gain.value - (id === 'vehicles' ? sliderToGain(0.4) : 1)) < 1e-9);
}
assert.equal(engine.ctx.made.length, shared + SOUND_CHANNELS.length);
soundMix.set('vehicles', 100);
soundMix.set('voice', 25);
assert.deepEqual(SOUND_CHANNELS.map(({ id }) => engine.channel(id).gain.value), [sliderToGain(0.25), 1, 1], 'a change is heard at once along the perceptual curve');
assert.notEqual(engine.musicDestination, engine.bus, 'music keeps its own way past the bus');
assert.equal(channelBus({ bus: 'plain' }, 'voice'), 'plain');
{
  const { AnnouncerVoice } = await import('../public/js/audio/announcer.js');
  let flush;
  const speaker = new AnnouncerVoice(engine, () => ({ duration: 1 }), { schedule(fn) { flush = fn; return 1; } });
  speaker.play('doublekill'); flush();
  const heardAt = engine.ctx.made.find(made => made.to.includes(engine.channel('voice')));
  assert.ok(heardAt, 'the announcer speaks through its own volume');
  speaker.stop();
}
soundMix.set('voice', 100);

// ---------------------------------------------------------------- the panel: main menu and match
const { SettingsController } = await import('../public/js/ui/settings-panel.js');
const menu = page.document.createElement('div');
menu.id = 'menu';
page.document.body.appendChild(menu);
let resumed = 0;
const applied = [], settings = new SettingsController();
const byId = id => page.document.getElementById(id);
const input = (id, value, type = 'input') => { byId(id).value = value; fire(byId(id), type); };
{
  const match = new SettingsController();
  match.openSettings();
  assert.ok(!menu.hasAttribute('inert'), 'the pause menu leaves the main menu alone');
  match.closeSettings();
  assert.ok(!menu.hasAttribute('inert'), 'and quitting a match returns to a menu that answers');
  byId('settings-overlay').remove();
}
settings.openFromMenu({ apply: next => applied.push(next.volume), device: { touch: false } });
assert.equal(settings.isOpen, true);
assert.equal(byId('settings-overlay').dataset.from, 'menu');
assert.equal(byId('settings-resume-btn').textContent, 'BACK');
assert.ok(menu.hasAttribute('inert'), 'the menu below is out of reach');
const sizeRow = settings.comfort.size.row;
settings.setDeviceInfo({ touch: true });
assert.equal(sizeRow.getAttribute('aria-hidden'), 'true', 'no size row on touch, where it has no effect');
settings.setDeviceInfo({ touch: false });
assert.equal(sizeRow.getAttribute('aria-hidden'), 'false');
input('settings-hud-size', '130');
assert.equal(hudSize.value, 130);
assert.equal(byId('settings-hud-size-val').textContent, `130% · ${hudSize.limit}% FITS HERE`);
input('settings-hud-size', '90');
assert.equal(root.style.getPropertyValue('--hud-scale'), '0.9');
input('settings-team-colors', 'red', 'change');
assert.equal(teamColorPair().id, 'red');
input('settings-vol-ambience', '30');
assert.ok(Math.abs(engine.channel('ambience').gain.value - sliderToGain(0.3)) < 1e-9);
assert.equal(byId('settings-vol-ambience').getAttribute('aria-valuetext'), '30 percent');
input('settings-vol-slider', '0.5');
assert.deepEqual(applied, [0.5], 'the session hears what the menu changes');
settings._settingsOnResume = () => { resumed++; };
settings.resume();
assert.deepEqual([settings.isOpen, resumed, menu.hasAttribute('inert')], [false, 0, false], 'BACK leaves no match to resume');
settings.openSettings();
assert.deepEqual([byId('settings-overlay').dataset.from, byId('settings-resume-btn').textContent], ['match', 'RESUME']);
assert.equal(byId('settings-hud-size').value, '90', 'the same values in the pause menu');

// ---------------------------------------------------------------- controller
{
  const { PadFocus } = await import('../public/js/ui/pad-focus.js');
  let at = 0, closed = 0;
  const pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
  const focus = new PadFocus(byId('settings-overlay'), () => { closed++; }, { now: () => at, frame() {}, pads: () => [null, pad] });
  const press = (index, ms = 30) => { pad.buttons[index].pressed = true; focus.poll(); at += ms; focus.poll(); pad.buttons[index].pressed = false; focus.poll(); };
  focus.start();
  pad.buttons[9].pressed = true; focus.poll(); at += 900; focus.poll(); pad.buttons[9].pressed = false; focus.poll();
  assert.equal(closed, 0, 'the press that opened the panel does not close it');
  byId('settings-hud-size').focus();
  press(15);
  assert.equal(hudSize.value, 95, 'right on a slider');
  byId('settings-team-colors').value = 'red';
  byId('settings-team-colors').focus();
  press(14);
  assert.equal(teamColorPair().id, 'amber', 'left on a choice');
  press(1);
  assert.equal(closed, 1);
}
settings.dispose();
page.restore();
console.log('Comfort settings: HUD size limits, colour pairs in four kinds of vision, sound channels, panel and controller passed.');
