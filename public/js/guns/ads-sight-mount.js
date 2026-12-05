// A clean sight picture. Aiming sinks the weapon below its sight line while the sights stay on the camera axis
// on sight towers that grow out of their old seats; the rear of the gun narrows towards the eye
// (ads-rear-taper.js), close bodies move away from it, launchers move their tube aside, their sights on slanted
// bracket arms, and the receiver's firing glow is off. First-person only: sight line, hitboxes, third-person models
// and shots are unchanged.
import * as THREE from '../vendor/three.module.js';
import { imagegenMap } from '../engine/blender-assets.js';
import { pieces, subset } from './ads-stock-tuck.js';
import { createAdsRearTaper, toRoot } from './ads-rear-taper.js';

// Gun-local metres. `drop`/`shift`: how far the aimed gun moves down/right under its sights; `push`: how far it
// moves away from the eye. `sights`: one box [x0, x1, y0, y1, z0, z1] per sight; a rigid piece centred inside
// belongs to it. `taper`: createAdsRearTaper options. A weapon without boxes only lifts a mounted optic, unless
// `free` moves the gun itself (no sights).
export const ADS_SIGHT_MOUNTS = Object.freeze({
  rifle: { drop: 0.045, sights: [[-0.035, 0.035, 0.09, 0.2, -0.23, -0.14], [-0.02, 0.02, 0.07, 0.17, -0.46, -0.42]] },
  smg: { drop: 0.045, taper: { x: 0.75, y: 0.75 }, sights: [[-0.025, 0.025, 0.078, 0.14, -0.03, 0.04]] },
  shotgun: { drop: 0.045, taper: { x: 0.75, y: 0.75 },
    sights: [[-0.027, 0.027, 0.075, 0.12, 0.045, 0.075], [-0.02, 0.02, 0.074, 0.11, -0.62, -0.58]] },
  sniper: { drop: 0.02, sights: [] },
  lmg: { drop: 0.08, taper: { x: 0.62, y: 0.62 },
    sights: [[-0.03, 0.047, 0.134, 0.18, 0.04, 0.08], [-0.025, 0.025, 0.11, 0.16, -0.72, -0.695]] },
  revolver: { drop: 0.025, sights: [[-0.02, 0.02, 0.068, 0.11, -0.012, 0.008], [-0.012, 0.012, 0.05, 0.11, -0.53, -0.49]] },
  longarc: { drop: 0.045, taper: { x: 0.7, y: 0.7 },
    sights: [[-0.03, 0.03, 0.11, 0.18, 0.062, 0.11], [-0.01, 0.01, 0.09, 0.17, -0.70, -0.68]] },
  rocket: { drop: 0.06, shift: 0.08, push: 0.06, taper: { x: 0.72, y: 0.72 }, sights: [] },
  lance: { drop: 0.045, taper: { x: 0.7, y: 0.7 },
    sights: [[-0.027, 0.027, 0.095, 0.18, 0.038, 0.085], [-0.01, 0.01, 0.09, 0.17, -0.70, -0.685]] },
  minigun: { drop: 0.035, shift: 0.045, sights: [], free: true },
  flamethrower: { drop: 0.065, push: 0.06, taper: { x: 0.65, y: 0.65 },
    sights: [[-0.025, 0.025, 0.115, 0.17, -0.19, -0.13], [-0.01, 0.01, 0.11, 0.17, -0.66, -0.63]] },
  glaive: { drop: 0.045, push: 0.1, taper: { x: 0.75, y: 0.75 },
    sights: [[-0.02, 0.02, 0.07, 0.165, 0.045, 0.095], [-0.03, 0.03, 0.09, 0.17, -0.35, -0.33]] },
  bubble: { drop: 0.045, push: 0.08, taper: { x: 0.75, y: 0.75 },
    sights: [[-0.03, 0.03, 0.095, 0.145, 0.015, 0.025], [-0.02, 0.02, 0.07, 0.16, -0.37, -0.35]] },
  mgl: { drop: 0.085, push: 0.18, taper: { x: 0.55, y: 0.6, pivot: -0.07, back: 0.04, parts: ['body', 'bolt', 'extra', 'mag'] },
    sights: [[-0.05, 0.05, 0.17, 0.26, -0.37, -0.29]] },
  stinger: { drop: 0.06, shift: 0.085, push: 0.08,
    taper: { from: -0.35, x: 0.7, y: 0.72, parts: ['body', 'bolt', 'extra', 'mag'] },
    sights: [[-0.016, 0.016, 0.14, 0.2, -0.035, -0.008], [-0.04, 0.04, 0.14, 0.22, -0.70, -0.68]] },
  chargerifle: { drop: 0.05, taper: { x: 0.62, y: 0.65 },
    sights: [[-0.03, 0.03, 0.115, 0.17, -0.015, 0.015], [-0.02, 0.02, 0.12, 0.17, -0.56, -0.53]] },
  archer: { drop: 0.05, shift: 0.07, push: 0.06, taper: { from: -0.35, x: 0.7, y: 0.72 },
    sights: [[-0.02, 0.02, 0.135, 0.21, 0.065, 0.095], [-0.03, 0.03, 0.13, 0.23, -0.675, -0.645]] },
  thunderbolt: { drop: 0.055, push: 0.05, taper: { x: 0.65, y: 0.65 },
    sights: [[-0.025, 0.025, 0.12, 0.18, -0.03, 0.002], [-0.015, 0.015, 0.11, 0.18, -0.58, -0.54]] },
  kraber: { drop: 0.02, sights: [] },
  doppler: { drop: 0.03, sights: [[-0.035, 0.035, 0.1, 0.18, -0.245, -0.125]] },
  selvedge: { drop: 0.065, push: 0.09, taper: { x: 0.62, y: 0.62, back: 0.09 },
    sights: [[-0.04, 0.04, 0.085, 0.2, 0.035, 0.08], [-0.025, 0.025, 0.07, 0.2, -0.40, -0.34]] },
});

