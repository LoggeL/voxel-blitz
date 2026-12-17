// Reuse the shipped material and debris samples. No AudioContext or asset
// downloads until the player explicitly switches the range sound on.
const sounds = { swing: 'weapons/knife/fire.ogg', creak: 'conquest/explosions/debris-metal-2.ogg' };
for (const kind of ['glass', 'stone', 'wood', 'metal']) {
  sounds[kind] = 'weapons/knife/dig-' + kind + (kind === 'glass' ? '-break' : '') + '-1.ogg';
  sounds['fall' + kind] = 'conquest/explosions/debris-' + kind + '-1.ogg';
}

export class YardAudio {
  enabled = false;
  clips = {};
  async toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) {
      this.context?.suspend();
      return;
    }
    const ctx = (this.context ??= new AudioContext());
    await ctx.resume();
    await Promise.all(
      Object.entries(sounds).map(async ([name, path]) => {
        if (this.clips[name]) return;
        const response = await fetch('/assets/audio/' + path);
        this.clips[name] = await ctx.decodeAudioData(await response.arrayBuffer());
      })
    );
  }
  play(event, kind, force = 1) {
    if (!this.enabled) return;
    const ctx = this.context;
    const name = event === 'swing' || event === 'creak' ? event : event === 'crash' ? 'fall' + kind : kind;
    if (!this.clips[name]) return;
    const source = ctx.createBufferSource(),
      gain = ctx.createGain();
    source.buffer = this.clips[name];
    source.playbackRate.value = (event === 'creak' ? 0.47 : 0.79) + Math.random() * 0.11;
    gain.gain.value = (event === 'swing' ? 0.34 : 0.53) * Math.min(1, force);
    source.connect(gain).connect(ctx.destination);
    source.start();
  }
}
