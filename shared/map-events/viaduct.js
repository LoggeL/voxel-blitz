// Valkyrie Viaduct collapse (Ironfjord, flag C): the headline levolution of
// the northern fjord corridor (`valkyrie-viaduct`, x 484..540, z 236, deck y36
// over deep glacial fjord water y22).
//
// Two combat demolition paths bring the central steel-arch span down for the
// rest of the round:
//   1. Pier demolition charges on the twin granite bank piers (4 s plant hold;
//      one charge arms a 30 s fuse, the second cuts what is left to 12 s; the
//      rival team can defuse in 5 s; in Breakthrough only the attackers may
//      plant while flag C's sector is active).
//   2. Heavy explosive damage against the piers and arch springings (1000
//      integrity pool on IRON_BRIDGE_RULES.supportDamage: 10 RX-8 rockets,
//      9 tank HE shells, 3 jet bombs or 7 AT mines; damaged banner at 50 %).
//
// Either path triggers a 4.5 s failing groan (`warning`, crossing immediately
// closed for bot drivers), then the over-water central span (`waterY: 22`)
// drops through the structural system (`Levolution.collapse`), crushing bodies
// and grounded hulls on the deck under kill key `viaduct` while keeping the
// deep central fjord `boat-lane` 100 % open for patrol boats and settling
// dry bank-side abutment rubble cover on the broken shore approaches.
//
// Pure data and helpers shared by the server, bots, HUD and FX.
import {
  ACCENT, ASPHALT, CONCRETE, DUST_SANDSTONE, MC_GLOWSTONE, METAL, PALE, RUST,
} from '../world/blocks.js';
import { defineMapEvent } from './define.js';
import { LEVOLUTION_RULES, LEVOLUTION_STAGE, levolutionStage } from './levolution.js';

/** Authoritative viaduct geometry (kept 1:1 with `VIADUCT_SPAN_SPEC` in fjord-sites/viaduct.js). */
const DECK_Y = 36;
const WATER_Y = 22;
const SPAN_BOX = Object.freeze({ x0: 502, y0: WATER_Y + 1, z0: 229, x1: 521, y1: 56, z1: 242 });
const CHARGE_POINTS = Object.freeze([
  Object.freeze({ id: 'west', x: 500, y: DECK_Y + 1, z: 236 }),
  Object.freeze({ id: 'east', x: 523, y: DECK_Y + 1, z: 236 }),
]);
const SUPPORTS = Object.freeze([
  Object.freeze({ id: 'west-pier', x0: 497, y0: WATER_Y, z0: 227, x1: 502, y1: DECK_Y + 2, z1: 244 }),
  Object.freeze({ id: 'east-pier', x0: 521, y0: WATER_Y, z0: 227, x1: 526, y1: DECK_Y + 2, z1: 244 }),
]);
const RUBBLE_ZONES = Object.freeze([
  Object.freeze({ id: 'west-deck-lip', x0: 498, x1: 501, z0: 230, z1: 241, rise: 2 }),
  Object.freeze({ id: 'east-deck-lip', x0: 522, x1: 525, z0: 230, z1: 241, rise: 2 }),
]);
const SPAN_MATERIALS = Object.freeze([ASPHALT, CONCRETE, METAL, RUST, PALE, ACCENT, MC_GLOWSTONE]);

const LEVOLUTION_STRUCTURE = Object.freeze({
  id: 'viaduct',
  crossing: 'valkyrie-viaduct',
  deckY: DECK_Y,
  waterY: WATER_Y,
  span: Object.freeze([SPAN_BOX]),
  sinks: Object.freeze([]),
  supports: SUPPORTS,
  heads: Object.freeze([
    Object.freeze({ x: 479.5, y: DECK_Y + 1.02, z: 236.5 }),
    Object.freeze({ x: 544.5, y: DECK_Y + 1.02, z: 236.5 }),
  ]),
  axis: 'x',
  fall: null,
  detect: Object.freeze([512, DECK_Y, 236]),
  materials: SPAN_MATERIALS,
});

const LEVOLUTION_CFG = Object.freeze({
  ...LEVOLUTION_RULES,
  warnMs: 4500,
  downMs: 6000,
  chunkCap: 28,
});

export const VIADUCT_TUNING = Object.freeze({
  charges: CHARGE_POINTS,
  fuse: Object.freeze({ oneMs: 30000, bothMs: 12000 }),
  integrity: 1000,
  rubble: Object.freeze({
    delayMs: 2500,
    zones: RUBBLE_ZONES,
    materials: Object.freeze([DUST_SANDSTONE, CONCRETE, METAL, RUST, ASPHALT]),
  }),
  breakthrough: Object.freeze({ flag: 'C' }),
  bots: Object.freeze({
    plantPriority: 6,
    plantSquad: 1,
    escortSquad: 1,
    guardRadius: 7,
    escortAlertM: 40,
    defusePriority: 9,
    defuseSquad: 1,
    range: 120,
    value: Object.freeze({ plant: 100, defuse: -100, cacheMs: 10000 }),
  }),
  levolution: Object.freeze({ structure: LEVOLUTION_STRUCTURE, rules: LEVOLUTION_CFG }),
});

