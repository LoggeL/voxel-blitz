// Valkyrie Viaduct collapse in the world (Ironfjord, flag C): presentation
// only, driven by `map_event` events and decoded `ev` rows.
//
// Combines the steel levolution `BridgeFx` voices (groans, rising camera shake,
// grit raining off the deck, collapse rumble and fjord water bursts) with:
//   armed    fuse beep at each planted granite pier charge (faster under 10 s)
//   warning  twin pier demolition blasts when charges detonate + steel groan
//   active   arctic snow/frost dust plume, steel shear sparks, glacial fjord
//            water geyser bursts, and lingering cold mist over the broken span
import { VIADUCT_TUNING, viaductMapState } from '../../../../shared/map-events/viaduct.js';
import { levolutionFx } from './levolution.js';

export const VIADUCT_FX_RULES = Object.freeze({
  beepMs: 1000,
  beepFastMs: 400,
  fastUnderMs: 10000,
  blastTrauma: 0.7,
  blastRangeM: 320,
  snowTint: Object.freeze([0.84, 0.9, 0.96]),
  mistRate: 14,
  mistScale: 4.2,
  mistLifeS: 12,
});

const BASE = levolutionFx({ material: 'metal' });
const SPAN = VIADUCT_TUNING.levolution.structure.span[0];
const DECK_Y = VIADUCT_TUNING.levolution.structure.deckY;
const WATER_Y = VIADUCT_TUNING.levolution.structure.waterY;
const MID = Object.freeze([(SPAN.x0 + SPAN.x1 + 1) / 2, DECK_Y + 0.5, (SPAN.z0 + SPAN.z1 + 1) / 2]);

const nowClock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const perKit = new WeakMap();
const stateOf = kit => {
  let s = perKit.get(kit);
  if (!s) perKit.set(kit, s = { lastBeep: 0, mistUntil: 0 });
  return s;
};

const acrossSpan = y => () => [
  SPAN.x0 + 4 + Math.random() * Math.max(1, SPAN.x1 - SPAN.x0 - 8),
  y,
  SPAN.z0 + 1 + Math.random() * Math.max(1, SPAN.z1 - SPAN.z0 - 2),
];

export const VIADUCT_FX = Object.freeze({
  onEvent(ev, kit) {
    const st = stateOf(kit);
    if (!ev.note && ev.phase === 'warning' && ev.reason === 'charges') {
      // Twin demolition charges blow both granite piers as the steel arch begins to fail.
      for (const c of VIADUCT_TUNING.charges) {
        const at = [c.x, c.y + 0.5, c.z];
        kit.sound.blast(at, 'bomb');
        kit.puff('fire', at, { count: 28, scale: 3.4, speed: 3.2, life: 1.4 });
        kit.puff('spark', at, { count: 24, speed: 2.2, life: 1.1 });
        kit.puff('debris', at, { count: 22, scale: 2, speed: 2 });
      }
      kit.shake(MID, VIADUCT_FX_RULES.blastTrauma, VIADUCT_FX_RULES.blastRangeM);
    }
    if (!ev.note && ev.phase === 'active') {
      // Arctic snow/frost dust cloud, steel shear sparks and glacial fjord water geyser.
      kit.audio?.fieldCue?.('water_burst', [MID[0], WATER_Y + 2, MID[2]], { size: 1.6 });
      for (let i = 0; i < 12; i++) {
        kit.puff('smoke', acrossSpan(DECK_Y - 2)(), {
          count: 5, scale: 3.4, speed: 1.7, life: 2.2, color: VIADUCT_FX_RULES.snowTint, alpha: 0.72,
        });
      }
      for (let i = 0; i < 8; i++) {
        kit.puff('spark', acrossSpan(DECK_Y + 1)(), { count: 8, speed: 2.4, life: 1.1 });
        kit.puff('water', acrossSpan(WATER_Y + 0.8)(), { count: 10, scale: 2.2, speed: 2.2, life: 1.4 });
      }
      kit.emitter('viaduct:mist', {
        kind: 'smoke',
        pos: acrossSpan(WATER_Y + 2.5),
        rate: VIADUCT_FX_RULES.mistRate,
        params: { scale: VIADUCT_FX_RULES.mistScale, color: VIADUCT_FX_RULES.snowTint, alpha: 0.36, speed: 0.65, life: 2 },
      });
      st.mistUntil = nowClock() + VIADUCT_FX_RULES.mistLifeS * 1000;
    }
    // Suppress BridgeFx 'damaged' groan when armed only by planting charges (no structural damage yet).
    if (!ev.note && ev.phase === 'armed' && ev.reason && ev.reason !== 'damaged') {
      return true;
    }
    return BASE.onEvent(ev, kit);
  },

  sync(event, kit, opts) {
    BASE.sync(event, kit, opts);
    const s = viaductMapState(event);
    const st = stateOf(kit);
    const now = nowClock();
    if (s?.armed && Number.isFinite(event.leftMs)) {
      const every = event.leftMs < VIADUCT_FX_RULES.fastUnderMs ? VIADUCT_FX_RULES.beepFastMs : VIADUCT_FX_RULES.beepMs;
      if (now - st.lastBeep >= every) {
        st.lastBeep = now;
        VIADUCT_TUNING.charges.forEach((c, i) => {
          if (s.charges[i]) kit.audio?.atMineArm?.([c.x, c.y + 0.4, c.z]);
        });
      }
    }
    if (st.mistUntil && now >= st.mistUntil) {
      st.mistUntil = 0;
      kit.stopEmitter('viaduct:mist');
    }
  },

  update(dt, kit) {
    BASE.update(dt, kit);
    const st = perKit.get(kit);
    if (st?.mistUntil && nowClock() >= st.mistUntil) {
      st.mistUntil = 0;
      kit.stopEmitter('viaduct:mist');
    }
  },

  end(kit, id) {
    BASE.end(kit, id);
    kit.stopEmitter('viaduct:mist');
    const st = perKit.get(kit);
    if (st) { st.lastBeep = 0; st.mistUntil = 0; }
  },

  clear(kit) {
    BASE.clear(kit);
    kit.stopEmitter('viaduct:mist');
    perKit.delete(kit);
  },
});