// Share of the aim blend over which the gun settles below its sights.
const FROM = 0.1, TO = 0.9;
// Mounted optics (attachment-model.js): saddle centre, its underside below the optic axis, and axis floor.
const OPTIC = Object.freeze({ z: -0.13, under: 0.063, floor: 0.18 });
const HIDDEN = 1e-4;   // a degenerate scale: nothing to see

/** The same textured gunmetal as bolt-on optics and grips (attachment-model.js). */
function material() {
  const map = imagegenMap('worn-gunmetal');
  const result = new THREE.MeshStandardMaterial({ color: 0x8f979e, roughness: 0.52, metalness: 0.78 });
  if (map) { result.map = map; result.color.setHex(0xd7dce2); }
  result.name = 'ads-riser';
  return result;
}

// Sight tower hardware (metres): leg width and depth, foot clamp and saddle plate height, the widest half spread of
// the feet, and a solid blade's width at its foot and head: upright, or as the flat arm of a bracket reaching aside.
const TOWER = Object.freeze({ leg: 0.0052, deep: 0.01, clamp: 0.007, saddle: 0.0045, spread: 0.027,
  blade: Object.freeze({ foot: 0.014, head: 0.007, deep: 0.01 }),
  arm: Object.freeze({ foot: 0.032, head: 0.013, deep: 0.006 }) });

/** A post one metre tall, `foot` wide at the bottom, `head` wide at the top and `deep` along the bore. */
function taperedPost({ foot, head, deep }, saddle) {
  const geometry = new THREE.CylinderGeometry(Math.min(head, saddle) * Math.SQRT1_2, foot * Math.SQRT1_2, 1, 4, 1);
  geometry.rotateY(Math.PI / 4);
  geometry.scale(1, 1, deep / foot);
  return geometry;
}

