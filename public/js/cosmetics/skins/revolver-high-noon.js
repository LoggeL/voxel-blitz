import * as THREE from '../../vendor/three.module.js';
import { COL } from '../../guns/kit.js';

const TAU = Math.PI * 2;
const COLORS = { blue: 0x152334, brass: 0xbe914b, gold: 0xe6bc72, ivory: 0xe9dac0, walnut: 0x3b231a };

/** One draw per material/animated parent, including all the tiny hand-cut ornament. */
function lineBatch(parent, material, segments) {
  if (!segments.length) return;
  const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 5), material, segments.length);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const middle = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const scale = new THREE.Vector3();
  segments.forEach(([a, b, radius], i) => {
    direction.subVectors(b, a);
    const length = direction.length();
    rotation.setFromUnitVectors(up, direction.normalize());
    middle.copy(a).add(b).multiplyScalar(0.5);
    scale.set(radius, length, radius);
    matrix.compose(middle, rotation, scale);
    mesh.setMatrixAt(i, matrix);
  });
  mesh.name = 'high_noon_inlaid_engraving';
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  parent.add(mesh);
}

function segment(list, a, b, radius = 0.00055) {
  list.push([new THREE.Vector3(...a), new THREE.Vector3(...b), radius]);
}

function path(list, points, radius = 0.00055, closed = false) {
  for (let i = 1; i < points.length; i++) segment(list, points[i - 1], points[i], radius);
  if (closed) segment(list, points[points.length - 1], points[0], radius);
}

/** All side ornament is expressed in (z,y), on the true side of the gun rather than a decal plane. */
function sideRing(lines, x, y, z, radius, thickness, divisions = 16) {
  const points = Array.from({ length: divisions }, (_, i) => {
    const angle = i * TAU / divisions;
    return [x, y + Math.sin(angle) * radius, z + Math.cos(angle) * radius];
  });
  path(lines, points, thickness, true);
}

function scroll(lines, x, y, z, size, direction = 1, turn = 0) {
  // A tapering spiral ending in a tight curled tip, with three paired acanthus leaves.
  const points = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const angle = turn + direction * t * TAU * 1.15;
    const radius = size * (1 - t * 0.88);
    points.push([x, y + Math.sin(angle) * radius, z + Math.cos(angle) * radius]);
  }
  path(lines, points, 0.00046);
  for (const i of [2, 5, 8]) {
    const p = points[i];
    const before = points[i - 1];
    const after = points[i + 1];
    const dy = after[1] - before[1];
    const dz = after[2] - before[2];
    const length = Math.hypot(dy, dz);
    const reach = size * (0.38 - i * 0.015);
    const tip = [x, p[1] + dz / length * reach, p[2] - dy / length * reach];
    const heel = [x, p[1] - dy * 0.45, p[2] - dz * 0.45];
    path(lines, [heel, tip, p], 0.00040);
  }
}

/** A bevelled side plate cut from a (z,y) outline and seated on the face at x. */
function sidePlate(parent, x, outline, material, name) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0014, steps: 1, bevelEnabled: true, bevelThickness: 0.0005,
    bevelSize: 0.0008, bevelSegments: 1, curveSegments: 1,
  });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(x - 0.0007, 0, 0);
  const plate = new THREE.Mesh(geometry, material);
  plate.name = name;
  parent.add(plate);
}

// Coordinates are measured on the Blender FANG: grip faces at x +-0.0235, frame faces
// at x +-0.018, a 0.018 barrel around y 0.040 and a 0.0255 drum.
const GRIP = [[-0.056, -0.010], [-0.014, -0.014], [0.006, -0.050], [0.008, -0.084],
  [-0.012, -0.092], [-0.021, -0.080], [-0.046, -0.040]];
const FRAME = [[-0.074, 0.003], [-0.074, 0.054], [-0.052, 0.061], [0.002, 0.058],
  [0.026, 0.047], [0.033, 0.031], [0.023, 0.011], [0.002, 0.003]];

