import * as THREE from '../../vendor/three.module.js';

// OVERDRIVE / OD-077. Violet anodized receiver and rails, woven carbon furniture and
// a cyan data bus. Every added piece belongs to its animated parent and the layer
// owns every new resource. Coordinates are measured on the Blender KESTREL, whose
// side faces sit at x -0.038 (left) and +0.026 (right) on the receiver.
export function apply(model, ctx) {
  const violetAnodize = { color: 0x5e3c9e, texture: 'palette/ivory-ceramic', roughness: 0.38, metalness: 0.55 };
  const cyanEnamel = { color: 0x4fe0ff, texture: 'palette/ivory-ceramic', roughness: 0.4, metalness: 0.25,
    emissive: 0x0f9c92, emissiveIntensity: 0.22 };
  const carbonWeave = { color: 0x8d92b4, texture: 'palette/heat-wrap', roughness: 0.6, metalness: 0.25 };
  const palette = {
    gunmetal: violetAnodize,
    'petrol paint': violetAnodize,
    'orange paint': cyanEnamel,
    polymer: carbonWeave,
    rubber: { color: 0x7f84a2, roughness: 0.82, metalness: 0.02 },
    'ivory coating': { color: 0xc4b6f4, roughness: 0.4, metalness: 0.2 },
    brass: { color: 0x7fe6ff, texture: 'palette/machined-steel', roughness: 0.35, metalness: 0.65 },
    // Procedural fallback palette.
    0x454b52: { color: 0x302b43, roughness: 0.42, metalness: 0.66 },
    0x3c4046: { color: 0x58417c, roughness: 0.36, metalness: 0.68 },
    0x22252a: { color: 0x171922, roughness: 0.66, metalness: 0.22 },
    0x15171a: { color: 0x10131b, roughness: 0.82, metalness: 0.15 },
    0x2b3038: { color: 0x262e3e, roughness: 0.32, metalness: 0.8 },
    0xff8c1a: { color: 0x57decf, roughness: 0.38, metalness: 0.48 },
  };
  for (const part of [model.body, model.mag, model.bolt, model.triggerGroup]) {
    for (const child of part?.children || []) {
      if (child.name !== 'hand_l' && child.name !== 'hand_r') ctx.tint(child, palette);
    }
  }
  // If the KESTREL failed to load, its procedural stand-in keeps the paint only:
  // the details below would float off a different shape.
  if (model.body.userData.blenderAsset !== 'kestrel') return;

  const violet = ctx.material(0x6c45c4, { roughness: 0.36, metalness: 0.58 });
  const edge = ctx.material(0xcfc6ee, { roughness: 0.29, metalness: 0.78 });
  const carbon = ctx.material(0x141a29, { roughness: 0.72, metalness: 0.26 });
  const weave = ctx.material(0x3d4864, { roughness: 0.43, metalness: 0.43 });
  const ink = ctx.material(0x090e17, { roughness: 0.64, metalness: 0.15 });
  const cyan = ctx.material(0x71f3e0, {
    roughness: 0.4, metalness: 0.35, emissive: 0x16c9bb, emissiveIntensity: 0.45,
  });
  const body = ctx.group(model.body, 'overdrive_receiver_and_handguard');
  const magazine = ctx.group(model.mag, 'overdrive_magazine');
  // Inlays on the butt frame fold with it when first-person aim tucks the stock.
  const stock = ctx.group(model.body, 'overdrive_stock_inlay');
  stock.userData.stockTrim = true;

  // Fine detail is grouped by material and animation owner, so a weave, a vent bank
  // or a whole engraved serial adds instances instead of one draw per tiny mark.
  const batches = new Map();
  const block = (parent, material, size, position, rotation = [0, 0, 0]) => {
    if (!batches.has(parent)) batches.set(parent, new Map());
    const materials = batches.get(parent);
    if (!materials.has(material)) materials.set(material, []);
    materials.get(material).push({ size, position, rotation });
  };
  const stroke = (parent, material, x, y1, z1, y2, z2, width = 0.0013) => {
    block(parent, material, [0.0009, width, Math.hypot(y2 - y1, z2 - z1)],
      [x, (y1 + y2) / 2, (z1 + z2) / 2], [-Math.atan2(y2 - y1, z2 - z1), 0, 0]);
  };
  const panel = (parent, x, outline, material, name) => {
    const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0016, bevelEnabled: true, bevelSegments: 1,
      bevelThickness: 0.0005, bevelSize: 0.0007, steps: 1, curveSegments: 1,
    });
    geometry.rotateY(Math.PI / 2);
    geometry.translate(x - 0.0008, 0, 0);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
  };

  // Left receiver: a chamfered violet shell around a recessed twill cassette, with the
  // cyan bus stepping across its top edge. It stops ahead of the charging handle.
  panel(body, -0.0388, [
    [-0.222, 0.018], [-0.222, 0.073], [-0.207, 0.087], [-0.090, 0.087],
    [-0.074, 0.071], [-0.074, 0.018], [-0.090, 0.010], [-0.207, 0.010],
  ], violet, 'overdrive_left_chamfered_receiver');
  block(body, carbon, [0.0012, 0.038, 0.118], [-0.0404, 0.043, -0.148]);
  for (let column = 0; column < 15; column++) {
    const z = -0.200 + column * 0.0074;
    for (let row = 0; row < 4; row++) {
      block(body, weave, [0.0008, 0.0018, 0.008], [-0.0412, 0.029 + row * 0.0095, z],
        [(column + row) % 2 ? 0.65 : -0.65, 0, 0]);
    }
  }
  stroke(body, edge, -0.0408, 0.0635, -0.208, 0.0635, -0.087, 0.0018);
  stroke(body, edge, -0.0408, 0.0225, -0.208, 0.0225, -0.087, 0.0018);
  stroke(body, cyan, -0.0409, 0.073, -0.214, 0.073, -0.169, 0.0024);
  stroke(body, cyan, -0.0409, 0.073, -0.169, 0.080, -0.161, 0.0024);
  stroke(body, cyan, -0.0409, 0.080, -0.161, 0.080, -0.092, 0.0024);
  stroke(body, cyan, -0.0414, 0.043, -0.197, 0.043, -0.156, 0.0030);
  stroke(body, cyan, -0.0414, 0.043, -0.156, 0.053, -0.144, 0.0030);
  stroke(body, cyan, -0.0414, 0.053, -0.144, 0.053, -0.100, 0.0030);
  for (let i = 0; i < 3; i++) {
    block(body, cyan, [0.0012, 0.004, 0.005], [-0.0415, 0.032, -0.108 + i * 0.008]);
  }
  for (const [y, z] of [[0.016, -0.214], [0.080, -0.214], [0.016, -0.081]]) {
    block(body, edge, [0.002, 0.005, 0.005], [-0.0403, y, z], [Math.PI / 4, 0, 0]);
    block(body, ink, [0.0008, 0.001, 0.003], [-0.0416, y, z]);
  }

  // Handguard: bus rails above and below the vent rows, and a front armor cell.
  for (const [side, x, face] of [[-1, -0.0345, -0.0424], [1, 0.0253, 0.0304]]) {
    stroke(body, cyan, x, 0.083, -0.402, 0.083, -0.258, 0.0030);
    stroke(body, cyan, x + side * 0.0007, 0.018, -0.402, 0.018, -0.258, 0.0030);
    panel(body, face, [
      [-0.398, 0.034], [-0.398, 0.064], [-0.388, 0.072], [-0.346, 0.072],
      [-0.346, 0.034],
    ], violet, `overdrive_vent_shell_${side}`);
    for (let vent = 0; vent < 4; vent++) {
      block(body, ink, [0.0010, 0.026, 0.0045], [face + side * 0.0012, 0.052, -0.388 + vent * 0.0105], [0.28, 0, 0]);
    }
    stroke(body, edge, face + side * 0.0013, 0.0675, -0.388, 0.0675, -0.350, 0.0016);
  }

  // Stock gets a thin faceted inlay; the open butt frame stays open.
  for (const [side, x] of [[-1, -0.0286], [1, 0.0166]]) {
    block(stock, violet, [0.0018, 0.020, 0.062], [x, 0.047, 0.255]);
    block(stock, cyan, [0.0008, 0.0030, 0.048], [x + side * 0.0012, 0.047, 0.255]);
    block(stock, edge, [0.0010, 0.0045, 0.0045], [x + side * 0.0012, 0.047, 0.2845], [Math.PI / 4, 0, 0]);
  }

  // An actual geometry serial, not random decorative bars. Seven-segment glyphs read
  // OD-077 on the right receiver, front to back as that side is read.
  const glyphs = { O: 'abcdef', D: 'bcdeg', '-': 'g', 0: 'abcdef', 7: 'abc' };
  const segments = {
    a: [1, 0, 1, 1], b: [1, 1, 0.5, 1], c: [0.5, 1, 0, 1],
    d: [0, 0, 0, 1], e: [0, 0, 0.5, 0], f: [0.5, 0, 1, 0], g: [0.5, 0, 0.5, 1],
  };
  const height = 0.0105;
  [...'OD-077'].forEach((letter, index) => {
    for (const key of glyphs[letter]) {
      const [y1, u1, y2, u2] = segments[key];
      const start = -0.088 - index * height * 0.8;
      stroke(body, edge, 0.0273, 0.076 + y1 * height, start - u1 * height * 0.47,
        0.076 + y2 * height, start - u2 * height * 0.47, height * 0.11);
    }
  });

  // Magazine armor follows the curved box and stays attached through reloads.
  for (const [side, x] of [[-1, -0.0268], [1, 0.0149]]) {
    panel(magazine, x, [
      [-0.229, -0.064], [-0.180, -0.062], [-0.186, -0.104], [-0.194, -0.143],
      [-0.238, -0.136], [-0.232, -0.098],
    ], violet, `overdrive_magazine_chamfer_${side}`);
    for (let row = 0; row < 4; row++) {
      const y = -0.078 - row * 0.017;
      const z = -0.208 - row * 0.0022;
      block(magazine, carbon, [0.0010, 0.0085, 0.030], [x + side * 0.0012, y, z], [-0.12, 0, 0]);
    }
    stroke(magazine, cyan, x + side * 0.0016, -0.068, -0.188, -0.104, -0.192, 0.0030);
    stroke(magazine, cyan, x + side * 0.0016, -0.104, -0.192, -0.138, -0.200, 0.0030);
  }

  const dummy = new THREE.Object3D();
  for (const [parent, materials] of batches) {
    for (const [material, transforms] of materials) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, transforms.length);
      mesh.name = 'overdrive_batched_detail';
      transforms.forEach(({ size, position, rotation }, index) => {
        dummy.position.set(...position); dummy.rotation.set(...rotation); dummy.scale.set(...size);
        dummy.updateMatrix(); mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingBox(); mesh.computeBoundingSphere();
      parent.add(mesh);
    }
  }
}
