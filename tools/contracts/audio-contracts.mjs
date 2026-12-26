import { WEAPON_IDS } from '../../shared/combatmath.js';
import { GLASS, STONE, METAL } from '../../shared/world/blocks.js';
import {
  DEFAULT_MUSIC_VOLUME,
  MASTER_OUTPUT_TRIM,
  masterOutputGain,
  sliderToGain,
} from '../../public/js/audio/volume-curve.js';
import { MENU_GAIN } from '../../public/js/audio/music.js';

export async function runAudioContracts(ok, installGlobals) {
  // Audio: install the recording context before module evaluation so every
  // graph edge, source start, voice steal, and lifecycle transition is real.
  {
    class FakeListenerTarget {
      constructor() {
        this.listeners = new Map();
        this.addedListeners = [];
        this.removedListeners = [];
        this.unmatchedRemovals = [];
      }
      addEventListener(type, fn, options) {
        const capture = options === true || options?.capture === true;
        this.addedListeners.push({ type, fn, capture });
        let listeners = this.listeners.get(type);
        if (!listeners) this.listeners.set(type, listeners = []);
        if (!listeners.some((entry) => entry.fn === fn && entry.capture === capture)) {
          listeners.push({ fn, capture });
        }
      }
      removeEventListener(type, fn, options) {
        const capture = options === true || options?.capture === true;
        const listeners = this.listeners.get(type);
        const index = listeners?.findIndex((entry) =>
          entry.fn === fn && entry.capture === capture) ?? -1;
        const removal = { type, fn, capture };
        this.removedListeners.push(removal);
        if (index < 0) {
          this.unmatchedRemovals.push(removal);
          return;
        }
        listeners.splice(index, 1);
        if (!listeners.length) this.listeners.delete(type);
      }
      dispatch(type) {
        const event = { type, target: this };
        for (const { fn } of [...(this.listeners.get(type) || [])]) {
          fn.call(this, event);
        }
      }
      listenerCount(type) {
        if (type) return this.listeners.get(type)?.length || 0;
        return [...this.listeners.values()]
          .reduce((total, listeners) => total + listeners.length, 0);
      }
      addCount(type) {
        return this.addedListeners.filter((entry) => entry.type === type).length;
      }
    }

    class FakeAudioParam {
      constructor(value = 0) {
        this.value = value;
        this.events = [];
      }
      setValueAtTime(value, time) {
        this.value = value;
        this.events.push(['set', value, time]);
        return this;
      }
      linearRampToValueAtTime(value, time) {
        this.value = value;
        this.events.push(['linear', value, time]);
        return this;
      }
      exponentialRampToValueAtTime(value, time) {
        this.value = value;
        this.events.push(['exponential', value, time]);
        return this;
      }
      cancelScheduledValues(time) {
        this.events.push(['cancel', time]);
        return this;
      }
      setTargetAtTime(value, time) {
        this.events.push(['target', value, time]);
        return this;
      }
    }

    class FakeAudioNode {
      constructor(context, kind) {
        this.context = context;
        this.kind = kind;
        this.connections = [];
        this.disconnectCount = 0;
        context.nodes.push(this);
      }
      connect(target) {
        this.connections.push(target);
        return target;
      }
      disconnect() {
        this.disconnectCount++;
      }
      get disconnected() {
        return this.disconnectCount > 0;
      }
    }

    class FakeScheduledNode extends FakeAudioNode {
      constructor(context, kind) {
        super(context, kind);
        this.starts = [];
        this.stops = [];
      }
      start(time = 0) {
        this.starts.push(time);
        this.context.starts.push({ node: this, time });
      }
      stop(time = 0) {
        this.stops.push(time);
      }
    }

    class FakeAudioContext extends FakeListenerTarget {
      static instances = [];

      constructor() {
        super();
        this.state = 'suspended';
        this.currentTime = 0;
        this.sampleRate = 64;
        this.nodes = [];
        this.starts = [];
        this.closeCount = 0;
        this.resumeCount = 0;
        this.resumeSucceeds = true;
        this.destination = new FakeAudioNode(this, 'destination');
        const param = () => new FakeAudioParam();
        this.listener = {
          forwardX: param(), forwardY: param(), forwardZ: param(),
          upX: param(), upY: param(), upZ: param(),
          positionX: param(), positionY: param(), positionZ: param(),
        };
        FakeAudioContext.instances.push(this);
      }
      _emit(type) {
        this.dispatch(type);
      }
      async resume() {
        this.resumeCount++;
        if (this.resumeSucceeds) {
          this.state = 'running';
          this._emit('statechange');
        }
      }
      async close() {
        this.closeCount++;
        this.state = 'closed';
        this._emit('statechange');
      }
      createGain() {
        const node = new FakeAudioNode(this, 'gain');
        node.gain = new FakeAudioParam(1);
        return node;
      }
      createDynamicsCompressor() {
        const node = new FakeAudioNode(this, 'compressor');
        node.threshold = new FakeAudioParam();
        node.knee = new FakeAudioParam();
        node.ratio = new FakeAudioParam();
        node.attack = new FakeAudioParam();
        node.release = new FakeAudioParam();
        return node;
      }
      createBiquadFilter() {
        const node = new FakeAudioNode(this, 'biquad');
        node.frequency = new FakeAudioParam();
        node.Q = new FakeAudioParam();
        return node;
      }
      createWaveShaper() {
        return new FakeAudioNode(this, 'waveshaper');
      }
      createDelay() {
        const node = new FakeAudioNode(this, 'delay');
        node.delayTime = new FakeAudioParam();
        return node;
      }
      createOscillator() {
        const node = new FakeScheduledNode(this, 'oscillator');
        node.frequency = new FakeAudioParam();
        node.detune = new FakeAudioParam();
        return node;
      }
      createBufferSource() {
        const node = new FakeScheduledNode(this, 'buffer-source');
        node.playbackRate = new FakeAudioParam(1);
        return node;
      }
      createStereoPanner() {
        const node = new FakeAudioNode(this, 'stereo-panner');
        node.pan = new FakeAudioParam();
        return node;
      }
      createPanner() {
        const node = new FakeAudioNode(this, 'panner');
        node.positionX = new FakeAudioParam();
        node.positionY = new FakeAudioParam();
        node.positionZ = new FakeAudioParam();
        return node;
      }
      createBuffer(channels, length) {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return { getChannelData: (channel) => data[channel] };
      }
      async decodeAudioData(data) {
        return { decoded: data, duration: 0.25 };
      }
    }

    const audioDocument = new FakeListenerTarget();
    audioDocument.visibilityState = 'visible';
    const audioWindow = new FakeListenerTarget();
    audioWindow.AudioContext = FakeAudioContext;
    const restore = installGlobals({
      document: audioDocument,
      window: audioWindow,
    });
    let sfx = null;
    let MenuMusicLoop = null;
    try {
      ({ sfx } = await import('../../public/js/audio/sfx.js'));
      ({ MenuMusicLoop } = await import('../../public/js/audio/music.js'));
      sfx.setMasterVolume(9);
      await sfx.init();
      await sfx.init();
      await sfx.unlock();

      ok(FakeAudioContext.instances.length === 1,
        'audio init and unlock reuse one live AudioContext');
      const audio = FakeAudioContext.instances[0];
      ok(audioDocument.addCount('visibilitychange') === 1
          && audioWindow.addCount('pageshow') === 1
          && audioDocument.listenerCount('visibilitychange') === 1
          && audioWindow.listenerCount('pageshow') === 1
          && audio.listenerCount('statechange') === 1,
      'repeated audio init arms each lifecycle callback exactly once');

      const gestureAddBaseline = new Map(
        ['pointerdown', 'touchend', 'keydown']
          .map((type) => [type, audioDocument.addCount(type)]));
      audio.resumeSucceeds = false;
      audio.state = 'suspended';
      audio._emit('statechange');
      await sfx.init();
      audio._emit('statechange');
      await sfx.init();
      ok(['pointerdown', 'touchend', 'keydown'].every((type) =>
        audioDocument.listenerCount(type) === 1
          && audioDocument.addCount(type) === gestureAddBaseline.get(type) + 1),
      'repeated suspended recovery arms at most one gesture callback per event');

      const startsBeforeSuspendedCue = audio.starts.length;
      for (let frame = 0; frame < 30; frame++) sfx.vehicleLoop('apc-1', [4, 1, 4], 'apc');
      sfx.fire('rifle');
      await Promise.resolve();
      ok(audio.starts.length === startsBeforeSuspendedCue,
        'a cue requested while audio is suspended remains queued');
      audio.resumeSucceeds = true;
      audioDocument.dispatch('pointerdown');
      await Promise.resolve();
      ok(audio.state === 'running'
          && audio.starts.length > startsBeforeSuspendedCue
          && ['pointerdown', 'touchend', 'keydown'].every((type) =>
            audioDocument.listenerCount(type) === 0),
      'a dispatched recovery gesture resumes audio, flushes the cue, and disarms gesture callbacks');
      ok(!audio.starts.slice(startsBeforeSuspendedCue).some(({ node }) =>
        node.type === 'sawtooth' && node.frequency.value === 90),
      'per-frame vehicle drone refreshes are skipped while suspended, not queued ahead of real cues');
      const master = audio.nodes.find((node) => node.kind === 'gain');
      const limiter = master?.connections[0];
      const masterGain = limiter?.connections[0];
      const headroom = masterGain?.connections[0];
      const safety = headroom?.connections[0];
      const musicBus = sfx.objectiveAudio().engine.musicDestination;
      ok(master?.gain.value === 1
        && limiter?.kind === 'compressor'
        && masterGain?.kind === 'gain'
        && Math.abs(masterGain.gain.value - MASTER_OUTPUT_TRIM) < 1e-9
        && musicBus?.kind === 'gain' && musicBus.connections.includes(headroom)
        && headroom?.kind === 'gain' && headroom.gain.value === 0.5
        && safety?.kind === 'waveshaper' && safety.connections.includes(audio.destination)
        && safety === sfx.objectiveAudio().engine.masterOutput
        && !limiter.connections.includes(audio.destination),
      'the unity SFX bus feeds the limiter, calibrated post-limiter master gain, and final soft ceiling without a bypass');

      sfx.setMasterVolume(-4);
      ok(masterGain.gain.value === 0
        && masterGain.gain.events.some((event) => event[0] === 'set' && event[1] === 0),
      'live master volume clamps low and updates the existing post-limiter gain node');
      sfx.setMasterVolume(0.35);

      const startedBy = (fn) => {
        const before = audio.starts.length;
        fn();
        return audio.starts.length - before;
      };
      const nextMoan = (options = {}) => {
        for (let frame = 0; frame < 150; frame++) {
          audio.currentTime += 0.02;
          if (sfx.painMoan(1, audio.currentTime * 1000, options)) return true;
        }
        return false;
      };
      const moanNodesAt = audio.nodes.length;
      ok(nextMoan(), 'persistent pain starts an ambient moan');
      const moanOutput = audio.nodes.slice(moanNodesAt).find((node) =>
        node.kind === 'gain' && node.connections.includes(master));
      ok(moanOutput && !moanOutput.disconnected,
        'pain moans use the local master bus with no world panner');
      ok(!sfx.panicBreath(1, 0) && !sfx.panicBreath(1, 300),
        'panic breathing yields while a moan is audible');
      sfx.pain({ damage: 40, local: true });
      ok(moanOutput.disconnected, 'an immediate local hit cancels the ambient moan');
      ok(startedBy(() => {
        for (let i = 0; i < 40; i++) {
          audio.currentTime += 0.02;
          sfx.painMoan(1, audio.currentTime * 1000);
        }
      }) === 0, 'moans cannot compete with a fresh local hit voice');
      ok(nextMoan(), 'ambient moans resume after the hit reaction');
      const currentMoan = audio.nodes.findLast((node) =>
        node.kind === 'gain' && node.connections.includes(master) && !node.disconnected);
      sfx.painMoan(1, audio.currentTime * 1000, { holding: true });
      ok(currentMoan.disconnected && !nextMoan({ holding: true }),
        'holding breath stops an active moan and prevents new ones');
      ok(nextMoan(), 'releasing breath restores the pain cadence');
      sfx.deathSelf();
      const afterDeath = audio.starts.length;
      ok(!nextMoan({ active: false }) && audio.starts.length === afterDeath,
        'dead, spectating and paused players do not produce ambient moans');
      audio.state = 'suspended';
      ok(!nextMoan(), 'suspended audio does not enqueue ambient moans');
      audio.state = 'running';
      ok(startedBy(() => sfx.painMoan(1, audio.currentTime * 1000)) === 0,
        'unlock starts with a quiet lead-in instead of replaying old moans');
      sfx.stopPainMoans();
      ok(startedBy(() => sfx.fire('lmg')) >= 4,
        'LMG fire starts its layered procedural voice');
      ok(startedBy(() => sfx.fire('revolver')) >= 4,
        'revolver fire starts its layered procedural voice');
      ok(startedBy(() => {
        sfx.impact('metal', 0.8);
        sfx.hitmark(true);
      }) >= 7, 'metal impact and headshot hit voices start');
      ok(startedBy(() => {
        sfx.reloadClick(1, 'lmg');
        sfx.reloadClick(2, 'revolver');
      }) >= 5, 'LMG and revolver reload voices start');
      ok(startedBy(() => {
        sfx.cycleClick(1, 'shotgun');
        sfx.cycleClick(2, 'sniper');
      }) === 4, 'pump and bolt contacts each start one aligned two-layer voice');
      ok([
        () => sfx.grenadeEmpty(), () => sfx.grenadeReady(), () => sfx.grenadePinBack(),
        () => sfx.grenadeFuseTick(), () => sfx.grenadeFuseTick(2), () => sfx.grenadeFuseTick(NaN),
        () => sfx.claymoreClamp(),
      ].every((cue) => startedBy(cue) >= 2),
      'grenade pouch cues (dry click, ready, pin back, fuse tick, claymore clamp) start synthesized voices');

      // A loaded separate bank must never replace the TB-4's electric identity.
      await sfx.loadSamples(Object.fromEntries(['fire', 'draw', 'reload.1', 'reload.2', 'reload.3']
        .map(cue => [`weapons.rocket.${cue}`, `/test/rocket-${cue}.ogg`])),
      async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
      for (const positional of [false, true]) {
        const mark = audio.nodes.length;
        const sources = startedBy(() => sfx.fire('thunderbolt', positional ? { pos: [3, 1, -8] } : null));
        const nodes = audio.nodes.slice(mark);
        ok(sources >= 5 && !nodes.some(node => node.kind === 'buffer-source' && node.buffer?.decoded),
          `thunderbolt ${positional ? 'remote' : 'local'} fire keeps its own electrical report with launcher sounds loaded`);
        ok(nodes.some(node => node.kind === 'panner') === positional,
          `thunderbolt ${positional ? 'remote' : 'local'} fire retains the shared positional routing`);
        ok(nodes.some(node => node.kind === 'oscillator'
          && node.frequency.events.some(event => event[0] === 'exponential' && event[1] > 1500)),
        'thunderbolt discharge has an ascending capacitor release rather than the grenade pressure thump');
      }
      for (const step of [1, 2, 3]) {
        const mark = audio.nodes.length;
        ok(startedBy(() => sfx.reloadClick(step, 'thunderbolt')) >= 3
          && !audio.nodes.slice(mark).some(node => node.kind === 'buffer-source' && node.buffer?.decoded),
        `thunderbolt reload stage ${step} uses its capacitor handling cue`);
        ok(startedBy(() => sfx.cycleClick(step, 'thunderbolt')) === 2,
          `thunderbolt indexing contact ${step} is available to the live rig`);
      }
      const pulse = startedBy(() => sfx.fire('quarry', { block: 0 }));
      const loaded = startedBy(() => sfx.fire('quarry', { block: STONE }));
      ok(pulse >= 4 && loaded > pulse, 'QUARRY adds material vibration even when the bank is unavailable');
      for (const [cue, block] of [['quarryGrab', STONE], ['quarryImpact', GLASS], ['quarryImpact', 0]]) {
        const mark = audio.nodes.length;
        ok(startedBy(() => sfx[cue](block, [2, 1, -5])) >= 2
          && audio.nodes.slice(mark).filter(node => node.kind === 'panner').length === 1,
        `${cue} uses a single spatial voice for the contact`);
      }
      ok(startedBy(() => sfx.quarryGrab(0, [2, 1, -5])) === 0
        && startedBy(() => sfx.quarryImpact(STONE, [NaN, 1, -5])) === 0
        && startedBy(() => sfx.explosion([2, 1, -5], 'quarry', { expired: true, block: STONE })) === 0,
        'Empty grabs, invalid positions and expired pressure rings stay silent');
      const rotorMark = audio.starts.length;
      sfx.weaponCharge(.2, true, 'quarry');
      const rotor = audio.starts.slice(rotorMark).map(({ node }) => node);
      const hub = rotor.find(node => node.kind === 'oscillator');
      const rotorNodes = audio.nodes.length;
      for (let frame = 1; frame <= 60; frame++) {
        audio.currentTime += 1 / 60;
        sfx.weaponCharge(Math.min(1, .2 + frame / 24), true, 'quarry', frame > 30 ? METAL : 0);
      }
      const speeds = hub.frequency.events.filter(event => event[0] === 'target').map(event => event[1]);
      ok(rotor.length > 1 && audio.nodes.length === rotorNodes && speeds[27] > speeds[0] && speeds.at(-1) < speeds[27],
        'QUARRY rotor reuses one graph, accelerates and brakes when a block seats');
      ok(rotor.every(source => source.stops.at(-1) < audio.currentTime + .2),
        'A missing refresh has an audio-clock deadline');
      sfx.weaponCharge(0, false);
      const deadlines = rotor.map(node => node.stops.at(-1));
      audio.currentTime += .01;
      sfx.weaponCharge(0, false);
      ok(rotor.every((node, at) => node.stops.at(-1) === deadlines[at] && deadlines[at] < audio.currentTime + .02),
        'Repeated cancellation cannot extend the rotor release');
      audio.currentTime += .5;
      sfx.weaponCharge(.1, true, 'quarry');
      ok(rotor.every(node => node.disconnected), 'Every expired rotor source disconnects before a new hold');
      sfx.weaponCharge(0, false);
      const thunderboltDrawMark = audio.nodes.length;
      sfx.draw('thunderbolt');
      ok(!audio.nodes.slice(thunderboltDrawMark).some(node => node.kind === 'buffer-source' && node.buffer?.decoded),
        'thunderbolt draw does not leak the launcher recording');

      // The flamethrower owns a sustained procedural stream, not a sampled shot,
      // and the pickaxe swing is one bare recording checked on its own below.
      const fireWeapons = WEAPON_IDS.filter((weapon) =>
        weapon !== 'flamethrower' && weapon !== 'knife');
      const sampleLoad = await sfx.loadSamples(Object.fromEntries(
        fireWeapons.map((weapon) => [
          `weapons.${weapon}.fire`,
          `/assets/audio/weapons/${weapon}/fire.ogg`,
        ]),
      ), async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
      const sampleProfiles = fireWeapons.map((weapon) => {
        const nodeMark = audio.nodes.length;
        const sourceCount = startedBy(() => sfx.fire(weapon));
        const sampleSource = audio.nodes.slice(nodeMark).find((node) =>
          node.kind === 'buffer-source' && node.buffer?.decoded);
        return {
          // One recording plus at least one procedural source. The number of
          // oscillators is an implementation detail (knife uses one whoosh).
          weapon, layered: sourceCount >= 2,
          gain: sampleSource?.connections[0]?.gain.value,
          rate: sampleSource?.playbackRate.value,
        };
      });
      ok(sampleLoad.loaded === fireWeapons.length && sampleLoad.failed === 0
          && sampleProfiles.every(({ weapon, layered, gain, rate }) => layered
            && gain >= 0.4 && gain <= 1.5
            // SUDS lowers only the full-size bubble, including a 2.2% pitch variation.
            && (weapon === 'bubble' ? rate >= .69 && rate <= .73 : rate >= .8 && rate <= 1.2))
          && new Set(sampleProfiles.map(({ gain, rate }) => `${gain}/${rate}`)).size >= 4,
      'all sampled weapons use bounded distinct profiles and retain synthetic report layers');

      // The recorded swing carries the whole melee cue: no report layer rides along.
      const knifeLoad = await sfx.loadSamples(
        { 'weapons.knife.fire': '/assets/audio/weapons/knife/fire.ogg' },
        async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
      );
      const knifeMark = audio.nodes.length;
      const knifeSources = startedBy(() => sfx.fire('knife'));
      const knifeSample = audio.nodes.slice(knifeMark).find((node) =>
        node.kind === 'buffer-source' && node.buffer?.decoded);
      ok(knifeLoad.loaded === 1 && knifeLoad.failed === 0
          && knifeSources === 1 && knifeSample
          && knifeSample.connections[0]?.gain.value >= 0.4
          && knifeSample.connections[0]?.gain.value <= 1.5
          && knifeSample.playbackRate.value >= 0.8
          && knifeSample.playbackRate.value <= 1.2,
      'the pickaxe swing plays exactly one bounded recording with no report layer');
      // A swing whose variant slot never loaded still reaches the shipped recording.
      const variantMark = audio.nodes.length;
      sfx.fire('knife');
      ok(audio.nodes.slice(variantMark).some((node) =>
        node.kind === 'buffer-source' && node.buffer?.decoded),
      'an unloaded swing variant falls back to the shipped recording');
      // IRON PICK: a mined block plays one dig take; player hits one attack take.
      const digLoad = await sfx.loadSamples({
        'pickaxe.dig.stone.1': '/assets/audio/weapons/knife/dig-stone-1.ogg',
        'pickaxe.attack.crit.1': '/assets/audio/weapons/knife/attack-crit-1.ogg',
      }, async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
      const bankSample = (play) => {
        const mark = audio.nodes.length;
        const started = startedBy(play);
        const source = audio.nodes.slice(mark).find((node) => node.kind === 'buffer-source' && node.buffer?.decoded);
        return { started, gain: source?.connections[0]?.gain.value, rate: source?.playbackRate.value };
      };
      const digHit = bankSample(() => sfx.mine(3, false, [0, 0, -2]));
      const digBreak = bankSample(() => sfx.mine(3, true, [0, 0, -2]));
      const critHit = bankSample(() => sfx.meleeHit({ kind: 'crit', pos: [0, 0, -2] }));
      ok(digLoad.loaded === 2 && [digHit, digBreak, critHit].every(({ started }) => started === 1)
          && digHit.gain < digBreak.gain && digHit.rate < digBreak.rate
          && digBreak.gain <= 1 && digBreak.rate <= 1.04 && critHit.rate >= 0.95 && critHit.rate <= 1.05,
      'pickaxe dig and attack cues each play one bounded take; mining hits sit below the break');
      ok(['strong', 'knockback', 'backstab', 'armor'].every((kind) =>
        startedBy(() => sfx.meleeHit({ kind, local: true })) >= 2),
      'an unloaded attack bank falls back to a procedural melee hit');
      for (const weapon of ['longarc', 'lance']) {
        const gains = [0, 0.5, 1].map((charge) => {
          const mark = audio.nodes.length;
          sfx.fire(weapon, { charge, pos: [0, 0, -3] });
          return audio.nodes.slice(mark).find((node) =>
            node.kind === 'buffer-source' && node.buffer?.decoded)?.connections[0]?.gain.value;
        });
        ok(gains[0] > 0 && gains[0] < gains[1] && gains[1] < gains[2]
            && gains[2] / gains[0] >= (weapon === 'longarc' ? 5 : 2),
          `${weapon} recorded shots retain charge dynamics for positional playback`);
      }
      // A RIPTIDE disc ending shares the projectile explode channel but is never a blast.
      for (const detail of [{ caught: true }, { embedded: true }, null]) {
        const mark = audio.nodes.length;
        const sources = startedBy(() => sfx.explosion([0, 0, -4], 'glaive', detail));
        ok(sources >= 2 && !audio.nodes.slice(mark).some((node) =>
          node.kind === 'buffer-source' && node.buffer?.decoded),
        `glaive ${detail ? Object.keys(detail)[0] : 'fizzle'} end plays its own cue, not an explosion sample`);
      }
      // The in-flight whirr is one reused graph per disc, pitched 20% up on the return leg.
      const lastTarget = (param) => param.events.findLast((event) => event[0] === 'target')?.[1];
      const flightMark = audio.nodes.length;
      sfx.glaiveFlight('contract-disc', [0, 0, -10], { phase: 'out', velocity: [0, 0, 0] });
      const whirr = audio.nodes.slice(flightMark).find((node) => node.kind === 'oscillator');
      const outPitch = lastTarget(whirr.frequency);
      const refreshStarts = startedBy(() => sfx.glaiveFlight('contract-disc', [0, 0, -10],
        { phase: 'back', velocity: [0, 0, 0] }));
      ok(refreshStarts === 0 && Math.abs(lastTarget(whirr.frequency) / outPitch - 1.2) < 1e-9,
        'glaive flight refresh reuses its graph and the return leg is 20% higher');
      sfx.stopGlaiveFlights();
      const liveDirectToMaster = () => audio.nodes.filter((node) =>
        !node.disconnected && node.connections.includes(master));
      const voiceBaseline = liveDirectToMaster().length;
      for (let i = 0; i < 20; i++) sfx.fire('lmg');
      const afterLmg = liveDirectToMaster().length;
      ok(afterLmg - voiceBaseline <= 6,
        'LMG voice stealing keeps at most six live output nodes');
      for (let i = 0; i < 20; i++) sfx.fire('revolver');
      const afterRevolver = liveDirectToMaster().length;
      ok(afterRevolver - afterLmg <= 4,
        'revolver voice stealing keeps at most four live output nodes');

      for (let i = 0; i < 60; i++) sfx.hitmark(false);
      ok(liveDirectToMaster().length <= 49,
        'global voice registry leaves at most 48 live outputs plus the echo bus');
      for (let i = 0; i < 30; i++) {
        sfx.impact('metal', 1, { pos: [i, 0, -i] });
        sfx.mine(3, i % 4 === 0, [i, 0, i]);
        sfx.meleeHit({ kind: 'crit', pos: [-i, 0, i] });
      }
      ok(audio.nodes.filter((node) =>
        node.kind === 'panner' && !node.disconnected).length <= 24,
      'positional voice registry leaves at most twenty-four live panner nodes');
      ok(startedBy(() => sfx.deathFar()) >= 2,
        'distant-death procedural fallback renders without losing its echo path');

      const menuStarted = await sfx.startMenuMusic(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      }));
      const menuSource = audio.nodes.findLast((node) =>
        node.kind === 'buffer-source' && node.loop === true);
      const menuGain = menuSource?.connections[0];
      const defaultMusicTarget = MENU_GAIN * sliderToGain(DEFAULT_MUSIC_VOLUME / 100);
      ok(menuStarted === true
          && menuSource?.starts.length === 1
          && menuGain?.kind === 'gain'
          && menuGain.connections.includes(musicBus)
          && !menuGain.connections.includes(master)
          && !menuGain.connections.includes(limiter)
          && menuGain.gain.events.some((event) =>
            event[0] === 'linear' && Math.abs(event[1] - defaultMusicTarget) < 1e-9),
      'menu music loops through the independent music bus at its perceptually calibrated default volume');
      const musicStartCount = audio.starts.length;
      sfx.setMenuMusicVolume(0.25);
      sfx.setMasterVolume(0);
      ok(Math.abs(menuGain.gain.value - MENU_GAIN * sliderToGain(0.25)) < 1e-9 && masterGain.gain.value === 0,
        'music changes live along the perceptual curve while muting sound effects leaves music gain intact');
      sfx.setMasterVolume(0.35);
      sfx.setMenuMusicVolume(0);
      ok(menuGain.gain.value === 0, 'zero music volume is silent');
      sfx.setMenuMusicVolume(1);
      await sfx.startMenuMusic();
      ok(Math.abs(menuGain.gain.value - MENU_GAIN) < 1e-9 && audio.starts.length === musicStartCount,
        'unmuting and repeated starts retain exactly one menu source');
      ok(sfx.stopMenuMusic(0.55) === true
          && menuSource.stops.length === 1
          && menuGain.gain.events.some((event) =>
            event[0] === 'linear' && event[1] === 0),
      'menu music fades out through its owned voice');
      await sfx.startMenuMusic();
      ok(menuSource.disconnected && menuGain.disconnected
          && audio.nodes.filter(node => node.kind === 'buffer-source'
            && node.loop && !node.disconnected
            && node.connections[0]?.connections.includes(musicBus)).length === 1,
        'reopening a menu retires its old fade before starting a new loop');

      // Pulling a support out of Depot starts a warning at the loose wood.
      const creakMark = audio.starts.length;
      sfx.structureCreak([10, 16, 10], { n: 16, material: 'wood', seconds: .72 });
      const creak = audio.starts.slice(creakMark).map(({ node }) => node);
      const bend = creak.find(node => node.type === 'sawtooth');
      ok(bend?.frequency.events[0][1] > 90 && creak.some(node => node.kind === 'buffer-source')
        && Math.abs(bend.stops[0] - bend.starts[0] - 1.12) < .001,
        'Removing structural wood sustains the wood groan and slip ticks through the warning');
      await sfx.dispose();
      ok(bend?.disconnected, 'Disposing the pooled warning disconnects the bending oscillator');
      ok(audio.state === 'closed'
          && audio.closeCount === 1
          && audio.listenerCount() === 0
          && audioDocument.listenerCount() === 0
          && audioWindow.listenerCount() === 0
          && menuSource.disconnected
          && menuGain.disconnected
          && audio.unmatchedRemovals.length === 0
          && audioDocument.unmatchedRemovals.length === 0
          && audioWindow.unmatchedRemovals.length === 0,
      'audio dispose closes once and removes every exact registered callback');
      await sfx.init();
      const replacementAudio = FakeAudioContext.instances[1];
      const replacementMasterGain = sfx.objectiveAudio().engine.masterGain;
      ok(FakeAudioContext.instances.length === 2
          && replacementAudio.state === 'running'
          && Math.abs(replacementMasterGain.gain.value - masterOutputGain(0.35)) < 1e-9,
      'audio dispose permits clean re-init with the persisted clamped master volume');
      await sfx.dispose();
      ok(replacementAudio.listenerCount() === 0
          && audioDocument.listenerCount() === 0
          && audioWindow.listenerCount() === 0
          && replacementAudio.unmatchedRemovals.length === 0
          && audioDocument.unmatchedRemovals.length === 0
          && audioWindow.unmatchedRemovals.length === 0,
      'reinitialized audio also disposes without leaked or mismatched callbacks');

      const savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
      const restoreDetachedWindow = installGlobals({
        window: { AudioContext: FakeAudioContext },
      });
      delete globalThis.document;
      try {
        const detachedInstanceCount = FakeAudioContext.instances.length;
        await sfx.init();
        const detachedAudio = FakeAudioContext.instances.at(-1);
        ok(FakeAudioContext.instances.length === detachedInstanceCount + 1
            && detachedAudio.state === 'running'
            && detachedAudio.listenerCount('statechange') === 1,
        'detached audio initializes when window and document expose no listener APIs');
        await sfx.dispose();
        ok(detachedAudio.listenerCount() === 0
            && detachedAudio.unmatchedRemovals.length === 0,
        'detached audio disposes its context callback without browser listener APIs');
      } finally {
        await sfx.dispose();
        restoreDetachedWindow();
        Object.defineProperty(globalThis, 'document', savedDocument);
      }

      const cancellationAudio = new FakeAudioContext();
      const cancellationDestination = cancellationAudio.createGain();
      const cancellableMusic = new MenuMusicLoop({
        getContext: () => cancellationAudio,
        getDestination: () => cancellationDestination,
      });
      let finishFetch;
      const cancelledStart = cancellableMusic.start(() =>
        new Promise((resolve) => { finishFetch = resolve; }));
      cancellableMusic.dispose();
      finishFetch({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
      let freshFetches = 0;
      ok(await cancelledStart === false
          && await cancellableMusic.start(async () => {
            freshFetches++;
            return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
          }) === true
          && freshFetches === 1,
      'disposing during a menu music load discards the late buffer and forces a fresh fetch');
      cancellableMusic.dispose();
      const { VoicePool } = await import('../../public/js/audio/voices.js');
      const ownedPool = new VoicePool({ ctx: cancellationAudio, bus: cancellationDestination, _registerVoicePool() {} });
      const muffledMark = cancellationAudio.nodes.length;
      const muffled = ownedPool.acquire({ muffled: true, pos: [1, 2, 3] }, 1);
      ownedPool.release(muffled);
      ownedPool.release(muffled);
      ok(cancellationAudio.nodes.slice(muffledMark).every(node => node.disconnectCount === 1),
        'retiring a muffled voice disconnects its output, filter and panner exactly once');

      const { LocalSampleBank } = await import('../../public/js/audio/samples.js');
      const response = bytes => ({ ok: true, arrayBuffer: async () => bytes });
      let cleanupSample;
      const bank = new LocalSampleBank({ getContext: () => cancellationAudio,
        addCleanup: (_owner, cleanup) => { cleanupSample = cleanup; } });
      await bank.load({ owned: '/owned' }, async () => response(new ArrayBuffer(4)));
      const sampleMark = cancellationAudio.nodes.length;
      bank.play('owned', cancellationDestination);
      const ownedSource = cancellationAudio.nodes.slice(sampleMark).find(node => node.kind === 'buffer-source');
      cleanupSample(); cleanupSample();
      ok(ownedSource.stops.length === 1 && ownedSource.disconnectCount === 1,
        'voice retirement stops a playing sample and disconnects it exactly once');
      const rejectedBank = new LocalSampleBank({ getContext: () => cancellationAudio,
        addCleanup: (_owner, cleanup) => cleanup() });
      await rejectedBank.load({ rejected: '/rejected' }, async () => response(new ArrayBuffer(4)));
      const startsBeforeRejected = cancellationAudio.starts.length;
      ok(!rejectedBank.play('rejected', cancellationDestination) && cancellationAudio.starts.length === startsBeforeRejected,
        'a sample whose output was already retired never starts a disconnected source');

      let finishSampleFetch;
      const pendingLoad = bank.load({ late: '/late' }, () => new Promise(resolve => { finishSampleFetch = resolve; }));
      bank.clear();
      finishSampleFetch(response(new ArrayBuffer(4)));
      ok((await pendingLoad).loaded === 0 && bank.getBuffer('late') === null,
        'clearing the sample bank invalidates pending loads and discards late buffers');
      let finishOldSlot;
      const oldLoad = bank.load({ override: '/old' }, () => new Promise(resolve => { finishOldSlot = resolve; }));
      const newBytes = new ArrayBuffer(8);
      await bank.load({ override: '/new' }, async () => response(newBytes));
      finishOldSlot(response(new ArrayBuffer(4)));
      ok((await oldLoad).loaded === 0 && bank.getBuffer('override')?.decoded === newBytes,
        'an older slot request cannot overwrite a newer explicit sample');
      let finishSharedFetch, sharedFetches = 0;
      const sharedFetch = () => { sharedFetches++; return new Promise(resolve => { finishSharedFetch = resolve; }); };
      const sharedA = bank.load({ shared: '/shared' }, sharedFetch);
      const sharedB = bank.load({ shared: '/shared' }, sharedFetch);
      const oneFetch = sharedFetches === 1;
      finishSharedFetch(response(new ArrayBuffer(4)));
      ok(oneFetch && (await sharedA).loaded === 1 && (await sharedB).loaded === 1,
        'overlapping identical sample loads share one fetch and decode');
      await cancellationAudio.close();
    } finally {
      if (sfx) await sfx.dispose();
      restore();
    }
  }

}
