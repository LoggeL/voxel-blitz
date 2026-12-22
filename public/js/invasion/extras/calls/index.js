/**
 * Extra 'calls', client side: the sounds of BELL DROP, FREIGHT 404, DECOY REGIMENT and HORNETS, and the notice for whoever
 * stood on the track. What the calls look like is in ../../support/{bell,freight,decoys,hornets,toll}.js, the second page of the hotbar in ../../build/.
 */
import { BELL, DECOY_TANK, decoySpot, freightRunMs } from '../../../../../shared/invasion/extras/calls.js';

const NOTICE_S = 4.2, STYLE = '/styles/invasion-x-calls.css';
/** The railway writes to you. */
const NOTICES = Object.freeze([
  ['STRUCK BY FREIGHT 404', 'THE RAILWAY ACCEPTS NO LIABILITY'],
  ['STRUCK BY FREIGHT 404', 'THIS DELAY WILL BE CHARGED TO YOU'],
  ['STRUCK BY FREIGHT 404', 'PLEASE STAND BEHIND THE YELLOW LINE'],
  ['STRUCK BY FREIGHT 404 AGAIN', 'YOUR CARD HAS BEEN STAMPED'],
]);

export function create(ctx) {
  const doc = globalThis.document, trains = new Map(), bells = new Map(), decoys = new Map(), buzz = [0, 0, 0, 0, 0, 0], gates = new Map();
  let link = null, card = null, until = 0, struck = 0;
  const now = () => performance.now() / 1000;
  const sound = (name, pos, options) => ctx.sound?.(name, pos, options);
  function gate(key, gap) {
    const t = now();
    if (t - (gates.get(key) ?? -99) < gap) return false;
    if (gates.size > 200) gates.clear();
    gates.set(key, t);
    return true;
  }
  if (doc?.head) {
    link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE;
    doc.head.appendChild(link);
  }

  function notice() {
    if (!doc?.body) return;
    if (!card) {
      card = doc.createElement('div');
      card.className = 'invx-calls-notice';
      card.setAttribute('role', 'status');
      card.append(doc.createElement('b'), doc.createElement('span'));
      (doc.getElementById('hud') ?? doc.body).appendChild(card);
    }
    const [head, small] = NOTICES[struck === 0 ? 0 : struck % 3 === 0 ? 3 : struck % 3];
    struck++;
    card.children[0].textContent = head;
    card.children[1].textContent = small;
    card.classList.remove('is-on');
    void card.offsetWidth;
    card.classList.add('is-on');
    until = now() + NOTICE_S;
  }

  const spot = (serial, i) => {
    const row = decoys.get(serial);
    if (!row) return null;
    const [x, z] = decoySpot(row[0], row[2], row[3], i);
    return [x, row[1] + 1, z];
  };
  const far = { cat: 'whistle', ref: 40, max: 450, rolloff: 0.7, priority: 2.5 };
  const handlers = {
    sup_bellw: ([, , x, y, z, ms]) => { const s = Math.min(4, ms / 1000); sound('callsBellFall', [x, y + 4, z], { ...far, args: [s], gain: 0.95, delay: ms / 1000 - s, travel: false }); },
    sup_toll([, serial, x, y, z, , , impact]) {
      if (impact) { bells.set(serial, 0); sound('callsToll', [x, y + 2, z], { cat: 'boss', gain: 1, ref: 55, max: 520, rolloff: 0.7, priority: 4 }); return; }
      const rings = (bells.get(serial) ?? 0) + 1;
      bells.set(serial, rings);
      sound('callsRing', [x, y + 2, z], { cat: 'boss', args: [Math.min(BELL.ring.max, rings)], gain: 0.85, ref: 26, max: 300, rolloff: 0.8, priority: 2.5 });
    },
    sup_bellx: ([, serial, x, y, z]) => { bells.delete(serial); sound('callsBellBurst', [x, y + 2, z], { cat: 'boom', gain: 0.9, ref: 24, max: 280, priority: 2.5 }); },
    sup_thud: ([, n, x, y, z]) => { if (gate('thud', 0.12)) sound('callsSlap', [x, y, z], { args: [(ctx.units?.get?.(n)?.def.radius ?? 0.5) > 0.9], gain: 0.4, ref: 10, max: 110 }); },
    sup_rails([, serial, x0, z0, x1, z1, ms, heights]) {
      const y = heights?.[0] ?? 0, mouth = [x0, y + 3, z0], middle = [(x0 + x1) / 2, y + 1, (z0 + z1) / 2];
      sound('callsRails', middle, { gain: 0.7, ref: 30, max: 220, priority: 1.6 });
      trains.set(serial, { mouth, line: [x0, y, z0, x1, z1], depart: now() + ms / 1000, horn: false, run: false });
    },
    sup_late: ([, serial, ms]) => { const t = trains.get(serial); if (t) t.depart += ms / 1000; },
    sup_slap: ([, , , x, y, z, heavy]) => { if (gate('slap', 0.07)) sound('callsSlap', [x, y, z], { args: [!!heavy], cat: 'boom', gain: 0.7, ref: 14, max: 170, priority: 1.6 }); },
    sup_bonk([, , id]) {
      if (String(id) === String(ctx.selfId)) { sound('callsBonk', null, { gain: 0.8, priority: 4, cat: 'alert' }); notice(); return; }
      const row = ctx.players?.find?.(p => String(p?.id) === String(id));
      if (row && Number.isFinite(row.x)) sound('callsBonk', [row.x, row.y + 1, row.z], { gain: 0.7, ref: 12, max: 110 });
    },
    sup_derail([, serial]) {
      const t = trains.get(serial);
      if (!t) return;
      trains.delete(serial);
      const [x0, y, z0, x1, z1] = t.line;
      sound('callsDerail', [(x0 + x1) / 2, y + 2, (z0 + z1) / 2], { cat: 'boom', gain: 1, ref: 40, max: 420, rolloff: 0.8, priority: 3.5 });
    },
    sup_decoyw: ([, , x, y, z, ms]) => { const s = Math.min(2.2, ms / 1000); sound('whistle', [x, y + 2, z], { ...far, ref: 22, max: 220, args: [s, 3], gain: 0.6, delay: ms / 1000 - s, travel: false }); },
    sup_decoys([, serial, x, y, z, yaw256]) { decoys.set(serial, [x, y, z, yaw256 / 128 * Math.PI]); sound('callsPump', [x, y + 1, z], { gain: 0.8, ref: 18, max: 150, priority: 1.6 }); },
    sup_poke([, serial, i]) { const at = spot(serial, i); if (at && gate(`poke${serial}`, 0.1)) sound('callsPoke', at, { gain: 0.45, ref: 9, max: 75 }); },
    sup_pop([, serial, i]) { const at = spot(serial, i); if (at) sound('callsSqueal', at, { args: [i === DECOY_TANK], gain: 0.75, ref: 16, max: 150, priority: 1.8 }); },
    sup_fuse([, serial, ms]) { const at = spot(serial, DECOY_TANK); if (at) sound('callsFuse', at, { args: [ms / 1000], gain: 0.9, ref: 18, max: 150, priority: 2 }); },
    sup_sag([, serial]) { const at = spot(serial, DECOY_TANK); if (at) sound('callsSag', at, { gain: 0.55, ref: 12, max: 90 }); decoys.delete(serial); },
    sup_hivew: ([, , x, y, z, ms]) => { const s = Math.min(1.8, ms / 1000); sound('whistle', [x, y + 2, z], { ...far, ref: 22, max: 220, args: [s, 3], gain: 0.6, delay: ms / 1000 - s, travel: false }); },
    sup_hive: ([, , x, y, z, ms]) => { sound('callsSlap', [x, y, z], { args: [true], gain: 0.6, ref: 14, max: 130 }); sound('callsHive', [x, y + 1, z], { gain: 0.8, ref: 15, max: 140, priority: 1.6, delay: ms / 1000 }); },
    sup_sting: ([, , , x, y, z, lost]) => { if (gate('sting', lost ? 0.05 : 0.13)) sound('callsSting', [x, y, z], { gain: 0.4, ref: 8, max: 70, priority: 0.6 }); },
    sup_hivex([, , packs]) { const p = packs?.[0]; if (p) sound('callsHivePops', [p[0], p[1], p[2]], { cat: 'boom', gain: 0.7, ref: 14, max: 140 }); },
  };
  return {
    onEvent(entry) { handlers[entry?.[0]]?.(entry); },
    update() {
      const t = now(), eye = ctx.camera?.position;
      for (const [serial, train] of trains) {
        if (!train.horn && t > train.depart - 1.75) { train.horn = true; sound('callsHorn', train.mouth, { cat: 'alert', gain: 0.95, ref: 45, max: 480, rolloff: 0.7, priority: 3.5, travel: false }); }
        if (t < train.depart - 0.2) continue;
        const [x0, y, z0, x1, z1] = train.line, length = Math.hypot(x1 - x0, z1 - z0) || 1, seconds = freightRunMs(length) / 1000;
        // The whole pass from the point of the line nearest to the listener.
        const k = eye ? Math.max(0, Math.min(1, ((eye.x - x0) * (x1 - x0) + (eye.z - z0) * (z1 - z0)) / (length * length))) : 0.5;
        sound('callsTrain', [x0 + (x1 - x0) * k, y + 2, z0 + (z1 - z0) * k], { cat: 'boss', args: [seconds], gain: 1, ref: 22, max: 330, rolloff: 0.85, priority: 3.5 });
        trains.delete(serial);
      }
      if (card && until && t > until) { until = 0; card.classList.remove('is-on'); }
    },
    onState(state) {
      const rows = state?.calls?.hornets?.active ?? null, t = now();
      for (const row of rows ?? []) for (let i = 0; i < 6; i++) {
        const p = row[6]?.slice(i * 5, i * 5 + 4);
        if (!p?.[3] || t < buzz[i]) continue;
        buzz[i] = t + 0.8 + i * 0.02;
        sound('callsBuzz', [p[0], p[1], p[2]], { gain: 0.42, ref: 11, max: 95, priority: 0.9 });
      }
    },
    dispose() { link?.remove(); card?.remove(); card = null; trains.clear(); bells.clear(); decoys.clear(); gates.clear(); },
  };
}
