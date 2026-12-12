import assert from 'node:assert/strict';
import { sfx } from '../public/js/audio/sfx.js';
import { BUILTIN_SAMPLE_MANIFEST } from '../public/js/audio/samples.js';
import { WEAPONS } from '../shared/combatmath.js';

class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName;
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.textContent = '';
    this.value = '0.5';
    this.dataset = {};
  }
  addEventListener(type, fn) {
    const callbacks = this.listeners.get(type) || [];
    callbacks.push(fn);
    this.listeners.set(type, callbacks);
  }
  async dispatch(type, event = {}) {
    await Promise.all((this.listeners.get(type) || []).map((fn) => fn({
      target: this, preventDefault() {}, ...event,
    })));
  }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  setPointerCapture() {}
  pause() { this.paused = true; }
  getContext() { return { beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {} }; }
}

const elements = [];
const ids = new Map();
const document = new Element();
document.getElementById = (id) => {
  if (!ids.has(id)) { const element = new Element(); element.id = id; ids.set(id, element); }
  return ids.get(id);
};
document.createElement = (tag) => { const element = new Element(tag); elements.push(element); return element; };
document.querySelectorAll = (selector) => elements.filter((element) =>
  selector === '[aria-pressed]' ? element.attributes.has('aria-pressed') : element.tagName === selector);
document.documentElement = new Element();
const timers = new Map();
const delays = new Map();
const calls = [];
const reports = [];
let brakes = 0;
let timerId = 0;
let finishLoading;
const loadPromise = new Promise((resolve) => { finishLoading = resolve; });
const previousSfx = { ...sfx };
const globals = {
  document,
  window: new Element(),
  OfflineAudioContext: class {
    async decodeAudioData() {
      return { getChannelData: () => new Float32Array([0, 0.2, -0.1, 0]), duration: 0.5, sampleRate: 48000 };
    }
  },
  fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }),
  setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, fn); delays.set(id, delay); return id; },
  clearTimeout: (id) => timers.delete(id),
};
const savedGlobals = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
Object.assign(sfx, {
  unlock: async () => true,
  loadSamples: () => loadPromise,
  setMasterVolume() {}, setListener() {}, minigunMotor() {},
  weaponCharge: (level, active) => { if (!active) brakes++; },
  quarryGrab: block => calls.push(`grab:${block}`),
  quarryImpact: block => calls.push(`impact:${block}`),
  painMoan: (level) => calls.push(`moan:${level}`),
  stopPainMoans: () => calls.push('stop-moans'),
  grenadePin: () => calls.push('pin'),
  hitmark: (headshot) => calls.push(`hit:${headshot}`),
  killConfirm: (headshot) => calls.push(`kill:${headshot}`),
  fire: (weapon, options) => { calls.push(weapon); reports.push({ weapon, options }); },
  draw: weapon => calls.push('draw:' + weapon),
  dryFire: weapon => calls.push('dry:' + weapon),
  reloadClick: (step, weapon) => calls.push(`reload:${weapon}:${step}`),
  mine: (type, broken) => calls.push(`mine:${type}:${broken}`),
  meleeHit: ({ kind, local }) => calls.push(`melee:${kind}:${local}`),
  stopFlame: () => calls.push('fade'),
  stopFlames: () => { throw new Error('Preview release must fade, not dispose the flame graph.'); },
});
const findButton = (label) => elements.find((element) => element.tagName === 'button' && element.textContent === label);

