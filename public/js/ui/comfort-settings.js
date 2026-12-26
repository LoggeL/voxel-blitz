import { SOUND_CHANNELS, soundMix } from '../audio/sound-mix.js';
import { HUD_SIZE, hudSize } from './hud-scale.js';
import { TEAM_COLOR_PAIRS, setTeamColors, teamColorPair } from './team-colors.js';
import { el } from './hud-support.js';

const show = (row, now, text, spoken) => {
  row.slider.value = String(now);
  row.value.textContent = text;
  row.slider.setAttribute('aria-valuenow', String(now));
  row.slider.setAttribute('aria-valuetext', spoken);
};

/**
 * HUD size, the colours of the two sides and the volume per kind of sound in the settings panel. Each applies at once
 * and keeps itself in local storage. `slider` and `choice` are the panel's own row builders.
 */
export class ComfortSettings {
  /** The kinds of sound, right under the overall volume they are a share of. */
  mountSound(slider, overall) {
    let last = overall;
    this.sound = SOUND_CHANNELS.map(({ id, label }) => {
      const row = slider(`settings-vol-${id}`, label, { min: 0, max: 100, step: 1 });
      row.row.classList.add('vb-setting-share');
      row.slider.setAttribute('aria-label', `${label}, share of the sound effects volume`);
      row.slider.addEventListener('input', () => { soundMix.set(id, row.slider.value); this.update(); });
      last.after(row.row);
      last = row.row;
      return { id, ...row };
    });
    this.update();
  }

  mountDisplay(slider, choice) {
    const size = this.size = slider('settings-hud-size', 'HUD SIZE', HUD_SIZE);
    size.slider.addEventListener('input', () => { hudSize.set(size.slider.value); this.update(); });
    const labels = Object.fromEntries(TEAM_COLOR_PAIRS.map(pair => [pair.id, pair.label]));
    const colors = this.colors = choice('settings-team-colors', 'FRIEND & FOE COLOURS', Object.keys(labels), labels);
    colors.hint.classList.add('vb-side-swatches');
    el('span', 'is-own', colors.hint).textContent = 'FRIEND';
    el('span', 'is-enemy', colors.hint).textContent = 'FOE';
    colors.select.addEventListener('change', () => { setTeamColors(colors.select.value); this.update(); });
    this.update();
    return [size.row, colors.row];
  }

  update() {
    for (const row of this.sound ?? []) {
      const share = soundMix.get(row.id);
      show(row, share, share === 0 ? 'MUTED' : `${share}%`, share === 0 ? 'Muted' : `${share} percent`);
    }
    if (!this.size) return;
    const { value, limit } = hudSize, cut = value > limit;
    show(this.size, value, cut ? `${value}% · ${limit}% FITS HERE` : `${value}%`,
      cut ? `${value} percent, this screen fits ${limit} percent` : `${value} percent`);
    this.colors.select.value = teamColorPair().id;
  }
}
