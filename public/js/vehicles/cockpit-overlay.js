// First-person cockpit dressing router: dedicated high-detail 3D interiors,
// live MFD/gauge instruments, HUD combiners, animated controls, and close-up
// mount sights for Conquest vehicles (jeep, jeep_at, plane, helicopter,
// transport, artillery, boat, aa) and lazily installed Titanfall walkers.
// VehicleView builds one only for the local player's own hull while its camera
// is first person, so other players and every exterior view keep the voxel
// model alone. Tank keeps its Hatch + Phosphor Periscope HUD (no 3D overlay).
// Presentation only. Design reference: docs/design/conquest/views/cockpit-reference.jpg.
import * as THREE from '../vendor/three.module.js';
import { isTitanType } from '../../../shared/titan-contract.js';
import { VEHICLE_HULL_VARIANTS } from '../../../shared/conquest-contract.js';
import { makeJeepCockpit } from './jeep-cockpit.js';
import { makePlaneCockpit } from './plane-cockpit.js';
import { makeHelicopterCockpit } from './helicopter-cockpit.js';
import { makeTransportCockpit } from './transport-cockpit.js';
import { makeArtilleryCockpit } from './artillery-cockpit.js';
import { makeBoatCockpit } from './boat-cockpit.js';
import { makeAaCockpit } from './aa-cockpit.js';

/** Dedicated per-hull first-person cockpit builders. */
const FACTORIES = {
  jeep: makeJeepCockpit,
  plane: makePlaneCockpit,
  helicopter: makeHelicopterCockpit,
  transport: makeTransportCockpit,
  artillery: makeArtilleryCockpit,
  boat: makeBoatCockpit,
  aa: makeAaCockpit,
};

// A hull variant inherits its base hull's cockpit unless it has its own
// (jeep_at -> jeep; artillery and aa have their own dedicated cockpits;
// tank stays without a 3D overlay per titanfall-model-budget-test).
for (const [variant, hull] of Object.entries(VEHICLE_HULL_VARIANTS)) {
  if (FACTORIES[hull] && !Object.hasOwn(FACTORIES, variant)) FACTORIES[variant] = FACTORIES[hull];
}

/** The hull frame of a titan model (its group), the overlay's reference instead of the swaying torso. */
export function titanHullFrame(group) {
  const ancestor = () => { let node = group.parent; while (node && !node.userData?.titanHull) node = node.parent; return node; };
  const pin = () => {
    const hull = ancestor();
    if (!hull) return false;
    group.matrixWorld.copy(hull.matrixWorld);
    group.matrixWorldNeedsUpdate = false;
    for (const child of group.children) child.updateMatrixWorld(true);
    return true;
  };
  group.updateMatrixWorld = function updateMatrixWorld(force) { if (!pin()) THREE.Group.prototype.updateMatrixWorld.call(this, force); };
  group.updateWorldMatrix = function updateWorldMatrix(parents, children) {
    if (parents) group.parent?.updateWorldMatrix(true, false);
    if (!pin()) THREE.Group.prototype.updateWorldMatrix.call(this, false, children);
  };
}

/** True when a hull type has first-person cockpit dressing. */
export const hasCockpitOverlay = type => Object.hasOwn(FACTORIES, type) || isTitanType(type);

/**
 * The titan cockpit (public/js/titanfall/titan-cockpit.js, installed by the lazily loaded
 * titanfall client): `build(type)` -> { group, update(row), dispose } or null. Without it a titan
 * has no overlay. Returns the previous builder.
 */
let titanCockpitBuilder = null;
export function setTitanCockpitBuilder(build) {
  const previous = titanCockpitBuilder;
  titanCockpitBuilder = typeof build === 'function' ? build : null;
  return previous;
}

/**
 * Build the first-person dressing for one hull type: `{ group, frame?, turretGroup?, update?, dispose }` or null.
 * The group is in hull metres (or turret metres when `frame === 'turret'`): parent it to
 * `model.turret` (if `frame === 'turret'`) or `model.body`. `options.team` paints the parts
 * that carry the hull's livery.
 */
export function makeCockpitOverlay(type, options = {}) {
  if (Object.hasOwn(FACTORIES, type)) return FACTORIES[type](options);
  if (isTitanType(type)) return titanCockpitBuilder?.(type) ?? null;
  return null;
}

/**
 * Representative cockpit overlays covering every cockpit shader family (textured
 * worn steel, tone-unmapped basic displays/needles/lamps, translucent HUD glass)
 * for VehicleView load-time shader compilation.
 */
export function warmupCockpitOverlays() {
  return [makeJeepCockpit(), makePlaneCockpit()];
}