/**
 * Sight tower from the sight's old seat (gun-local) up to the lifted sight: a clamp on the deck, the support and the
 * saddle the sight stands on. With `foot` the support is two splayed legs, so the window under the aim point stays
 * open (rear sights and optics); without, one tapered blade (front sights), or with `post` the flat arm that carries
 * the sights of a gun moved aside back to the camera axis. `frames` are the z offsets of the leg pairs or blades along the clamp; `sink` is how
 * far the tapered deck under the seat has dropped.
 */
function tower(mat, { cx, seat, cz, saddle: width, foot = 0, post = TOWER.blade, depth, frames = [0], warm = true }) {
  const group = new THREE.Group();
  group.name = 'ads_riser';
  const add = (geometry, z) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(cx, seat, z);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const span = Math.max(0, ...frames.map(Math.abs)) * 2;
  const clampWidth = foot ? foot * 2 + TOWER.leg + 0.003 : post.foot + 0.006;
  const clamp = add(new THREE.BoxGeometry(clampWidth, TOWER.clamp, span + depth + 0.006), cz);
  const plate = add(new THREE.BoxGeometry(width, TOWER.saddle, span + depth + 0.002), cz);
  // Feet spread from the deck to a head just inside the saddle.
  const head = Math.max(TOWER.leg / 2, Math.min(foot, width / 2 - TOWER.leg / 2));
  const legs = [];
  for (const dz of frames) {
    for (const side of foot ? [-1, 1] : [0]) {
      const geometry = side ? new THREE.BoxGeometry(TOWER.leg, 1, TOWER.deep) : taperedPost(post, width);
      legs.push({ side, mesh: add(geometry, cz + dz) });
    }
  }
  return {
    group,
    pose(lift, aside, t, sink) {
      const height = lift + sink, base = seat - sink;
      const up = t > 0.001 && height > 0.002;
      const show = up ? 1 : HIDDEN;
      // At the hip only the gun's one `warm` clamp stays drawn (degenerate), so the riser program links with the gun's
      // and never mid-aim; the rest costs no draw calls.
      for (const mesh of group.children) mesh.visible = up || (warm && mesh === clamp);
      clamp.scale.setScalar(show);
      clamp.position.y = base - 0.001;
      const rise = Math.max(HIDDEN, height - TOWER.saddle);
      for (const { side, mesh } of legs) {
        const dx = side * (head - foot) - aside;
        mesh.scale.set(show, Math.max(HIDDEN, Math.hypot(rise, dx)), show);
        mesh.position.set(cx + side * foot + dx / 2, base + rise / 2, mesh.position.z);
        mesh.rotation.z = Math.atan2(-dx, rise);
      }
      plate.scale.setScalar(show);
      plate.position.set(cx - aside, seat + lift - TOWER.saddle / 2, cz);
    },
  };
}

/**
 * Move the pieces of `parent`'s children that sit inside a sight box under one `ads_sight` group per sight.
 * Returns [{ carrier, region, inverse }]; `inverse` turns a gun-space offset into the parent's frame.
 */