export function apply(model, ctx) {
  const blueSteel = { color: 0x3b5c9c, texture: 'palette/machined-steel', roughness: 0.3, metalness: 0.8 };
  const polishedBrass = { color: 0xffe3a4, texture: 'palette/aged-brass', roughness: 0.3, metalness: 0.78 };
  const bodyPalette = {
    'blued steel': blueSteel,
    'black oxide': { color: 0xc79a58, texture: 'palette/aged-brass', roughness: 0.45, metalness: 0.65 },
    'satin steel': polishedBrass,
    'sight orange': polishedBrass,
    rubber: { color: 0xa05c33, texture: 'palette/machined-steel', roughness: 0.52, metalness: 0.04 },
    // Procedural fallback palette.
    [COL.gunmetal]: { color: COLORS.brass, roughness: 0.36, metalness: 0.77 },
    [COL.blued]: { color: COLORS.blue, roughness: 0.30, metalness: 0.84 },
    [COL.walnut]: { color: COLORS.walnut, roughness: 0.58, metalness: 0.02 },
    [0x704421]: { color: 0x593524, roughness: 0.66, metalness: 0.02 },
    [COL.amber]: { color: COLORS.gold, roughness: 0.32, metalness: 0.76 },
  };
  // Hands share some base colors with the receiver. Do not include them or muzzle FX in a tint traversal.
  for (const child of model.body.children) {
    if (child.name === 'hand_r' || child.name === 'hand_l' || child === model.flash?.grp) continue;
    ctx.tint(child, bodyPalette);
  }
  // The swing-out drum and its crane turn solid brass.
  ctx.tint(model.mag, {
    'blued steel': polishedBrass,
    'satin steel': blueSteel,
    [COL.gunmetal]: { color: COLORS.blue, roughness: 0.30, metalness: 0.82 },
    [COL.blued]: { color: COLORS.brass, roughness: 0.34, metalness: 0.78 },
    [COL.fluteDark]: { color: 0x0e1822, roughness: 0.43, metalness: 0.68 },
  });
  ctx.tint(model.bolt, bodyPalette);
  ctx.tint(model.triggerGroup, { 'satin steel': polishedBrass, 'sight orange': polishedBrass,
    [COL.amber]: { color: COLORS.gold, roughness: 0.30, metalness: 0.8 } });
  // If the FANG failed to load, its procedural stand-in keeps the paint only:
  // the ornament below would float off or sink into a different shape.
  if (model.body.userData.blenderAsset !== 'fang') return;

  const detail = ctx.group(model.body, 'high_noon_body');
  const gold = ctx.material(COLORS.gold, { roughness: 0.30, metalness: 0.83 });
  const brass = ctx.material(COLORS.brass, { roughness: 0.38, metalness: 0.76 });
  const ivory = ctx.material(COLORS.ivory, { roughness: 0.58, metalness: 0.03 });
  const blue = ctx.material(COLORS.blue, { roughness: 0.37, metalness: 0.70 });
  const dark = ctx.material(0x4a321f, { roughness: 0.64, metalness: 0.27 });
  const goldLines = [], darkLines = [];

  for (const side of [-1, 1]) {
    // A bevelled ivory scale over the walnut, with the backstrap and heel left exposed.
    sidePlate(detail, side * 0.0252, GRIP, ivory, side < 0 ? 'high_noon_ivory_left' : 'high_noon_ivory_right');
    const x = side * 0.0267;
    path(goldLines, GRIP.map(([z, y]) => [x, y, z]), 0.00065, true);
    scroll(darkLines, x, -0.026, -0.036, 0.0085, side, 1.0);
    scroll(darkLines, x, -0.074, -0.004, 0.0085, -side, 2.5);
    const medallion = ctx.cylinder(detail, 0.0105, 0.0012, [side * 0.0268, -0.050, -0.016], blue,
      { segments: 14, rotation: [0, Math.PI / 2, 0] });
    medallion.name = 'high_noon_sun_medallion';
    sideRing(goldLines, side * 0.0276, -0.050, -0.016, 0.0105, 0.0006, 20);
    sideRing(goldLines, side * 0.0277, -0.050, -0.016, 0.0032, 0.00062, 12);
    for (let i = 0; i < 12; i++) {
      const angle = i * TAU / 12;
      const r2 = i % 3 === 0 ? 0.0090 : 0.0074;
      segment(goldLines,
        [side * 0.0277, -0.050 + Math.sin(angle) * 0.0048, -0.016 + Math.cos(angle) * 0.0048],
        [side * 0.0277, -0.050 + Math.sin(angle) * r2, -0.016 + Math.cos(angle) * r2], 0.00055);
    }
    // Brass side plates carry the engraved sun, border and matching scrolls.
    sidePlate(detail, side * 0.0192, FRAME, brass, 'high_noon_frame_plate');
    const frameX = side * 0.0205;
    path(darkLines, FRAME.map(([z, y]) => [frameX, 0.032 + (y - 0.032) * 0.82, -0.021 + (z + 0.021) * 0.88]), 0.0006, true);
    sideRing(darkLines, frameX, 0.027, -0.014, 0.0095, 0.0006);
    sideRing(darkLines, frameX, 0.027, -0.014, 0.0045, 0.00055, 12);
    for (let i = 0; i < 16; i++) {
      const angle = i * TAU / 16;
      const r = i % 2 ? 0.0125 : 0.0155;
      segment(darkLines,
        [frameX, 0.027 + Math.sin(angle) * 0.011, -0.014 + Math.cos(angle) * 0.011],
        [frameX, 0.027 + Math.sin(angle) * r, -0.014 + Math.cos(angle) * r], 0.0005);
    }
    scroll(darkLines, frameX, 0.018, -0.056, 0.0095, side, 0.3);
    scroll(darkLines, frameX, 0.032, 0.015, 0.0090, -side, 1.2);

    // Barrel inlay stays below the top rib and far behind the muzzle mouth.
    for (const y of [0.0328, 0.0472]) {
      segment(goldLines, [side * 0.0172, y, -0.212], [side * 0.0172, y, -0.446], 0.0008);
    }
    for (let i = 0; i < 6; i++) {
      const z = -0.238 - i * 0.036;
      path(goldLines, [[side * 0.0186, 0.040, z - 0.0065], [side * 0.0186, 0.0436, z],
        [side * 0.0186, 0.040, z + 0.0065], [side * 0.0186, 0.0364, z]], 0.0006, true);
    }
  }
  for (const z of [-0.200, -0.462]) {
    ctx.cylinder(detail, 0.0194, 0.006, [0, 0.040, z], brass, { segments: 16 });
  }
  // Open annulus: the muzzle and front blade retain their original functional geometry.
  const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.0188, 0.0011, 4, 16), gold);
  muzzleRing.position.set(0, 0.040, -0.508);
  detail.add(muzzleRing);
  lineBatch(detail, gold, goldLines);
  lineBatch(detail, dark, darkLines);

  const cylinder = model.extra?.userData.revolver?.cylinder || model.mag.getObjectByName('cylinder');
  if (cylinder) {
    // This is the drum's own moving coordinate system, not the crane or the static frame.
    const drum = ctx.group(cylinder, 'high_noon_cylinder_inlay');
    const drumLines = [];
    const point = (angle, z, radius = 0.0258) => [Math.cos(angle) * radius, Math.sin(angle) * radius, z];
    for (const z of [-0.0205, 0.0205]) {
      path(drumLines, Array.from({ length: 36 }, (_, i) => point(i * TAU / 36, z)), 0.0007, true);
    }
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI / 2 + i * TAU / 6;
      // Six elongated lozenges identify the chambers as the drum indexes.
      path(drumLines, [point(angle, -0.014), point(angle - 0.17, 0), point(angle, 0.014),
        point(angle + 0.17, 0)], 0.0006, true);
      segment(drumLines, point(angle, -0.006), point(angle, 0.006), 0.0006);
    }
    lineBatch(drum, dark, drumLines);
  }
}
