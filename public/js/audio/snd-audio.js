// Search & Destroy. Use the same clock, countdown and blink as the world prop.
// No timers survive a defuse, a skipped frame, a replay or a round change.
import { chargeBlink } from '../fx/charge-model.js';

function position(row) {
  return [row.x, row.y, row.z].every(Number.isFinite) ? [row.x, row.y, row.z] : null;
}

export class SndAudio {
  constructor(sfx) {
    this.sfx = sfx;
    this.lastBeat = null;
  }

  handleEvent(ev, myId) {
    const own = myId != null && String(ev.id) === String(myId);
    switch (ev.kind) {
      case 'bomb_assigned':
      case 'bomb_pickup':
        if (own) this.sfx.fieldCue('bomb_pickup');
        break;
      case 'interaction_start':
        if (own) this.sfx.fieldCue('interaction_start', null, { action: ev.action });
        break;
      case 'bomb_drop': {
        const pos = position(ev);
        if (pos) this.sfx.fieldCue(ev.kind, pos);
        break;
      }
      case 'bomb_plant':
      case 'bomb_defuse':
        this.sfx.fieldCue(ev.kind);
        break;
      case 'bomb_explode': {
        const pos = position(ev);
        if (pos) this.sfx.explosion(pos, 'frag');
        break;
      }
    }
  }

  update(match, serverNow, nowMs, replaying) {
    const bomb = match?.bomb;
    if (replaying || match?.mode !== 'snd' || match.phase !== 'live'
      || bomb?.state !== 'planted' || !Number.isFinite(bomb.explodeAt)
      || !Number.isFinite(serverNow) || !Number.isFinite(nowMs) || bomb.explodeAt <= serverNow) {
      this.lastBeat = null;
      return;
    }
    const left = bomb.explodeAt - serverNow;
    const { periodMs, duty } = chargeBlink(left);
    const beat = Math.floor(nowMs / periodMs);
    const last = this.lastBeat;
    if (last?.fuse === bomb.explodeAt && last.periodMs === periodMs && last.beat === beat) return;
    this.lastBeat = { fuse: bomb.explodeAt, periodMs, beat };
    // Establish the phase silently on entry. Don't replay missed beats after a stall.
    if (!last || last.fuse !== bomb.explodeAt || nowMs % periodMs >= periodMs * duty) return;
    const pos = position(bomb);
    if (pos) this.sfx.fieldCue('bomb_tick', pos, { urgent: left <= 10000 });
  }
}
