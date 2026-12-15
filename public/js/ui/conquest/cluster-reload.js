/** Optional timing bonus after firing the rocket truck's cluster. The server
 * owns the start, outcome and rack. The HUD just animates between snapshots. */
import { CLUSTER_BEAT } from '../../../../shared/artillery-rules.js';
import { el } from '../hud-support.js';
import { hintDevice } from '../../keybindings.js';

export function clusterBeatModel(beat, nowMs) {
  if (!Array.isArray(beat) || beat.length !== 3 || !beat.every(Number.isFinite) || !Number.isFinite(nowMs)) return null;
  const [start, result, at] = beat;
  const elapsed = nowMs - start;
  if (elapsed < 0) return null;
  if (result === 1 || result === -1) {
    if (at < start || nowMs - at >= CLUSTER_BEAT.resultMs) return null;
    return { start, phase: result === 1 ? 'success' : 'early' };
  }
  if (result !== 0 || elapsed > CLUSTER_BEAT.closeMs) return null;
  return { start, phase: elapsed >= CLUSTER_BEAT.openMs ? 'gold' : 'wait', progress: elapsed / CLUSTER_BEAT.closeMs };
}

/** Leave the aim and map visible. Keep result sounds to one per shot, even
 * if two consecutive snapshots bracket a refresh at the edge of the zone. */
export class ClusterReload {
  constructor(parent, cue) {
    this.root = el('div', 'cq-cluster-reload', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    this.label = el('span', 'cq-cluster-label', this.root);
    this.reward = el('b', 'cq-cluster-reward', this.root);
    this.rail = el('div', 'cq-cluster-rail', this.root);
    this.rail.style.setProperty('--gold', `${100 * CLUSTER_BEAT.openMs / CLUSTER_BEAT.closeMs}%`);
    this.tick = el('i', '', this.rail);
    this.cue = cue;
  }

  update(beat, watch, hidden) {
    const phase = beat?.phase ?? (watch ? 'watch' : null);
    this.root.hidden = !phase || !!hidden;
    if (this.root.hidden) return;
    if (beat?.progress != null) this.tick.style.left = `${(beat.progress * 100).toFixed(2)}%`;
    if (this.root.dataset.phase === phase && this.start === beat?.start) return;
    this.start = beat?.start;
    this.root.dataset.phase = phase;
    const fire = hintDevice() === 'pad' ? 'RT' : 'FIRE';
    const labels = {
      wait: `TAP ${fire} ON GOLD`, gold: `TAP ${fire} NOW`,
      early: 'TOO EARLY', success: 'QUICK RELOAD', watch: `HOLD ${fire} TO ZOOM`,
    };
    this.label.textContent = labels[phase];
    this.rail.hidden = beat?.progress == null;
    this.reward.textContent = phase === 'watch' ? '' : phase === 'early' ? 'NORMAL RELOAD'
      : phase === 'success' ? `${CLUSTER_BEAT.bonusSeconds} S SAVED` : `−${CLUSTER_BEAT.bonusSeconds} S`;
    if (phase === 'gold' && this.goldAt !== beat.start) {
      this.goldAt = beat.start;
      this.cue?.('gold');
    }
    if (phase === 'success' && this.successAt !== beat.start) {
      this.successAt = beat.start;
      this.cue?.('success');
    }
  }
}
