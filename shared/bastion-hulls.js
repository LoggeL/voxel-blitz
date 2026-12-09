// Hit volumes of the Bastion enemy vehicles, in the hull's own frame: metres,
// origin at ground contact, forward = -Z. The server damages these boxes
// turned by the hull yaw (shared/player-hitboxes.js) and the client builds the
// models inside the same numbers, so what is visible is what can be hit.
// BASTION_ENEMIES.combatBox stays the axis-aligned movement, ram and
// structure footprint; it is not a hit volume.
// tools/bastion-model-test.mjs checks the models against these boxes.

const box = (id, center, half) => Object.freeze({ id, center: Object.freeze(center), half: Object.freeze(half) });
/**
 * A limb segment between two joints. `half` is [x, z] around the axis, `pad`
 * extends both ends and `swing` widens the fore/aft side for the walk cycle.
 */
const segment = (id, from, to, half, pad = 0, swing = 0) => Object.freeze({
  id, from: Object.freeze(from), to: Object.freeze(to), half: Object.freeze(half), pad, swing,
});
const mirrored = (build) => [build(-1, 'l'), build(1, 'r')];

/** Walker leg joints (rest pose) shared by the hit volumes and the gait. */
export const WALKER_LEGS = Object.freeze([[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => Object.freeze({
  id: `${sz < 0 ? 'f' : 'r'}${sx < 0 ? 'l' : 'r'}`, side: sx, end: sz,
  hip: Object.freeze([sx * 0.80, 2.15, sz * 0.80]),
  knee: Object.freeze([sx * 1.34, 1.52, sz * 1.12]),
  ankle: Object.freeze([sx * 1.32, 0.28, sz * 1.20]),
  // Diagonal pairs step together (trot).
  phase: sx === sz ? 0 : 0.5,
})));

/** Walk cycle: half stride and foot lift in metres. */
export const WALKER_GAIT = Object.freeze({ stride: 0.24, lift: 0.12 });

export const BASTION_HULLS = Object.freeze({
  buggy: Object.freeze([
    box('body', [0, 0.72, 0.02], [0.74, 0.30, 1.40]),
    ...[[-0.92, -0.98], [0.92, -0.98], [-0.92, 0.96], [0.92, 0.96]].map(([x, z], i) =>
      box(`wheel${i}`, [x, 0.49, z], [0.19, 0.49, 0.50])),
    // The open roll cage: driver and gun mount, the roof frame and its bars.
    // Rounds pass through the empty windows.
    box('driver', [-0.30, 1.22, 0.0], [0.20, 0.33, 0.34]),
    box('seats', [0, 1.08, 0.44], [0.52, 0.28, 0.13]),
    box('roof', [0, 1.56, 0.18], [0.70, 0.07, 0.66]),
    ...mirrored((s, n) => box(`screen_${n}`, [s * 0.68, 1.07, 0.05], [0.05, 0.10, 0.32])),
    ...mirrored((s, n) => segment(`pillar_front_${n}`, [s * 0.66, 0.82, -0.55], [s * 0.63, 1.56, -0.42], [0.07, 0.07], 0.04)),
    ...mirrored((s, n) => segment(`pillar_rear_${n}`, [s * 0.66, 0.82, 0.82], [s * 0.63, 1.56, 0.78], [0.07, 0.07], 0.04)),
    ...mirrored((s, n) => segment(`brace_rear_${n}`, [s * 0.57, 0.95, 1.30], [s * 0.63, 1.54, 0.78], [0.06, 0.06], 0.04)),
    ...mirrored((s, n) => segment(`brace_side_${n}`, [s * 0.65, 0.82, 0.30], [s * 0.63, 1.54, -0.40], [0.05, 0.05], 0.04)),
    box('receiver', [0.06, 1.79, 0.15], [0.22, 0.17, 0.35]),
    box('barrel', [0, 1.845, -0.52], [0.08, 0.10, 0.34]),
    box('ram', [0, 0.66, -1.52], [0.92, 0.24, 0.18]),
    box('engine', [0, 0.98, 1.34], [0.62, 0.35, 0.28]),
  ]),
  apc: Object.freeze([
    box('lower', [0, 1.05, 0.02], [1.08, 0.46, 1.92]),
    box('nose', [0, 1.02, -1.94], [0.94, 0.36, 0.16]),
    box('glacis', [0, 1.55, -1.45], [0.95, 0.20, 0.29]),
    box('upper', [0, 1.68, 0.28], [0.98, 0.22, 1.48]),
    ...[[-1.18, -1.22], [1.18, -1.22], [-1.18, 1.24], [1.18, 1.24]].map(([x, z], i) =>
      box(`wheel${i}`, [x, 0.63, z], [0.23, 0.63, 0.66])),
    box('turret', [0, 2.07, -0.15], [0.62, 0.25, 0.64]),
    box('tubes', [0, 2.12, -1.02], [0.44, 0.16, 0.38]),
    box('beacon', [0.55, 1.95, 1.40], [0.13, 0.12, 0.13]),
  ]),
  walker: Object.freeze([
    box('torso', [0, 2.75, -0.04], [1.14, 0.80, 1.14]),
    box('cupola', [0, 3.60, -0.55], [0.55, 0.15, 0.46]),
    ...mirrored((s, n) => box(`pod_${n}`, [s * 1.36, 2.88, -0.72], [0.27, 0.30, 0.82])),
    box('mortar', [0, 3.86, 0.48], [0.32, 0.39, 0.42]),
    box('core', [0, 2.70, 1.22], [0.50, 0.45, 0.22]),
    box('pelvis', [0, 2.09, 0], [0.82, 0.19, 0.82]),
    ...WALKER_LEGS.flatMap(leg => [
      segment(`thigh_${leg.id}`, leg.hip, leg.knee, [0.26, 0.24], 0.14, WALKER_GAIT.stride * 0.3),
      segment(`shin_${leg.id}`, leg.knee, leg.ankle, [0.22, 0.20], 0.08, WALKER_GAIT.stride * 0.55),
      box(`foot_${leg.id}`, [leg.ankle[0], 0.22, leg.ankle[2] - 0.02], [0.30, 0.22, 0.45 + WALKER_GAIT.stride]),
    ]),
  ]),
});
