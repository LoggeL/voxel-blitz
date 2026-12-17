// ZEALOT: cheap Iron Choir spray infantry. The shared biped rig in a hurry: a screaming bone mask under an
// oxblood hood, a cloth sash, a belt-fed rifle held at the hip and a brass-strapped ammunition box on the
// back, glowing at its seams. 9 parts: the biped's seven plus the rifle (`gun`, on the right arm) and the
// pack (`pack`, on the body); each flies off when its zone breaks.
import { kit as K } from '../kit.js';
import { biped, bipedPose, rifle } from './_rig.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Bake an emissive geometry at a lower albedo, so its glow stays orange under tone mapping. */
function deepen(g, k) {
  const m = K.merge([g]), c = m.getAttribute('color');
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k, c.getY(i) * k * 0.72, c.getZ(i) * k * 0.5);
  return m;
}

function head(geo) {
  return [
    geo.box(0.25, 0.3, 0.27, { at: [0, 1.74, 0], bevel: 0.1, seg: 2 }),
    // Hood over the crown and down the back of the neck.
    geo.box(0.31, 0.2, 0.34, { mat: 'cloth', at: [0, 1.83, 0.05], bevel: 0.06 }),
    geo.box(0.26, 0.26, 0.1, { mat: 'cloth', at: [0, 1.66, 0.17], bevel: 0.04 }),
    // The mask: two wide eye slits and an open, shouting mouth.
    deepen(geo.slit(0.06, 0.035, { at: [-0.06, 1.77, -0.14], d: 0.04, rot: [0, 0, 0.25] }), 0.6),
    deepen(geo.slit(0.06, 0.035, { at: [0.06, 1.77, -0.14], d: 0.04, rot: [0, 0, -0.25] }), 0.6),
    geo.box(0.11, 0.09, 0.06, { mat: 'dark', at: [0, 1.65, -0.14], bevel: 0.025 }),
    geo.torus(0.13, 0.018, { at: [0, 1.62, 0], seg: 18, tubeSeg: 4 }),
  ];
}

/** Cloth sash across the chest, a brass belt buckle and a strap of rounds around the waist. */
function sash(geo) {
  const list = [
    geo.tube([-0.2, 1.52, -0.17], [0.22, 1.12, -0.18], 0.045, { mat: 'cloth', seg: 6 }),
    geo.cyl(0.05, 0.03, { mat: 'brass', axis: 'z', at: [0.0, 1.32, -0.19], seg: 10 }),
    geo.box(0.5, 0.04, 0.36, { mat: 'cloth', at: [0, 1.0, 0], bevel: 0.015 }),
  ];
  for (let i = 0; i < 4; i++) list.push(geo.cyl(0.022, 0.06, { mat: 'brass', at: [-0.15 + i * 0.1, 1.0, -0.19], seg: 6 }));
  return list;
}

function gunGeometry(geo) {
  return [
    rifle(K),
    // A drum under the receiver, and a wide brass muzzle brake: all noise.
    geo.cyl(0.075, 0.1, { mat: 'dark', axis: 'x', at: [0.12, 1.16, -0.45], seg: 12 }),
    geo.torus(0.075, 0.012, { mat: 'brass', axis: 'x', at: [0.18, 1.16, -0.45], seg: 12, tubeSeg: 3 }),
    geo.cone(0.075, 0.14, { mat: 'brass', axis: 'z', at: [0.12, 1.28, -1.12], seg: 8 }),
  ];
}

function packGeometry(geo) {
  const list = [
    geo.box(0.38, 0.44, 0.22, { mat: 'steel', at: [0, 1.36, 0.36], bevel: 0.05, seg: 2 }),
    geo.box(0.4, 0.05, 0.24, { mat: 'brass', at: [0, 1.5, 0.36], bevel: 0.015 }),
    geo.box(0.4, 0.05, 0.24, { mat: 'brass', at: [0, 1.22, 0.36], bevel: 0.015 }),
    geo.cyl(0.03, 0.06, { mat: 'dark', at: [0.12, 1.6, 0.36], seg: 8 }),
    // Glowing seams: the loaded cells show through the back of the box.
    geo.slit(0.045, 0.3, { mat: 'core', at: [-0.09, 1.36, 0.475], d: 0.03 }),
    geo.slit(0.045, 0.3, { mat: 'core', at: [0.09, 1.36, 0.475], d: 0.03 }),
    // The belt that feeds the rifle: around the right hip.
    geo.tube([0.2, 1.42, 0.3], [0.33, 1.34, 0.05], 0.028, { mat: 'brass', seg: 5 }),
    geo.tube([0.33, 1.34, 0.05], [0.24, 1.2, -0.3], 0.028, { mat: 'brass', seg: 5 }),
  ];
  return list.map((g, i) => (i === 4 || i === 5 ? deepen(g, 0.6) : g));
}

export default {
  id: 'zealot',
  build(kit) {
    const { geo } = kit;
    return biped(kit, { bulk: 1.02, core: null, tabard: false, head: head(geo), body: sash(geo),
      extra: [
        { name: 'gun', parent: 'armR', pivot: [0.33, 1.48, 0], geometry: gunGeometry(geo) },
        { name: 'pack', parent: 'body', pivot: [0, 1.36, 0.3], geometry: packGeometry(geo) },
      ] });
  },

  pose(p, u, t) {
    const A = K.anim, S = A.STATE, k = clamp(u.speed / (u.def.speed * 0.8), 0, 1);
    const g = bipedPose(K, p, u, t, { stride: 1.25, arms: 'aim', twist: 0.85 });
    // Running flat out, pitched into it; the strike lunges, a stumbled one is thrown forward.
    let lean = -0.16 * k - 0.22 * k * k, jolt = 0;
    const twist = clamp(u.aimYaw, -1.3, 1.3) * 0.85;
    switch (u.state) {
      case S.WINDUP: lean = 0.3 * A.smooth(u.stateTime / 0.28); break;
      case S.ATTACK: lean = -0.65 * Math.exp(-u.stateTime * 6); break;
      case S.STAGGER: {
        const b = Math.exp(-u.stateTime * 3);
        lean = -0.55 * b;
        jolt = 0.2 * b * Math.sin(u.stateTime * 18);
        break;
      }
      default: break;
    }
    if (u.state !== S.DYING) p.rot('body', lean + A.flinch(u) * 0.12, twist + jolt, g.s * 0.05 * k);
  },

  custom(name, args, ctx) {
    if (!ctx?.fx || !ctx.partPoint) return;
    if (name === 'trip') {
      const at = ctx.partPoint('pack', [0, 1.4, 0.45]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 14, { speed: 5, size: 0.7, life: 0.4 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.4 });
      }
    } else if (name === 'part') {
      const gun = args?.[0] === 'gun', at = gun ? ctx.partPoint('gun', [0.12, 1.25, -0.7]) : ctx.partPoint('pack', [0, 1.4, 0.4]);
      if (at) {
        ctx.fx.sparks(at[0], at[1], at[2], 16, { speed: 6, size: 0.8, life: 0.45 });
        ctx.fx.emit('smoke', at, { count: 2, scale: 0.5 });
      }
    }
  },

  // Muzzle flash on every round: the whole point of the unit is that it is loud.
  frame(u, dt, ctx) {
    if (u.dist > 90 || !ctx?.fx || !ctx.partPoint || u.shotTime > 0.05 || u.lost('gun')) return;
    const at = ctx.partPoint('gun', [0.12, 1.28, -1.2]);
    if (at) ctx.fx.sparks(at[0], at[1], at[2], 3, { color: 0xffd27a, speed: 3, size: 0.7, life: 0.12 });
  },
};
