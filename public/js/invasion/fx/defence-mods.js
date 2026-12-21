// What the field modules (shared/invasion/tower-mods.js) add to a tower's model. Every builder returns
// geometry for the frames it hangs on: base (root of the tower), yaw (turning head), pitch (around the
// trunnion, forward -Z) and barrel (recoils with the gun). They share the tower's material.
import { merge } from '../units/kit.js';
import { P, box, capsule, cyl, torus, tube } from './defence-kit.js';

const BUILDERS = {
  mgturret: [
    // TWIN FEED: a second pair of barrels outside the first and a drum on either side.
    () => {
      const barrel = [], pitch = [box(P.olive, 1.16, 0.3, 0.62, { at: [0, -0.02, 0.0], bevel: 0.07 })];
      for (const s of [-1, 1]) {
        barrel.push(cyl(P.gun, 0.06, 1.02, { axis: 'z', at: [s * 0.42, 0, -0.9], seg: 10 }),
          cyl(P.steel, 0.095, 0.44, { axis: 'z', at: [s * 0.42, 0, -0.66], seg: 10 }),
          cyl(P.brass, 0.09, 0.13, { axis: 'z', at: [s * 0.42, 0, -1.36], seg: 10 }));
        pitch.push(cyl(P.gun, 0.34, 0.34, { axis: 'x', at: [s * 0.84, 0.04, 0.24], seg: 20, bevel: 0.06 }),
          torus(P.yellow, 0.3, 0.03, { axis: 'x', at: [s * 1.02, 0.04, 0.24], seg: 22 }),
          tube(P.brass, [s * 0.74, 0.2, 0.0], [s * 0.46, 0.08, -0.22], 0.065));
      }
      barrel.push(box(P.gun, 0.98, 0.09, 0.1, { at: [0, 0.06, -1.12], bevel: 0.02 }));
      return { pitch, barrel };
    },
    // FLAK FUSE: long barrels with cone brakes, and a range finder dish over the gun.
    () => {
      const barrel = [], pitch = [], yaw = [];
      for (const s of [-0.14, 0.14]) {
        barrel.push(cyl(P.steel, 0.07, 0.8, { axis: 'z', at: [s, 0, -1.6], seg: 10 }),
          cyl(P.gun, 0.125, 0.26, { axis: 'z', at: [s, 0, -2.02], seg: 12, bevel: 0.05 }),
          torus(P.hot, 0.1, 0.018, { axis: 'z', at: [s, 0, -2.16], seg: 16 }));
      }
      pitch.push(box(P.gun, 0.86, 0.12, 0.3, { at: [0, 0.4, 0.22], bevel: 0.04 }));
      for (const s of [-1, 1]) pitch.push(cyl(P.lens, 0.09, 0.06, { axis: 'z', at: [s * 0.4, 0.4, 0.05] }));
      yaw.push(tube(P.gun, [0, 3.5, 0.62], [0, 4.55, 0.74], 0.06),
        torus(P.steel, 0.42, 0.05, { axis: 'z', at: [0, 4.62, 0.66], seg: 26 }),
        torus(P.steel, 0.24, 0.035, { axis: 'z', at: [0, 4.62, 0.74], seg: 20 }),
        tube(P.steel, [-0.42, 4.62, 0.66], [0.42, 4.62, 0.66], 0.03),
        tube(P.steel, [0, 4.2, 0.66], [0, 5.04, 0.66], 0.03),
        cyl(P.lens, 0.07, 0.12, { axis: 'z', at: [0, 4.62, 0.44] }));
      return { yaw, pitch, barrel };
    },
  ],
  atturret: [
    // SABOT: a barrel half as long again in a ribbed sleeve, with an evacuator and a sight tower.
    () => {
      const barrel = [cyl(P.gun, 0.115, 1.5, { axis: 'z', at: [0, 0, -3.45], seg: 14 }),
        cyl(P.steel, 0.21, 0.5, { axis: 'z', at: [0, 0, -3.1], seg: 16, bevel: 0.07 }),
        cyl(P.steel, 0.16, 0.2, { axis: 'z', at: [0, 0, -4.18], seg: 14, bevel: 0.04 })];
      for (let i = 0; i < 5; i++) barrel.push(torus(P.copper, 0.135, 0.03, { axis: 'z', at: [0, 0, -3.5 - i * 0.13], seg: 16 }));
      const yaw = [box(P.gun, 0.46, 0.4, 0.66, { at: [-0.55, 3.92, 0.42], bevel: 0.1 }),
        cyl(P.lens, 0.14, 0.06, { axis: 'z', at: [-0.55, 3.94, 0.06], seg: 16 }),
        box(P.oliveDark, 1.5, 0.7, 0.6, { at: [0, 2.98, 1.62], bevel: 0.16 })];
      return { yaw, barrel };
    },
    // HE SHELLS: a fat short muzzle and a rack of ready rounds on the turret's back.
    () => {
      const barrel = [cyl(P.oliveDark, 0.29, 1.2, { axis: 'z', at: [0, 0, -2.0], seg: 18, bevel: 0.08 }),
        cyl(P.gun, 0.37, 0.5, { axis: 'z', at: [0, 0, -2.72], seg: 18, bevel: 0.1 }),
        torus(P.yellow, 0.36, 0.035, { axis: 'z', at: [0, 0, -2.45], seg: 24 })];
      const yaw = [box(P.gun, 2.0, 0.14, 0.95, { at: [0, 2.62, 1.86], bevel: 0.04 })];
      for (let i = 0; i < 5; i++) {
        const x = -0.78 + i * 0.39;
        yaw.push(cyl(P.olive, 0.15, 0.62, { at: [x, 3.0, 1.86], seg: 12, bevel: 0.03 }),
          cyl(P.brass, 0.155, 0.1, { at: [x, 2.76, 1.86], seg: 12 }), capsule(P.hot, 0.085, 0.12, { at: [x, 3.36, 1.86], seg: 8 }));
      }
      return { yaw, barrel };
    },
  ],
  tesla: [
    // LONG COIL: a wide outer crown on spokes and a mast above the orb.
    () => {
      const base = [torus(P.steel, 1.5, 0.12, { at: [0, 5.75, 0], seg: 44 }), torus(P.volt, 1.5, 0.045, { at: [0, 5.9, 0], seg: 44 }),
        cyl(P.gun, 0.05, 1.0, { at: [0, 7.2, 0], seg: 8 }), torus(P.volt, 0.24, 0.035, { at: [0, 7.45, 0], seg: 20 })];
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a);
        base.push(tube(P.brass, [c * 0.95, 5.88, s * 0.95], [c * 1.42, 5.77, s * 1.42], 0.05),
          cyl(P.ceramic, 0.11, 0.42, { at: [c * 1.5, 6.05, s * 1.5], seg: 10, bevel: 0.04 }));
      }
      return { base };
    },
    // OVERLOAD: four capacitor towers around the coil, bridged by copper bars.
    () => {
      const base = [torus(P.hot, 0.5, 0.04, { at: [0, 5.5, 0], seg: 28 })];
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        base.push(cyl(P.gun, 0.33, 0.3, { at: [x * 1.38, 0.22, z * 1.38], seg: 14, bevel: 0.05 }),
          cyl(P.ceramic, 0.27, 2.5, { at: [x * 1.38, 1.6, z * 1.38], seg: 16, bevel: 0.08 }),
          torus(P.hot, 0.29, 0.035, { at: [x * 1.38, 1.1, z * 1.38], seg: 18 }), torus(P.hot, 0.29, 0.035, { at: [x * 1.38, 1.7, z * 1.38], seg: 18 }),
          torus(P.hot, 0.29, 0.035, { at: [x * 1.38, 2.3, z * 1.38], seg: 18 }),
          cyl(P.brass, 0.3, 0.16, { at: [x * 1.38, 2.92, z * 1.38], seg: 14, bevel: 0.04 }),
          tube(P.copper, [x * 1.38, 3.0, z * 1.38], [x * 0.42, 3.9, z * 0.42], 0.06));
      }
      return { base };
    },
  ],
  flame: [
    // HIGH PRESSURE: one long lance in a cooling cage and a pump on the back.
    () => {
      const barrel = [cyl(P.gun, 0.14, 1.9, { axis: 'z', at: [0, 0.16, -1.5], seg: 14 }), cyl(P.brass, 0.21, 0.3, { axis: 'z', at: [0, 0.16, -2.5], seg: 16, bevel: 0.05 }),
        cyl(P.pilot, 0.12, 0.05, { axis: 'z', at: [0, 0.16, -2.66], seg: 14 })];
      for (let i = 0; i < 6; i++) barrel.push(torus(P.steel, 0.2, 0.025, { axis: 'z', at: [0, 0.16, -0.95 - i * 0.24], seg: 16 }));
      const yaw = [cyl(P.steel, 0.4, 0.95, { axis: 'x', at: [0, 4.0, 1.22], seg: 18, bevel: 0.1 }), torus(P.yellow, 0.41, 0.035, { axis: 'x', at: [0, 4.0, 1.22], seg: 22 }),
        cyl(P.lens, 0.13, 0.05, { axis: 'z', at: [0, 4.42, 0.98], seg: 14 }), tube(P.brass, [0.35, 4.25, 1.1], [0.4, 4.45, 0.2], 0.06)];
      return { yaw, barrel };
    },
    // NAPALM GEL: two glowing gel bottles on the head and wide spreader nozzles.
    () => {
      const yaw = [box(P.gun, 1.5, 0.14, 0.6, { at: [0, 3.55, 1.12], bevel: 0.04 })], barrel = [];
      for (const s of [-1, 1]) {
        yaw.push(capsule(P.gel, 0.3, 0.85, { at: [s * 0.42, 4.2, 1.16], seg: 16 }), torus(P.gun, 0.31, 0.04, { at: [s * 0.42, 3.95, 1.16], seg: 18 }),
          torus(P.gun, 0.31, 0.04, { at: [s * 0.42, 4.45, 1.16], seg: 18 }), tube(P.brass, [s * 0.42, 4.95, 1.16], [s * 0.5, 4.75, 0.3], 0.055));
        barrel.push(box(P.steel, 0.36, 0.14, 0.34, { at: [s * 0.24, -0.04, -1.62], bevel: 0.04 }), box(P.gel, 0.3, 0.05, 0.04, { at: [s * 0.24, -0.04, -1.8], bevel: 0.01 }));
      }
      return { yaw, barrel };
    },
  ],
  mortar: [
    // CLUSTER: six slim tubes bundled around the big one.
    () => {
      const barrel = [];
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + 0.5, x = Math.cos(a) * 0.4, y = Math.sin(a) * 0.4;
        barrel.push(cyl(P.gun, 0.125, 1.75, { axis: 'z', at: [x, y, -1.2], seg: 12 }), torus(P.hot, 0.125, 0.022, { axis: 'z', at: [x, y, -2.07], seg: 14 }));
      }
      for (const z of [-0.62, -1.62]) barrel.push(torus(P.yellow, 0.54, 0.045, { axis: 'z', at: [0, 0, z], seg: 28 }));
      return { barrel };
    },
    // HEAVY SHELL: a siege barrel with recoil springs and a crane that holds the next round.
    () => {
      const barrel = [cyl(P.oliveDark, 0.42, 2.2, { axis: 'z', at: [0, 0, -1.2], seg: 20, bevel: 0.08 }), cyl(P.gun, 0.5, 0.34, { axis: 'z', at: [0, 0, -2.3], seg: 20, bevel: 0.08 }),
        torus(P.hot, 0.42, 0.03, { axis: 'z', at: [0, 0, -2.49], seg: 26 })];
      for (const s of [-1, 1]) barrel.push(cyl(P.steel, 0.09, 1.3, { axis: 'z', at: [s * 0.56, 0, -0.95], seg: 10 }));
      const yaw = [tube(P.gun, [0.95, 1.1, 0.6], [0.95, 3.5, 0.6], 0.09), tube(P.gun, [0.95, 3.5, 0.6], [0.3, 3.9, 0.35], 0.07), tube(P.steel, [0.3, 3.9, 0.35], [0.3, 3.2, 0.35], 0.025),
        capsule(P.olive, 0.24, 0.55, { at: [0.3, 2.75, 0.35], seg: 14 }), torus(P.hot, 0.245, 0.03, { at: [0.3, 2.9, 0.35], seg: 18 })];
      return { yaw, barrel };
    },
  ],
  railgun: [
    // FAST CAPACITORS: radiator fins along the cradle and two turbine coolers on the back.
    () => {
      const yaw = [], pitch = [];
      for (const s of [-1, 1]) {
        yaw.push(cyl(P.gun, 0.46, 0.4, { axis: 'z', at: [s * 0.62, 4.0, 2.1], seg: 20, bevel: 0.07 }), torus(P.volt, 0.38, 0.035, { axis: 'z', at: [s * 0.62, 4.0, 2.33], seg: 24 }),
          tube(P.copper, [s * 0.62, 3.6, 2.0], [s * 0.72, 3.4, 0.7], 0.07));
        for (let i = 0; i < 6; i++) pitch.push(box(P.copper, 0.34, 0.62, 0.05, { at: [s * 0.62, 0.06, -0.86 + i * 0.2], bevel: 0.012 }));
      }
      return { yaw, pitch };
    },
    // OVERCHARGE: a second pair of rails outside the first, in glowing clamps.
    () => {
      const barrel = [], yaw = [];
      for (const s of [-1, 1]) {
        barrel.push(box(P.gun, 0.14, 0.34, 3.7, { at: [s * 0.55, 0, -2.6], bevel: 0.04 }), box(P.hot, 0.05, 0.07, 3.4, { at: [s * 0.46, 0, -2.6], bevel: 0.015 }),
          box(P.steel, 0.2, 0.42, 0.26, { at: [s * 0.55, 0, -4.35], bevel: 0.05 }));
        yaw.push(cyl(P.ceramic, 0.3, 1.5, { at: [s * 1.12, 3.3, 1.5], seg: 16, bevel: 0.08 }), torus(P.hot, 0.31, 0.035, { at: [s * 1.12, 3.0, 1.5], seg: 20 }),
          torus(P.hot, 0.31, 0.035, { at: [s * 1.12, 3.6, 1.5], seg: 20 }), tube(P.copper, [s * 1.12, 4.1, 1.5], [s * 0.6, 4.15, 0.2], 0.07));
      }
      for (let i = 0; i < 4; i++) barrel.push(torus(P.hot, 0.66, 0.045, { axis: 'z', at: [0, 0, -1.4 - i * 0.82], seg: 26 }));
      return { yaw, barrel };
    },
  ],
};

const FRAMES = ['base', 'yaw', 'pitch', 'barrel'];
const cache = new Map();

/** Merged geometry per frame of module `slot` (1 or 2), built once: { base?, yaw?, pitch?, barrel? } or null. */
export function modGeometry(kind, slot) {
  const key = `${kind}:${slot}`;
  if (cache.has(key)) return cache.get(key);
  const parts = BUILDERS[kind]?.[slot - 1]?.() ?? null;
  const out = parts && Object.fromEntries(FRAMES.filter(f => parts[f]?.length).map(f => [f, merge(parts[f])]));
  cache.set(key, out);
  return out;
}

export function disposeModGeometry() {
  for (const parts of cache.values()) for (const g of Object.values(parts ?? {})) g.dispose();
  cache.clear();
}
