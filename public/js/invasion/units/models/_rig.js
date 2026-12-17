/**
 * Shared biped for the placeholder humanoids. A model agent that wants a different body copies what it
 * needs into its own model file instead of changing this one (other units use it).
 *
 * biped(kit, { scale, bulk, core: 'front'|null, head, tabard, body, armR, armL, extra, gun })
 *   -> parts [body, armR, armL, thighR, shinR, thighL, shinL, ...extra]
 * Geometry options are lists of kit geometries authored at the 1.9 m base size; they are scaled with
 * the rig. `extra` is a list of { name, parent: 'body'|..., pivot, geometry, shadow }.
 */
export function biped(kit, o = {}) {
  const { geo, merge, mirror } = kit;
  const s = o.scale ?? 1, b = o.bulk ?? 1;
  const body = [
    geo.box(0.34 * b, 0.2, 0.26, { mat: 'steel', at: [0, 0.98, 0] }),
    geo.cyl(0.13 * b, 0.16, { mat: 'dark', at: [0, 1.1, 0], seg: 12 }),
    geo.box(0.48 * b, 0.4, 0.34, { at: [0, 1.35, 0], bevel: 0.08, seg: 2 }),
    geo.box(0.5 * b, 0.05, 0.36, { mat: 'brass', at: [0, 1.17, 0], bevel: 0.015 }),
    geo.box(0.3 * b, 0.3, 0.12, { mat: 'shade', at: [0, 1.36, 0.21] }),
    geo.cyl(0.06, 0.12, { mat: 'dark', at: [0, 1.58, 0], seg: 10 }),
  ];
  if (o.head !== null) {
    body.push(o.head ?? [
      geo.box(0.25, 0.3, 0.28, { at: [0, 1.74, 0], bevel: 0.1, seg: 2 }),
      geo.slit(0.055, 0.17, { at: [0, 1.73, -0.14], d: 0.04 }),
      geo.torus(0.13, 0.018, { at: [0, 1.62, 0], seg: 18, tubeSeg: 4 }),
    ]);
  }
  if ((o.core === undefined ? 'front' : o.core) === 'front') {
    body.push(geo.cyl(0.105, 0.14, { mat: 'brass', axis: 'z', at: [0, 1.34, -0.22], seg: 16 }),
      geo.sphere(0.095, { mat: 'core', at: [0, 1.34, -0.28], scale: [1, 1.15, 0.6], seg: [14, 10] }));
  }
  if (o.tabard !== false) {
    body.push(geo.box(0.22, 0.5, 0.03, { mat: 'shade', at: [0, 0.77, -0.17], bevel: 0.01 }),
      geo.cross(0.22, { at: [0, 0.8, -0.19], d: 0.025 }));
  }
  if (o.body) body.push(o.body);

  const gun = o.gun !== false;
  const armR = o.armR ?? [
    geo.box(0.2, 0.2, 0.25, { at: [0.35 * b, 1.48, 0], bevel: 0.07, seg: 2 }),
    geo.limb([0.35 * b, 1.45, 0], [0.37 * b, 1.17, 0], 0.062),
    geo.sphere(0.075, { at: [0.37 * b, 1.17, 0], seg: [10, 8] }),
    gun ? [
      geo.limb([0.37 * b, 1.17, 0], [0.2, 1.2, -0.3], 0.066, { mat: 'ceramic' }),
      geo.sphere(0.062, { mat: 'dark', at: [0.18, 1.21, -0.33], seg: [10, 8] }),
    ] : [
      geo.limb([0.37 * b, 1.17, 0], [0.39 * b, 0.88, -0.06], 0.066, { mat: 'ceramic' }),
      geo.sphere(0.065, { mat: 'dark', at: [0.4 * b, 0.82, -0.07], seg: [10, 8] }),
    ],
    o.weapon ?? [],
  ];
  const armL = o.armL ?? [
    geo.box(0.2, 0.2, 0.25, { at: [-0.35 * b, 1.48, 0], bevel: 0.07, seg: 2 }),
    geo.limb([-0.35 * b, 1.45, 0], [-0.37 * b, 1.17, 0], 0.062),
    geo.sphere(0.075, { at: [-0.37 * b, 1.17, 0], seg: [10, 8] }),
    gun ? [
      geo.limb([-0.37 * b, 1.17, 0], [-0.02, 1.2, -0.48], 0.066, { mat: 'ceramic' }),
      geo.sphere(0.062, { mat: 'dark', at: [0.04, 1.21, -0.52], seg: [10, 8] }),
    ] : [
      geo.limb([-0.37 * b, 1.17, 0], [-0.39 * b, 0.88, -0.06], 0.066, { mat: 'ceramic' }),
      geo.sphere(0.065, { mat: 'dark', at: [-0.4 * b, 0.82, -0.07], seg: [10, 8] }),
    ],
  ];
  const thighR = merge([
    geo.limb([0.13 * b, 0.97, 0], [0.14 * b, 0.54, 0], 0.075),
    geo.box(0.17, 0.3, 0.21, { at: [0.145 * b, 0.76, -0.02], bevel: 0.05 }),
  ]);
  const shinR = merge([
    geo.sphere(0.078, { at: [0.14 * b, 0.52, 0], seg: [10, 8] }),
    geo.limb([0.14 * b, 0.52, 0], [0.14 * b, 0.12, 0], 0.065),
    geo.box(0.17, 0.32, 0.21, { at: [0.14 * b, 0.31, -0.03], bevel: 0.055 }),
    geo.box(0.15, 0.1, 0.28, { mat: 'steel', at: [0.14 * b, 0.05, -0.05], bevel: 0.03 }),
  ]);
  const sc = g => { const m = merge(g); if (s !== 1) m.scale(s, s, s); return m; };
  const P = p => p.map(v => v * s);
  const parts = [
    { name: 'body', parent: -1, pivot: P([0, 1.0, 0]), geometry: sc(body) },
    { name: 'armR', parent: 0, pivot: P([0.33 * b, 1.48, 0]), geometry: sc(armR) },
    { name: 'armL', parent: 0, pivot: P([-0.33 * b, 1.48, 0]), geometry: sc(armL) },
    { name: 'thighR', parent: -1, pivot: P([0.13 * b, 0.97, 0]), geometry: sc(thighR.clone()) },
    { name: 'shinR', parent: 3, pivot: P([0.14 * b, 0.52, 0]), geometry: sc(shinR.clone()), shadow: false },
    { name: 'thighL', parent: -1, pivot: P([-0.13 * b, 0.97, 0]), geometry: sc(mirror(thighR)) },
    { name: 'shinL', parent: 5, pivot: P([-0.14 * b, 0.52, 0]), geometry: sc(mirror(shinR)), shadow: false },
  ];
  for (const e of o.extra ?? []) {
    parts.push({ ...e, parent: typeof e.parent === 'string' ? parts.findIndex(q => q.name === e.parent) : e.parent,
      pivot: P(e.pivot), geometry: sc(e.geometry) });
  }
  return { parts };
}

