/**
 * How each Iron Choir unit type sounds while it lives: size class, gait and its sustained loop.
 *
 *   size    1 = a man-sized frame; scales pitch and weight of steps, shots and deaths
 *   gait    walk | gallop | crawl | boss | fly | treads
 *   stride  metres of travel per footfall (walk, gallop, crawl, boss)
 *   loop    servo | buzz | turbine | rotor | treads; f = base frequency in Hz
 *   range   metres at which its steps and loop are gone
 */
import { UNIT_IDS, unitDef } from '../../../../shared/invasion/units/index.js';

const P = (size, gait, stride, loop, f, range, extra = {}) => Object.freeze({ size, gait, stride, loop, f, range, ...extra });

export const PROFILES = Object.freeze({
  mite: P(0.35, 'crawl', 0.34, 'servo', 980, 28, { melee: 'bite' }),
  acolyte: P(1, 'walk', 0.9, 'servo', 420, 40),
  scythe: P(1, 'walk', 1.25, 'servo', 520, 42, { melee: 'blade' }),
  moth: P(0.4, 'fly', 0, 'buzz', 235, 60),
  bellringer: P(1.1, 'walk', 0.95, 'servo', 390, 45, { bell: true }),
  warden: P(1.25, 'walk', 0.85, 'servo', 300, 48),
  hound: P(0.8, 'gallop', 1.5, 'servo', 620, 48, { melee: 'bite' }),
  cantor: P(1.2, 'walk', 0.85, 'servo', 335, 48),
  deacon: P(1.2, 'walk', 0.95, 'servo', 360, 52, { jet: true }),
  sexton: P(2, 'walk', 1.1, 'servo', 172, 90, { melee: 'drill' }),
  stilt: P(3.4, 'walk', 2.3, 'servo', 112, 150),
  ark: P(3, 'fly', 0, 'turbine', 92, 210),
  censer: P(1.9, 'walk', 1, 'servo', 195, 85, { bell: true }),
  matins: P(3, 'fly', 0, 'turbine', 101, 255, { jet: true, bell: true }),
  pallbearer: P(3.2, 'walk', 1.9, 'servo', 91, 150),
  gargoyle: P(1.2, 'fly', 0, 'buzz', 211, 78),
  aerodrome: P(2.4, 'walk', 1, 'servo', 85, 100),
  clapper: P(.7, 'walk', 1, 'servo', 133, 34, { bell: true }),
  vesper: P(2.4, 'fly', 0, 'turbine', 158, 264, { jet: true }),
  seraph: P(2, 'fly', 0, 'rotor', 128, 210),
  plowshare: P(3, 'treads', 0, 'treads', 72, 170, { melee: 'ram' }),
  abbot: P(4.2, 'treads', 0, 'treads', 52, 210),
  organist: P(4.5, 'walk', 1.25, 'servo', 82, 210, { pipes: true }),
  cathedral: P(10, 'boss', 3.3, 'servo', 41, 430, { pipes: true, bell: true }),
  basilica: P(8, 'treads', 0, 'treads', 38, 380),
  refectory: P(8, 'treads', 0, 'turbine', 46, 380),
  vigil: P(1.6, 'walk', 1, 'servo', 240, 60),
  aegis: P(2.2, 'walk', 1, 'servo', 96, 45),
  bulwark: P(1.8, 'walk', 1, 'servo', 210, 55),
  pod: P(3, 'fly', 0, 'turbine', 70, 190, { jet: true }),
  mason: P(1.4, 'walk', 0.9, 'servo', 280, 55),
  candle: P(0.3, 'fly', 0, 'buzz', 420, 55),
  zealot: P(1, 'walk', 0.85, 'servo', 470, 45),
  tithe: P(0.9, 'walk', 0.62, 'servo', 560, 60),
  rosary: P(1.7, 'treads', 0, 'treads', 104, 85, { melee: 'ram' }),
  mimic: P(1.1, 'crawl', 0.75, 'servo', 350, 38, { melee: 'bite' }),
  evensong: P(9, 'fly', 0, 'rotor', 46, 260),
  requiem: P(12, 'fly', 0, 'turbine', 34, 420),
  gravitor: P(5, 'walk', 0, 'turbine', 40, 260),
  carillon: P(2.4, 'treads', 0, 'treads', 88, 130, { bell: true }),
  templar: P(1.8, 'walk', 0.85, 'servo', 205, 80),
});

const derived = new Map();

/** Profile of a unit def (or type code / id). Types without a row are derived from their height. */
export function profileFor(defOrId) {
  const def = typeof defOrId === 'object' ? defOrId : unitDef(defOrId);
  if (!def) return null;
  const own = PROFILES[def.id];
  // A unit grown or shrunk by a litany sounds its size: the small ones squeak, the large ones rumble.
  const grown = def.eliteScale ?? 1;
  if (own && (grown >= 1.6 || grown < 0.95)) {
    const key = `${def.id}*${grown}`;
    let sized = derived.get(key);
    if (!sized) derived.set(key, sized = Object.freeze({ ...own, size: Math.max(0.3, own.size * grown * grown), f: own.f / grown, stride: own.stride * grown, range: own.range * Math.max(0.8, grown) }));
    return sized;
  }
  if (own) return own;
  let p = derived.get(def.id);
  if (!p) {
    const size = Math.max(0.35, (def.height || 2) / 2);
    p = def.nav === 'air' ? P(size, 'fly', 0, 'turbine', 180 / Math.sqrt(size), 120)
      : P(size, 'walk', 0.5 + size * 0.5, 'servo', 420 / Math.sqrt(size), 30 + size * 30);
    derived.set(def.id, p);
  }
  return p;
}

export const PROFILED_IDS = Object.freeze(UNIT_IDS.slice());