try {
  await import('../public/js/capture/audio-preview.js');
  const pin = findButton('Pull pin');
  const pending = pin.dispatch('click');
  await Promise.resolve();
  await document.getElementById('stop-loops').dispatch('click');
  finishLoading({ loaded: Object.keys(BUILTIN_SAMPLE_MANIFEST).length, failed: 0 });
  await pending;
  assert.ok(!calls.includes('pin'), 'Stop during loading cancels the pending runtime cue');
  assert.equal(document.getElementById('status').textContent, 'Loops stopped.');
  await pin.dispatch('click');
  assert.equal(calls.at(-1), 'pin', 'a fresh click after Stop can play normally');
  await findButton('Body hit').dispatch('click');
  assert.equal(calls.at(-1), 'hit:false');
  await findButton('Headshot kill').dispatch('click');
  assert.deepEqual(calls.slice(-2), ['hit:true', 'kill:true'], 'preview reproduces real lethal-hit overlap');

  const hold = findButton('Hold flame');
  await hold.dispatch('pointerdown', { button: 0, pointerId: 1 });
  for (let i = 0; i < 4; i++) await Promise.resolve();
  assert.equal(calls.at(-1), 'flamethrower');
  assert.equal(timers.size, 1, 'held flame refreshes on one pending timer');
  await hold.dispatch('pointerup');
  assert.ok(calls.slice(-2).includes('fade'), 'releasing a held flame uses the game release envelope');
  assert.equal(timers.size, 0, 'release cancels further source refreshes');
  assert.equal(hold.attributes.get('aria-pressed'), 'false');

  await findButton('Two-second flame').dispatch('click');
  assert.equal(calls.at(-1), 'flamethrower');
  await elements.find((element) => element.tagName === 'audio').dispatch('play');
  assert.ok(calls.slice(-2).includes('fade'), 'isolated sample playback fades the live flame');
  assert.equal(timers.size, 0, 'isolated playback cancels the timed demonstration');
  await globals.window.dispatch('blur');
  assert.ok(calls.slice(-2).includes('fade'), 'window blur also uses the release envelope');
  await findButton('Severe pain: 20 seconds').dispatch('click');
  assert.equal(calls.at(-1), 'moan:1', 'pain preview uses the real pain level interface');
  assert.equal(timers.size, 1, 'pain preview has a single bounded update timer');
  await document.getElementById('stop-loops').dispatch('click');
  assert.equal(calls.at(-1), 'stop-moans');
  assert.equal(timers.size, 0, 'Stop cancels the cadence and current moan');
  await findButton('Stone').dispatch('click');
  for (const [id, fn] of [...timers]) {
    timers.delete(id);
    fn();
  }
  assert.ok(calls.includes('grab:3') && calls.slice(-2).join() === 'quarry,impact:3',
    'the preview carries the sampled stone through release and impact');
  await findButton('Six shots and reload').dispatch('click');
  assert.ok(timers.size > 0);
  const beforeBrake = brakes;
  await globals.window.dispatch('blur');
  assert.equal(timers.size, 0, 'blur cancels later shots and reload contacts');
  assert.ok(brakes > beforeBrake, 'blur stops the rotor');
  await findButton('Break').dispatch('click');
  assert.equal(calls.at(-1), 'mine:3:true', 'the first dig card breaks a stone block through the game facade');
  await findButton('Own hit').dispatch('click');
  assert.deepEqual(calls.slice(-2), ['knife', 'melee:strong:true'], 'own pickaxe hit pairs the swing with the attack cue');
  assert.equal(elements.filter((element) => element.tagName === 'h3' && /^(Dig|Pickaxe hit): /.test(element.textContent)).length,
    14, 'one preview card per dig material, the glass shatter and each attack kind');
  const library = document.getElementById('existing');
  library.open = true;
  await library.dispatch('toggle');
  const controls = weapon => document.getElementById('existing-weapons').children
    .find(card => card.children[0].textContent === WEAPONS[weapon].name).children[2].children;
  const play = (weapon, label) => controls(weapon).find(control => control.textContent === label).dispatch('click');
  await play('rifle', 'Short burst');
  const period = 60_000 / WEAPONS.rifle.rpm;
  assert.deepEqual([...timers.keys()].map(id => delays.get(id)), [1, 2, 3, 4].map(i => period * i));
  assert.equal(calls.at(-1), 'rifle');
  await play('smg', 'Draw');
  assert.equal(timers.size, 0, 'a new gesture cancels pending shots');
  assert.equal(calls.at(-1), 'draw:smg');
  await play('smg', 'Short burst');
  for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
  assert.deepEqual(calls.slice(-5), Array(5).fill('smg'));
  await play('shotgun', 'Reload 2');
  assert.equal(calls.at(-1), 'reload:shotgun:2');
  await play('rifle', 'Dry fire');
  assert.equal(calls.at(-1), 'dry:rifle');
  await play('bubble', 'Half');
  assert.equal(reports.at(-1).options.charge, .5);
  assert.ok(!controls('chargerifle').some(control => control.textContent === 'Half'));
  await play('doppler', 'Last single');
  assert.equal(reports.at(-1).options.rounds, 1);
} finally {
  Object.assign(sfx, previousSfx);
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
console.log('Audio preview: loading cancellation, fresh playback, held release, sample handoff, blur fade and pickaxe dig/attack cards passed.');
