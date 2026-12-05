import * as THREE from '../../vendor/three.module.js';
import { imagegenMap } from '../../engine/blender-assets.js';

// FOUNDRY / FN-06. Copper furnace cladding, refractory fins, mechanically fastened
// doors and a pressure dial. Heat cells and the thermal barrels remain the live
// weapon's instrumentation; this layer adds no animated glow and never repaints
// them. Coordinates are measured on the Blender HYDRA: a faceted motor housing of
// radius 0.093 around y 0.055 and a 0.118 drum centred at (0.005, -0.178, -0.25).
const DRUM = Object.freeze({ x: 0.005, y: -0.178, z: -0.2495, radius: 0.118 });

export function apply(model, ctx) {
  const palette = {
    gunmetal: { color: 0xe4c8ae, texture: 'palette/aged-copper', roughness: 0.36, metalness: 0.74 },
    'machined steel': { color: 0xf6d6a6, texture: 'palette/aged-brass', roughness: 0.3, metalness: 0.8 },
    'dark steel': { color: 0x8f8a86, texture: 'palette/phosphated-steel', roughness: 0.55, metalness: 0.6 },
    'orange paint': { color: 0xe6d3ad, texture: 'palette/ivory-ceramic', roughness: 0.9, metalness: 0.04 },
    // Procedural fallback palette.
    0x62694a: { color: 0x9d4e2a, roughness: 0.48, metalness: 0.68 },
    0x889071: { color: 0xcd9563, roughness: 0.34, metalness: 0.72 },
    0x454b52: { color: 0x29323a, roughness: 0.42, metalness: 0.78 },
    0x3c4046: { color: 0x414856, roughness: 0.38, metalness: 0.76 },
    0x22252a: { color: 0x191d20, roughness: 0.85, metalness: 0.2 },
    0x15171a: { color: 0x13191d, roughness: 0.82, metalness: 0.18 },
    0xb09a72: { color: 0xd9a455, roughness: 0.55, metalness: 0.48 },
    0xc9a227: { color: 0xbd8150, roughness: 0.35, metalness: 0.8 },
  };
  // Hands are character-owned, even when a builder mounts them under the body.
  for (const child of model.body.children) {
    if (!['hand_l', 'hand_r'].includes(child.name)) ctx.tint(child, palette);
  }
  ctx.tint(model.mag, palette);
  ctx.tint(model.bolt, palette);
  ctx.tint(model.triggerGroup, palette);
  const cover = model.extra.getObjectByName('minigun_feed_cover');
  if (cover) ctx.tint(cover, palette);
  // If the HYDRA failed to load, its procedural stand-in keeps the paint only:
  // the cladding below would float off a different shape.
  if (model.body.userData.blenderAsset !== 'hydra') return;

  const copperScan = imagegenMap('palette/aged-copper');
  const copper = ctx.material(copperScan ? 0xffd2b8 : 0xad582f,
    { roughness: 0.4, metalness: 0.72, ...(copperScan ? { map: copperScan } : {}) });
  const steel = ctx.material(0xb9c0c4, { roughness: 0.35, metalness: 0.8 });
  const black = ctx.material(0x151a1e, { roughness: 0.8, metalness: 0.26 });
  const ceramic = ctx.material(0xdcc9a4, { roughness: 0.94, metalness: 0.05 });
  const ochre = ctx.material(0xf2ad2e, { roughness: 0.55, metalness: 0.25 });
  const body = ctx.group(model.body, 'foundry_furnace_cladding');
  const drum = ctx.group(model.mag, 'foundry_ammunition_drum');
  const rotor = model.body.getObjectByName('minigun_rotor');
  const collars = rotor ? ctx.group(rotor, 'foundry_rotating_collars') : null;

  // Each owner/material pair is one draw, including fasteners, markings and fins.
  const batches = new Map();
  const block = (parent, material, size, position, rotation = [0, 0, 0]) => {
    if (!batches.has(parent)) batches.set(parent, new Map());
    const materials = batches.get(parent);
    if (!materials.has(material)) materials.set(material, []);
    materials.get(material).push({ size, position, rotation });
  };
  const sideStroke = (parent, material, x, y1, z1, y2, z2, thickness = 0.0012) => {
    block(parent, material, [0.0008, thickness, Math.hypot(y2 - y1, z2 - z1)],
      [x, (y1 + y2) / 2, (z1 + z2) / 2], [-Math.atan2(y2 - y1, z2 - z1), 0, 0]);
  };
  /** A chamfered furnace door on a side face, from z0 to z1 and y0 to y1. */
  const door = (x, z0, z1, y0, y1, name) => {
    const c = 0.009;
    const outline = [[z0 + c, y0], [z0, y0 + c], [z0, y1 - c], [z0 + c, y1],
      [z1 - c, y1], [z1, y1 - c], [z1, y0 + c], [z1 - c, y0]];
    const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.0024, bevelEnabled: true, bevelSegments: 1,
      bevelThickness: 0.0007, bevelSize: 0.0012, steps: 1, curveSegments: 1,
    });
    geometry.rotateY(Math.PI / 2);
    geometry.translate(x - 0.0012, 0, 0);
    const mesh = new THREE.Mesh(geometry, copper);
    mesh.name = name;
    body.add(mesh);
  };
  const fastener = (parent, x, y, z) => {
    block(parent, steel, [0.0022, 0.0056, 0.0056], [x, y, z], [Math.PI / 4, 0, 0]);
    block(parent, black, [0.0006, 0.001, 0.0034], [x + Math.sign(x) * 0.0014, y, z]);
  };

  for (const side of [-1, 1]) {
    // The large stoking door covers the raised hatch; a smaller one sits behind it.
    door(side * 0.0992, -0.312, -0.184, 0.024, 0.092, `foundry_copper_tile_${side}_0`);
    door(side * 0.0950, -0.172, -0.100, 0.028, 0.088, `foundry_copper_tile_${side}_1`);
    block(body, black, [0.0010, 0.040, 0.082], [side * 0.1012, 0.058, -0.248]);
    for (let slit = 0; slit < 6; slit++) {
      block(body, ceramic, [0.0016, 0.032, 0.0054],
        [side * 0.1022, 0.058, -0.281 + slit * 0.0132], [0.22, 0, 0]);
    }
    for (const [y, z] of [[0.033, -0.301], [0.083, -0.301], [0.033, -0.195], [0.083, -0.195]]) {
      fastener(body, side * 0.1015, y, z);
    }
    for (const [y, z] of [[0.036, -0.108], [0.080, -0.108], [0.036, -0.164], [0.080, -0.164]]) {
      fastener(body, side * 0.0972, y, z);
    }
    // A continuous hazard strip on the lower facet, clear of the feed and the grips.
    block(body, ochre, [0.002, 0.012, 0.214], [side * 0.0822, 0.013, -0.205], [0, 0, side * -0.42]);
    for (let stripe = 0; stripe < 15; stripe++) {
      block(body, black, [0.0008, 0.013, 0.0062],
        [side * 0.0836, 0.0124, -0.300 + stripe * 0.0136], [0.5, 0, side * -0.42]);
    }
    // Refractory fins ride the upper facet below the carry handle.
    for (let brick = 0; brick < 8; brick++) {
      block(body, ceramic, [0.0075, 0.019, 0.016], [side * 0.0765, 0.1045, -0.298 + brick * 0.0262],
        [0, 0, side * 0.72]);
    }
  }
  // The small stamped serial reads FN-06 on the left rear door. Geometry stays crisp without a texture.
  const glyphs = {
    F: [[0, 0, 0, 1], [0, 1, .55, 1], [0, .55, .45, .55]],
    N: [[0, 0, 0, 1], [0, 1, .55, 0], [.55, 0, .55, 1]],
    '-': [[.07, .5, .48, .5]],
    0: [[0, 0, 0, 1], [0, 1, .55, 1], [.55, 1, .55, 0], [.55, 0, 0, 0]],
    6: [[.55, 1, 0, 1], [0, 1, 0, 0], [0, 0, .55, 0], [.55, 0, .55, .5], [.55, .5, 0, .5]],
  };
  [...'FN-06'].forEach((letter, index) => {
    const start = -0.159 + index * 0.0102;
    for (const [u1, v1, u2, v2] of glyphs[letter]) {
      sideStroke(body, black, -0.0970, 0.051 + v1 * 0.015, start + u1 * 0.014,
        0.051 + v2 * 0.015, start + u2 * 0.014, 0.0021);
    }
  });

  // A raised analogue gauge on the right stoking door. It is a fixed cosmetic pressure
  // dial, deliberately separate from the five functioning heat cells.
  const gauge = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0032, 4, 20), steel);
  gauge.rotation.y = Math.PI / 2;
  gauge.position.set(0.1045, 0.058, -0.248);
  gauge.name = 'foundry_pressure_gauge_bezel';
  body.add(gauge);
  const dial = ctx.cylinder(body, 0.0222, 0.003, [0.1038, 0.058, -0.248], ceramic,
    { segments: 20, rotation: [0, Math.PI / 2, 0] });
  dial.name = 'foundry_pressure_gauge_face';
  for (let mark = 0; mark < 9; mark++) {
    const a = -Math.PI * 0.78 + mark / 8 * Math.PI * 1.56;
    const y = 0.058 + Math.cos(a) * 0.0168, z = -0.248 + Math.sin(a) * 0.0168;
    block(body, mark > 6 ? ochre : black, [0.0008, 0.0052, 0.0018], [0.1056, y, z], [a, 0, 0]);
  }
  sideStroke(body, black, 0.1058, 0.058, -0.248, 0.070, -0.237, 0.0022);
  block(body, steel, [0.0014, 0.0045, 0.0045], [0.1062, 0.058, -0.248]);

  // Copper armor ribs follow the drum where neither the belt nor the feed meets it.
  for (let facet = 0; facet < 7; facet++) {
    const a = (-150 + facet * 30) * Math.PI / 180;
    const at = radius => [DRUM.x + Math.cos(a) * radius, DRUM.y + Math.sin(a) * radius];
    block(drum, copper, [0.004, 0.036, 0.128], [...at(DRUM.radius + 0.001), DRUM.z], [0, 0, a]);
    block(drum, black, [0.0012, 0.018, 0.080], [...at(DRUM.radius + 0.0034), DRUM.z], [0, 0, a]);
    for (const z of [DRUM.z - 0.052, DRUM.z + 0.052]) {
      block(drum, steel, [0.002, 0.0072, 0.0072], [...at(DRUM.radius + 0.0036), z], [0, 0, a]);
    }
  }
  // Witness marks on the rear end cap, the face the shooter sees.
  for (let mark = 0; mark < 12; mark++) {
    const a = mark * Math.PI / 6;
    block(drum, mark % 3 === 0 ? ochre : copper, [0.022, 0.0065, 0.002],
      [DRUM.x + Math.cos(a) * 0.078, DRUM.y + Math.sin(a) * 0.078, -0.1615], [0, 0, a]);
  }

  if (collars) {
    // Copper hoops belong to the existing rotor collars. Nothing spans the open
    // central sight gap or reaches past any of the six muzzle openings.
    for (const z of [-0.501, -0.825]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0815, 0.0042, 4, 24), copper);
      ring.position.z = z;
      ring.name = 'foundry_copper_rotor_ring';
      collars.add(ring);
      for (let lug = 0; lug < 6; lug++) {
        const a = lug * Math.PI / 3;
        block(collars, steel, [0.0045, 0.011, 0.016],
          [Math.cos(a) * 0.0862, Math.sin(a) * 0.0862, z], [0, 0, a]);
      }
    }
  }

  const dummy = new THREE.Object3D();
  for (const [parent, materials] of batches) {
    for (const [material, transforms] of materials) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, transforms.length);
      mesh.name = 'foundry_batched_detail';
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