/** Charge index (0 west, 1 east) of an interaction point id ('plant-west', 'defuse-east'), or -1. */
export const viaductChargeIndex = id =>
  VIADUCT_TUNING.charges.findIndex(c => typeof id === 'string' && id.endsWith(`-${c.id}`));

/** Decoded wire read model for HUD and FX: {phase, charges, mask, hasCharges, armed, failing, down}. */
export function viaductMapState(event) {
  if (!event || event.id !== 'viaduct') return null;
  const phase = event.phase;
  const mask = Array.isArray(event.extra) ? (event.extra[0] | 0) : 0;
  const charges = VIADUCT_TUNING.charges.map((_, i) => !!(mask & (1 << i)));
  const stage = levolutionStage(phase);
  return {
    phase,
    stage,
    mask,
    charges,
    hasCharges: mask !== 0,
    armed: phase === 'armed' && mask !== 0,
    damaged: stage === LEVOLUTION_STAGE.damaged && mask === 0,
    failing: stage === LEVOLUTION_STAGE.failing,
    down: stage >= LEVOLUTION_STAGE.down,
  };
}

const plant = c => ({
  id: `plant-${c.id}`, x: c.x, y: c.y, z: c.z, radius: 2.2, holdMs: 4000, teams: 'any', verb: 'Plant charge', glyph: 'charge',
});
const defuse = c => ({
  id: `defuse-${c.id}`, x: c.x, y: c.y, z: c.z, radius: 2.2, holdMs: 5000, teams: 'rival', verb: 'Defuse charge', glyph: 'charge', enabled: false,
});

export const VIADUCT_EVENT = defineMapEvent({
  id: 'viaduct',
  maps: ['fjord'],
  kind: 'levolution',
  name: 'Valkyrie Viaduct',
  short: 'VIADUCT',
  glyph: 'collapse',
  anchor: { x: 512, y: DECK_Y + 1, z: 236 },
  flag: 'C',
  big: true,
  repeat: null,
  breakthrough: true,
  durations: { armedMs: null, warningMs: LEVOLUTION_CFG.warnMs, activeMs: LEVOLUTION_CFG.downMs },
  points: VIADUCT_TUNING.charges.flatMap(c => [plant(c), defuse(c)]),
  targets: [{ id: 'supports', boxes: LEVOLUTION_STRUCTURE.supports, integrity: VIADUCT_TUNING.integrity }],
  killKeys: { viaduct: { label: 'VIADUCT', icon: 'collapse' } },
  texts: {
    'armed:damaged': { title: 'DAMAGED', detail: 'SUPPORTS HOLDING' },
    'armed:one': {
      title: 'PIER CHARGE ARMED',
      countdown: 'DETONATES IN',
      own: { detail: 'PLANT THE SECOND PIER CHARGE TO CUT THE FUSE TO 12 S' },
      enemy: { detail: 'DEFUSE THE CHARGE ON THE VIADUCT PIER' },
    },
    'armed:fuse': {
      title: 'BOTH CHARGES ARMED',
      countdown: 'DETONATES IN',
      own: { detail: 'HOLD THE VIADUCT PIERS' },
      enemy: { detail: 'DEFUSE THE CHARGES ON THE VIADUCT PIERS' },
    },
    'armed:defused': { title: 'CHARGE DEFUSED', countdown: 'DETONATES IN', detail: 'ONE CHARGE REMAINS ON THE VIADUCT' },
    'armed:queued': { title: 'COLLAPSE IMMINENT', detail: 'GET OFF THE SPAN', countdown: 'FALLS IN' },
    armed: { title: 'CHARGES ARMED', countdown: 'DETONATES IN' },
    'idle:defused': { title: 'CHARGES DEFUSED' },
    warning: { title: 'COLLAPSING', detail: 'GET OFF THE SPAN', countdown: 'FALLS IN' },
    'warning:charges': { title: 'CHARGES DETONATED', detail: 'SPAN FAILING · GET OFF THE VIADUCT', countdown: 'FALLS IN' },
    'warning:supports': { title: 'SUPPORTS FAILED', detail: 'SPAN FAILING · GET OFF THE VIADUCT', countdown: 'FALLS IN' },
    active: { title: 'DESTROYED', detail: 'NORTH LANE CUT · VEHICLES CROSS AT NORTH BRIDGE AND CITADEL' },
  },
  cues: {
    armed: { stinger: 'capture_start', enemy: 'under_attack' },
    warning: { stinger: 'ticket_low' },
    active: { stinger: 'neutralized' },
  },
  tuning: VIADUCT_TUNING,
});