function gather(parent, root, regions, withGroups) {
  const base = toRoot(parent, root);
  const carriers = new Map();
  const carry = (region) => {
    if (!carriers.has(region)) {
      const carrier = new THREE.Group();
      carrier.name = 'ads_sight';
      carriers.set(region, carrier);
    }
    return carriers.get(region);
  };
  const point = new THREE.Vector3(), centre = new THREE.Vector3();
  const owner = (box) => regions.find((region) => region.box.containsPoint(box.getCenter(centre)));
  for (const child of [...parent.children]) {
    if (child.name === 'ads_sight') continue;
    if (child.isGroup && withGroups) {
      const matrix = base.clone().multiply(toRoot(child, parent));
      const box = new THREE.Box3();
      child.traverse((object) => {
        if (!object.isMesh) return;
        object.geometry.computeBoundingBox();
        box.union(object.geometry.boundingBox.clone().applyMatrix4(matrix.clone().multiply(toRoot(object, child))));
      });
      const region = box.isEmpty() ? null : owner(box);
      if (region) { region.found.union(box); carry(region).add(child); }
      continue;
    }
    if (!child.isMesh || child.isInstancedMesh || Array.isArray(child.material) || child.children.length
      || child.material.isShaderMaterial) continue;
    child.updateMatrix();
    const matrix = base.clone().multiply(child.matrix);
    const { find, corners, vertex } = pieces(child.geometry);
    const position = child.geometry.attributes.position;
    const boxes = new Map();
    for (let i = 0; i < corners; i++) {
      const v = vertex(i), key = find(v);
      if (!boxes.has(key)) boxes.set(key, new THREE.Box3());
      boxes.get(key).expandByPoint(point.fromBufferAttribute(position, v).applyMatrix4(matrix));
    }
    const owners = new Map();
    for (const [key, box] of boxes) {
      const region = owner(box);
      if (region) { owners.set(key, region); region.found.union(box); }
    }
    if (!owners.size) continue;
    const sorted = new Map();   // region (or null: stays on the gun) -> corner indices
    for (let i = 0; i + 2 < corners; i += 3) {
      const region = owners.get(find(vertex(i))) || null;
      if (!sorted.has(region)) sorted.set(region, []);
      sorted.get(region).push(vertex(i), vertex(i + 1), vertex(i + 2));
    }
    if (sorted.size === 1) { carry(sorted.keys().next().value).add(child); continue; }
    const source = child.geometry;
    for (const [region, indices] of sorted) {
      if (!region) continue;
      const part = child.clone(false);
      part.name = `${child.name}_sight`;
      part.geometry = subset(source, indices);
      carry(region).add(part);
    }
    if (sorted.has(null)) child.geometry = subset(source, sorted.get(null));
    else child.removeFromParent();
  }
  const inverse = new THREE.Matrix3().setFromMatrix4(base).invert();
  return [...carriers].map(([region, carrier]) => {
    parent.add(carrier);
    return { carrier, region, inverse };
  });
}

/**
 * Split one freshly built first-person bundle. Returns `apply(aim)` yielding the gun's offset from the aimed
 * pose ({x, y, z}), or null for a weapon without a mount.
 * Call before the stock tuck, which folds whatever stays on the gun.
 */