/** A standard forward-pointing rifle for the right arm, muzzle at about z -0.95. */
export function rifle(kit) {
  const { geo } = kit;
  return [
    geo.box(0.1, 0.15, 0.62, { mat: 'steel', at: [0.12, 1.25, -0.5], bevel: 0.03 }),
    geo.cyl(0.035, 0.32, { mat: 'dark', axis: 'z', at: [0.12, 1.28, -0.95], seg: 10 }),
    geo.cyl(0.055, 0.1, { mat: 'brass', axis: 'z', at: [0.12, 1.28, -1.08], seg: 12 }),
    geo.slit(0.11, 0.035, { at: [0.12, 1.3, -0.62], d: 0.3 }),
  ];
}

/**
 * Base biped animation: gait, breathing, aim twist, stagger, jump, climb and collapse.
 * cfg: stride (m per cycle), arms: 'aim' (two-handed gun) | 'swing', twist (share of aimYaw on the torso).
 * Returns the gait object so callers can layer on top.
 */
export function bipedPose(kit, p, u, t, cfg = {}) {
  const A = kit.anim, S = A.STATE;
  const g = A.gait(u, cfg.stride ?? 1.7);
  const k = g.k, die = A.dying(u);
  const breath = Math.sin(t * 1.7 + u.seed * 6.28);
  let twist = Math.max(-1.3, Math.min(1.3, u.aimYaw)) * (cfg.twist ?? 0.85);
  let lean = -0.16 * k, bob = Math.abs(g.s) * 0.045 * k + breath * 0.008 * (1 - k);
  let thighR = g.s * 0.72 * k, thighL = -g.s * 0.72 * k;
  let shinR = -(0.12 + Math.max(0, g.c) * 1.0) * k, shinL = -(0.12 + Math.max(0, -g.c) * 1.0) * k;
  let armR, armL;
  if ((cfg.arms ?? 'aim') === 'aim') {
    const recoil = A.recoil(u);
    armR = armL = Math.max(-0.9, Math.min(1.2, u.aimPitch)) + recoil * 0.14 - 0.25 * k * (u.state === S.MOVE ? 1 : 0);
    p.move('armR', 0, 0, recoil * 0.06);
    p.move('armL', 0, 0, recoil * 0.06);
  } else {
    armR = -g.s * 0.6 * k + breath * 0.02;
    armL = g.s * 0.6 * k - breath * 0.02;
  }
  switch (u.state) {
    case S.STAGGER: {
      const b = Math.exp(-u.stateTime * 3);
      lean += 0.5 * b; twist += Math.sin(u.stateTime * 14) * 0.25 * b; armR += 0.5 * b; armL += 0.7 * b;
      break;
    }
    case S.JUMP:
      thighR = 0.9; thighL = 0.6; shinR = -1.3; shinL = -1.1; lean = -0.3;
      break;
    case S.CLIMB: {
      const c = Math.sin(t * 6 + u.seed * 6);
      armR = 2.5 + c * 0.45; armL = 2.5 - c * 0.45; thighR = 0.7 + c * 0.4; thighL = 0.7 - c * 0.4;
      shinR = shinL = -1.2; lean = -0.12;
      break;
    }
    case S.DYING: {
      const e = A.easeOut(die);
      lean = -1.25 * e; bob = -0.55 * e; armR = armR * (1 - e) + 0.4 * e; armL = armL * (1 - e) + 0.9 * e;
      thighR = 0.9 * e; thighL = 0.3 * e; shinR = -1.7 * e; shinL = -1.2 * e;
      p.glowAll(1 - 0.85 * e);
      break;
    }
    default: break;
  }
  const flinch = A.flinch(u);
  p.rot('body', lean + flinch * 0.12, twist, g.s * 0.04 * k);
  p.move('body', 0, bob, 0);
  p.rot('armR', armR, 0, 0);
  p.rot('armL', armL, 0, 0);
  p.rot('thighR', thighR, 0, 0);
  p.rot('thighL', thighL, 0, 0);
  p.rot('shinR', shinR, 0, 0);
  p.rot('shinL', shinL, 0, 0);
  return g;
}