export function createAdsSightMount(bundle, id) {
  const spec = ADS_SIGHT_MOUNTS[id];
  if (!spec) return null;
  const regions = spec.sights.map(([x0, x1, y0, y1, z0, z1]) => ({
    box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)), found: new THREE.Box3(),
  }));
  const carriers = [];
  if (regions.length) {
    const optics = bundle.body.children.filter((child) => child.name === 'factory-optic');
    for (const parent of [bundle.body, ...optics, bundle.extra]) {
      carriers.push(...gather(parent, bundle.root, regions, optics.includes(parent)));
    }
  }
  // Every box found its sight: the shipped asset. A stand-in build (asset not loaded) keeps its shape and pose,
  // so none of its sights can end up off the axis.
  const fits = regions.every((region) => !region.found.isEmpty());
  // The sight pieces are out; what stays on the gun may bend.
  const taper = fits && spec.taper ? createAdsRearTaper(bundle, spec.taper) : null;
  const probe = new THREE.Vector3(), local = new THREE.Vector3();
  /** How far the tapered deck under a gun-local seat has dropped. */
  const sinkAt = (x, y, z, t) => taper ? y - taper.bend(probe.set(x, y, z), t).y : 0;
  // The receiver's firing glow is a bright block that stands right under the aim point on every shot.
  const glowCap = bundle.bolt.getObjectByName('bolt_glow');

  const mat = material();
  const factory = new THREE.Group();
  factory.name = 'ads_risers';
  const risers = [];
  // The sight nearest the eye gets the open frame, everything further down the bore a blade seen through it.
  const rear = spec.shift || !regions.length ? null : regions.reduce((a, b) => (a.box.max.z > b.box.max.z ? a : b));
  for (const region of fits ? regions : []) {
    const { found } = region;
    const width = found.max.x - found.min.x, length = found.max.z - found.min.z;
    region.seat = [(found.min.x + found.max.x) / 2, found.min.y, (found.min.z + found.max.z) / 2];
    const saddle = Math.max(0.012, Math.min(0.07, width + 0.002));
    const item = tower(mat, {
      cx: region.seat[0], seat: region.seat[1], cz: region.seat[2], saddle,
      foot: region === rear ? Math.max(0.01, Math.min(TOWER.spread, saddle * 0.5 + 0.008)) : 0,
      post: spec.shift ? TOWER.arm : TOWER.blade, depth: Math.max(0.008, Math.min(0.016, length)), warm: !risers.length,
    });
    factory.add(item.group);
    risers.push({ item, region });
  }
  // attachment-model.js seats every optic at one height; its riser is built with the first mounted optic.
  const sightHeight = bundle.body.userData.sightHeight || 0.155;
  const opticHeight = Math.max(sightHeight, OPTIC.floor);
  const opticSeat = opticHeight - OPTIC.under;
  let opticRiser = null;
  // An optic already sits higher than the weapon's own sights by this much.
  const opticDrop = Math.max(0, spec.drop - (opticHeight - sightHeight));
  if (risers.length) bundle.body.add(factory);
  const shift = spec.shift || 0, push = fits ? spec.push || 0 : 0;
  const offset = { x: 0, y: 0, z: 0 };
  const mounted = () => !!bundle.attachmentKey && !bundle.attachmentKey.startsWith('standard/');

  // Hardware bolted on after the build (StatTrak plate, titanfall counter) rides the bent surface.
  const follow = (t) => {
    const plate = bundle.stattrakGroup;
    if (plate?.children[0]) {
      local.copy(plate.children[0].position).add(bundle.body.position);
      plate.position.copy(taper.bend(probe.copy(local), t)).sub(local);
    }
    // The counter keeps its size: narrowed with the receiver it would be too small to read.
    const panel = bundle.weaponDisplay?.mesh;
    if (panel) {
      const rest = panel.userData.adsRest ||= panel.position.clone();
      local.copy(rest).add(bundle.body.position);
      panel.position.copy(taper.bend(probe.copy(local), t)).sub(bundle.body.position);
    }
  };

  const state = {
    /** Sight towers built (one per box on the shipped assets). */
    found: risers.length,
    drop: spec.drop,
    apply(aim) {
      const u = Math.max(0, Math.min(1, (aim - FROM) / (TO - FROM)));
      const t = u * u * (3 - 2 * u);
      const optic = mounted();
      const active = optic || (fits && (risers.length > 0 || spec.free === true));
      const lift = active ? (optic ? opticDrop : spec.drop) * t : 0;
      const aside = active ? shift * t : 0;
      if (taper) { taper.apply(t); follow(t); }
      if (glowCap) glowCap.visible = t < 0.5;
      // A mounted optic replaces the weapon's own sights: those stay seated on the deck, below the new line.
      for (const { carrier, region, inverse } of carriers) {
        const sink = optic && region.seat ? sinkAt(...region.seat, t) : 0;
        carrier.position.copy(local.set(optic ? 0 : -aside, optic ? -sink : lift, 0).applyMatrix3(inverse));
      }
      factory.visible = !optic;
      for (const { item, region } of risers) item.pose(lift, aside, t, sinkAt(...region.seat, t));
      if (optic && !opticRiser) {
        opticRiser = tower(mat, { cx: 0, cz: OPTIC.z, seat: opticSeat, saddle: 0.05, depth: 0.018,
          foot: spec.shift ? 0 : TOWER.spread, post: TOWER.arm, frames: [-0.034, 0.034] });
        bundle.body.add(opticRiser.group);
      }
      if (opticRiser) opticRiser.group.visible = optic;
      if (optic) {
        bundle.attachmentGroup?.getObjectByName('attachment-optic')?.position.set(-aside, lift, 0);
        opticRiser.pose(lift, aside, t, sinkAt(0, opticSeat, OPTIC.z, t));
      }
      offset.x = aside;
      offset.y = -lift;
      offset.z = -push * t;
      return offset;
    },
  };
  state.apply(0);
  return state;
}
