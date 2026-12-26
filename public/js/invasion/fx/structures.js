/**
 * Invasion structures on the client: what makes the voxels read as built things (coping, hazard
 * stripes, ribs, slit frames, gate leaves, sandbags, razor wire, hedgehogs), the damage dressing
 * (cracks, rebar), construction scaffolds and the chunks and dust of damage and collapse.
 *
 * Data: ctx.state.structures rows [id, kind, line, x, y, z, facing, hp, maxHp, stage, buildUntil, open]
 * and fx entries 'wall' [structureId, stage, x, y, z], 'wear' [structureId, step, x, y, z, column] and
 * 'breach' [line, side, x, y, z]. Flying stones and falling walls are ./masonry.js. Turrets,
 * mines and crates are drawn by ./defences.js. All decor is instanced: a handful of draw calls.
 */
import { BUILD_CATALOG, BUILD_FACINGS, BUILD_SLITS, buildShape, computeWallJoints, isWallMountable } from '../../../../shared/invasion/build.js';
import { CHUNKS, createMasonry } from './masonry.js';
import { byLoad } from '../../engine/load-level.js';
import { uploadInstances } from '../../weapons/instancing.js';
import { METAL as METAL_BLOCK, RUST as RUST_BLOCK } from '../../../../shared/world/blocks.js';

const OWN = new Set(['sandbags', 'wall', 'steelwall', 'gate', 'wire', 'traps']);
const CHUNK_COLORS = {
  sandbags: [0xa08c5e, 0x8d7a4f, 0xb9a374], wall: [0x9a968e, 0x7d7a73, 0xb8b2a5], steelwall: [0x5d646b, 0x7a4a30, 0x454b51],
  gate: [0x5d646b, 0x9a968e, 0xc8941c], traps: [0x4b4f54, 0x6e4a33, 0x5d646b], wire: [0x8b9298, 0x5d646b, 0x6e4a33],
};
const YELLOW = 0xe3a21f, BLACK = 0x1b1b1c, STEEL = 0x3b4148, STEEL_LIGHT = 0x7b848c, CAP = 0xc3bcab,
  CONCRETE = 0x8f8b83, CRACK = 0x171513, REBAR = 0x7a4a2b, AMBER = 0xffa628;
const BOXES = 12288, BAGS = 4096, COILS = 1024, LAMPS = 512, PLANES = 128;
const DOOR_SECONDS = 0.55;
const CHECK_SECONDS = 0.3;
/** Metres: full bags and coils up to CLOSE; past dressRange() the voxels alone are drawn, and the wire, which has none. */
const CLOSE = 26;
const dressRange = () => byLoad(180, 150, 110, 80);

function noise(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function helixGeometry(THREE, segments = 84, radius = 0.022) {
  class Helix extends THREE.Curve {
    getPoint(t, out = new THREE.Vector3()) {
      const a = t * Math.PI * 2 * 3.5, r = 0.43 * (1 + 0.06 * Math.sin(t * 37));
      return out.set(Math.cos(a) * r, Math.sin(a) * r, t - 0.5);
    }
  }
  return new THREE.TubeGeometry(new Helix(), segments, radius, 3, false);
}

export function create(ctx) {
  const THREE = ctx.THREE;
  if (!THREE || !ctx.root) return {};
  const group = new THREE.Group();
  group.name = 'invasion-structures';
  ctx.root.add(group);
  const owned = [];
  const batch = (geometry, material, capacity, { shadow = false } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color());
    mesh.count = 0;
    mesh.visible = false;
    mesh.userData.from = Infinity;
    mesh.userData.to = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    if (!shadow) mesh.userData.noShadow = true;
    group.add(mesh);
    owned.push(mesh);
    return mesh;
  };
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const bagGeometry = new THREE.SphereGeometry(0.5, 10, 6);
  const coilGeometry = helixGeometry(THREE);
  const farBagGeometry = new THREE.SphereGeometry(0.5, 6, 4), farCoilGeometry = helixGeometry(THREE, 28, 0.026);
  const geometries = [unitBox, bagGeometry, coilGeometry, farBagGeometry, farCoilGeometry];
  const solidMaterial = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.18 });
  const bagMaterial = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0 });
  const wireMaterial = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.75 });
  const lampMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  const planeMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const materials = [solidMaterial, bagMaterial, wireMaterial, lampMaterial, planeMaterial];
  const boxes = batch(unitBox, solidMaterial, BOXES, { shadow: true });
  const bags = batch(bagGeometry, bagMaterial, BAGS, { shadow: true });
  const coils = batch(coilGeometry, wireMaterial, COILS);
  const farBags = batch(farBagGeometry, bagMaterial, BAGS, { shadow: true });
  const farCoils = batch(farCoilGeometry, wireMaterial, COILS);
  const lamps = batch(unitBox, lampMaterial, LAMPS);
  const planes = batch(unitBox, planeMaterial, PLANES);
  const chunkMesh = batch(unitBox, solidMaterial, CHUNKS);

  const records = new Map();   // id -> record of a live structure
  const fallen = new Map();    // id -> record kept a moment after it left the rows (collapse fx)
  const masonry = createMasonry(ctx, (x, y, z, sx, sy, sz, tint, yaw, pitch) => put(chunkMesh, x, y, z, sx, sy, sz, tint, yaw, pitch));
  /** False until the first snapshot is in: what stood there already did not just go down. */
  let settled = false;
  let dirty = false, checkIn = 0, rowsSeen = null, sparkIn = 0;
  let joints = { columns: new Map(), corners: [] };
  let mountedTops = new Set(), mountedSig = '';

  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), euler = new THREE.Euler();
  const tints = new Map();     // hex -> [r, g, b] in working space

  function makeRecord(row) {
    const [id, kind, , x, y, z, facing] = row;
    const def = BUILD_CATALOG[kind], dir = BUILD_FACINGS[facing];
    const [ax, az] = dir.across, [lx, lz] = dir.along, start = -Math.floor(def.size[0] / 2);
    return {
      id, kind, x, y, z, facing, def, ax, az, lx, lz,
      ox: x + ax * start + 0.5, oz: z + az * start + 0.5, yaw: Math.atan2(-lz, lx),
      shape: buildShape(kind, { x, y, z }, facing),
      stage: 0, hp: 1, maxHp: 1, buildUntil: 0, open: false, door: 0, signature: -1, band: 0,
    };
  }

  /** Is the voxel of local cell (a, level, b) there right now? */
  function present(r, a, level, b = 0) {
    const s = a + 0;
    return !!ctx.getBlock(Math.floor(r.ox + r.ax * s + r.lx * b), r.y + level, Math.floor(r.oz + r.az * s + r.lz * b));
  }

  /** World integer (x, z) of local main-row column `a` (can be -1 or w for neighbouring columns). */
  const worldCol = (r, a, b = 0) => [Math.floor(r.ox + r.ax * a + r.lx * b), Math.floor(r.oz + r.az * a + r.lz * b)];

  /** Wall column topology record at world (wx, wz) overlapping vertical span [y, y + h), or null. */
  function wallColAt(wx, wz, y, h) {
    const col = joints.columns.get(`${wx},${wz}`);
    return col && Math.max(col.y, y) < Math.min(col.topY, y + h) ? col : null;
  }

  /** Axis-aligned world box relative to column origin (cx, cy, cz), used for unified corner pillars ("Eckpunkte"). */
  function wbox(cx, cy, cz, x0, x1, h0, h1, z0, z1, tint, mesh = boxes) {
    put(mesh, cx + (x0 + x1) / 2, cy + (h0 + h1) / 2, cz + (z0 + z1) / 2,
      x1 - x0, h1 - h0, z1 - z0, tint, 0, 0, 0);
  }

  /** A new piece goes down: dust along its foot, a few sparks where it is steel. */
  function landed(r) {
    const eye = ctx.camera?.position;
    if (!eye || Math.hypot(r.x - eye.x, r.z - eye.z) > 90) return;
    const w = r.def.size[0], x = r.x + 0.5, z = r.z + 0.5;
    for (let a = 0; a < w; a += 1.5) ctx.fx?.emit('dust', [r.ox + r.ax * a, r.y + 0.25, r.oz + r.az * a], { count: 3, scale: 0.8 });
    if (r.kind === 'wire' || r.kind === 'traps' || r.kind === 'steelwall' || r.kind === 'gate') ctx.fx?.sparks(x, r.y + 0.6, z, 8, { speed: 4, size: 0.8, life: 0.35 });
    ctx.sound?.('foundation', [x, r.y + 0.5, z], { gain: 0.55, ref: 6, max: 70, priority: 0.7 });
  }

  /** One instance; only what differs from the buffer is written and marked for upload (`send`). */
  function put(mesh, x, y, z, sx, sy, sz, tint, yaw, pitch = 0, roll = 0) {
    const index = mesh.count, span = mesh.userData;
    if (index >= mesh.instanceMatrix.count) return;
    mesh.count++;
    let rgb = tints.get(tint);
    if (!rgb) tints.set(tint, rgb = new THREE.Color(tint).toArray().map(Math.fround));
    rotation.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
    matrix.compose(position.set(x, y, z), rotation, scale.set(sx, sy, sz));
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array, e = matrix.elements;
    let changed = false;
    for (let i = 0, o = index * 16; i < 16; i++, o++) if (m[o] !== Math.fround(e[i])) { m[o] = e[i]; changed = true; }
    for (let i = 0, o = index * 3; i < 3; i++, o++) if (c[o] !== rgb[i]) { c[o] = rgb[i]; changed = true; }
    if (!changed) return;
    span.from = Math.min(span.from, index);
    span.to = index + 1;
  }

  function send(mesh) {
    const span = mesh.userData;
    mesh.visible = mesh.count > 0;
    uploadInstances(mesh, span.to, span.from);
    span.from = Infinity;
    span.to = 0;
  }

  /** A box in structure space: a across (0..width), h up from the anchor row, b along the facing (0..1 = the wall row). */
  function box(r, a0, a1, h0, h1, b0, b1, tint, pitch = 0, roll = 0, mesh = boxes) {
    const a = (a0 + a1) / 2 - 0.5, b = (b0 + b1) / 2 - 0.5;
    put(mesh, r.ox + r.ax * a + r.lx * b, r.y + (h0 + h1) / 2, r.oz + r.az * a + r.lz * b,
      b1 - b0, h1 - h0, a1 - a0, tint, r.yaw, pitch, roll);
  }

  function cracks(r, a, level, amount) {
    const n = noise(r.x + a * 3, r.y + level, r.z + r.facing);
    if (n > amount) return;
    for (const face of [1.012, -0.012]) {
      let u = a + 0.15 + noise(a, level, r.x) * 0.6, v = level + 0.95;
      for (let k = 0; k < 4; k++) {
        const q = noise(r.z + k, level * 5 + a, r.x + (face > 0 ? 9 : 2));
        const du = (q - 0.5) * 0.55, dv = -(0.17 + q * 0.12), len = Math.hypot(du, dv);
        box(r, u + du / 2 - 0.028, u + du / 2 + 0.028, v + dv / 2 - len / 2, v + dv / 2 + len / 2, face - 0.012, face + 0.012, CRACK, 0, 0);
        u = Math.min(a + 0.95, Math.max(a + 0.05, u + du));
        v += dv;
      }
    }
  }

  function rebar(r, a, level) {
    for (let k = 0; k < 3; k++) {
      const q = noise(r.x + a, level + k, r.z), from = q < 0.5 ? a : a + 1, len = 0.3 + q * 0.4;
      const to = q < 0.5 ? from + len : from - len, h = level + 0.2 + k * 0.28;
      box(r, Math.min(from, to), Math.max(from, to), h, h + 0.045, 0.3 + k * 0.17, 0.345 + k * 0.17, REBAR);
    }
  }

  /** 0 whole .. 5 about to go, as the server wears the voxels (structures/index.js wearFor). */
  function wornOf(r) {
    const k = r.hp / r.maxHp;
    return k > 0.88 ? 0 : k > 0.66 ? 1 : k > 0.5 ? 2 : k > 0.33 ? 3 : k > 0.16 ? 4 : 5;
  }

  function damageDressing(r) {
    const [w, h] = r.def.size;
    for (let a = 0; a < w; a++) for (let level = 0; level < h; level++) {
      if (r.kind === 'gate' && a > 0 && a < w - 1 && (level > 2 || r.open)) continue;
      if (present(r, a, level)) cracks(r, a, level, 0.12 + wornOf(r) * 0.16);
      else if (r.stage === 2 && level > 0 && level < h - 1 && !(BUILD_SLITS[r.kind]?.[0] === a && BUILD_SLITS[r.kind]?.[1] === level)) rebar(r, a, level);
    }
  }

  function stripes(r, a0, a1, h0, h1, face) {
    const n = Math.max(2, Math.round((a1 - a0) / 0.25)), step = (a1 - a0) / n;
    for (let i = 0; i < n; i++) box(r, a0 + i * step, a0 + (i + 1) * step, h0, h1, face, face + 0.025, i & 1 ? BLACK : YELLOW);
  }

  function slitFrame(r, a, level) {
    if (!present(r, a, level - 1) && !present(r, a, level + 1)) return;
    const h = r.def.size[1];
    const [wx, wz] = worldCol(r, a), col = wallColAt(wx, wz, r.y, h);
    const [fx, fz] = worldCol(r, a, 1), [bx, bz] = worldCol(r, a, -1);
    const frontBlocked = !!wallColAt(fx, fz, r.y, h), backBlocked = !!wallColAt(bx, bz, r.y, h);
    // On a T-junction corner column, push the exposed slit frame cleanly outside the pillar casing to avoid z-fighting.
    const pad = col?.corner ? (r.kind === 'steelwall' ? 0.12 : 0.1) : 0;
    for (const [b0, b1, blocked] of [[0.98 + pad, 1.09 + pad, frontBlocked], [-0.09 - pad, 0.02 - pad, backBlocked]]) {
      if (blocked) continue;
      box(r, a - 0.1, a + 1.1, level - 0.1, level + 0.06, b0, b1, STEEL);
      box(r, a - 0.1, a + 1.1, level + 0.94, level + 1.1, b0, b1, STEEL);
      box(r, a - 0.1, a + 0.07, level + 0.06, level + 0.94, b0, b1, STEEL);
      box(r, a + 0.93, a + 1.1, level + 0.06, level + 0.94, b0, b1, STEEL);
    }
  }

  /** Fortified corner/junction pillar ("Eckpunkt") unifying intersecting walls with zero seam or z-fighting. */
  function drawCornerPillar(col) {
    const { x, y, z, h, kind, mask } = col;
    const has = lvl => !!ctx.getBlock(x, y + lvl, z);
    if (!has(0) && !has(h - 1)) return;
    const turretAbove = mountedTops.has(`${x},${y + h - 1},${z}`);
    if (kind === 'sandbags') {
      if (!has(0)) return;
      const tones = CHUNK_COLORS.sandbags;
      for (const [row, hh] of [[0, 0], [1, 0.31], [0, 0.62]]) {
        for (const [ox, oz] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) {
          const sx = row ? 0.56 : 0.44, sz = row ? 0.44 : 0.56;
          put(bags, x + ox, y + hh + 0.17, z + oz, sx, 0.34, sz,
            tones[Math.floor(noise(x * 3 + ox * 5, Math.floor(hh * 7), z * 3 + oz * 5) * 3)], 0);
        }
      }
      put(bags, x + 0.5, y + 0.95, z + 0.5, 0.82, 0.3, 0.82, tones[0], 0);
      return;
    }
    const steel = kind === 'steelwall' || kind === 'gate';
    const topPresent = has(h - 1);
    // Stepped base plinth wrapping all 4 faces.
    if (has(0)) wbox(x, y, z, -0.18, 1.18, 0, steel ? 0.3 : 0.34, -0.18, 1.18, steel ? 0x353b41 : 0x4b4742);
    // Vertical body casing and 4 heavy corner quoin/I-beam armor ribs, drawn ONLY on solid voxel levels
    // so an open firing slit (T-junction on a slit column) or blasted hole is never covered by opaque geometry.
    const pad = steel ? 0.11 : 0.09, rib = steel ? 0.18 : 0.14;
    for (let lvl = 0; lvl < h; lvl++) {
      if (!has(lvl)) continue;
      const y0 = lvl === 0 ? 0.28 : lvl, y1 = lvl === h - 1 ? h - 0.02 : lvl + 1;
      wbox(x, y, z, -pad, 1 + pad, y0, y1, -pad, 1 + pad, steel ? STEEL : CONCRETE);
      for (const cx of [-rib, 1 - 0.04]) for (const cz of [-rib, 1 - 0.04]) {
        wbox(x, y, z, cx, cx + rib + 0.04, lvl, lvl + 1, cz, cz + rib + 0.04, steel ? 0x262b30 : STEEL);
      }
      if (steel && (lvl === 1 || lvl === 2) && has(lvl - 1)) {
        wbox(x, y, z, -0.13, 1.13, lvl - 0.08, lvl + 0.08, -0.13, 1.13, STEEL_LIGHT);
      }
    }
    if (!topPresent) return;
    // Hazard collar on exposed outer faces of the corner pillar.
    const band0 = steel ? 3.2 : 2.66, band1 = steel ? 3.8 : 2.88;
    const faceBand = (dirBit, x0, x1, z0, z1, alongZ) => {
      if (mask & dirBit) return;
      const n = 4;
      for (let i = 0; i < n; i++) {
        const tint = i & 1 ? BLACK : YELLOW;
        if (alongZ) wbox(x, y, z, x0, x1, band0, band1, i / n, (i + 1) / n, tint);
        else wbox(x, y, z, i / n, (i + 1) / n, band0, band1, z0, z1, tint);
      }
    };
    const face = steel ? 0.12 : 0.1;
    faceBand(1, 1 + face, 1 + face + 0.03, 0, 1, true);
    faceBand(2, -face - 0.03, -face, 0, 1, true);
    faceBand(4, 0, 1, 1 + face, 1 + face + 0.03, false);
    faceBand(8, 0, 1, -face - 0.03, -face, false);
    // Continuous 4-way corner coping cap slab.
    const capPad = steel ? 0.21 : 0.19, capH = steel ? 0.18 : 0.22;
    wbox(x, y, z, -capPad, 1 + capPad, h, h + capH, -capPad, 1 + capPad, steel ? STEEL : CAP);
    // Low corner bollards / crenellations give corners a fortified silhouette (omitted when a turret sits on top).
    if (!turretAbove) {
      const top = h + capH;
      for (const ox of [-0.14, 0.86]) for (const oz of [-0.14, 0.86]) {
        wbox(x, y, z, ox, ox + 0.28, top, top + 0.18, oz, oz + 0.28, steel ? STEEL_LIGHT : 0x6f6c66);
      }
      if (steel) wbox(x, y, z, 0.36, 0.64, top, top + 0.14, 0.36, 0.64, AMBER, lamps);
    }
  }

  const draw = {
    wall(r) {
      const h = r.def.size[1];
      const [lx, lz] = worldCol(r, -1), [rx, rz] = worldCol(r, 4);
      const leftCol = wallColAt(lx, lz, r.y, h), rightCol = wallColAt(rx, rz, r.y, h);
      const leftMerged = !!leftCol, rightMerged = !!rightCol;
      for (let a = 0; a < 4; a++) {
        const [wx, wz] = worldCol(r, a), col = wallColAt(wx, wz, r.y, h);
        const corner = !!col?.corner;
        const [fx, fz] = worldCol(r, a, 1), frontJoin = !!wallColAt(fx, fz, r.y, h);
        if (!corner && !frontJoin && present(r, a, 0)) box(r, a, a + 1, 0, 0.24, 1, 1.13, 0x4b4742);
        if (!present(r, a, 2) || corner) continue;
        // Seamless continuous coping across merged wall segments; crisp cap return on free ends.
        const a0 = a === 0 && !leftMerged ? -0.05 : a;
        const a1 = a === 3 && !rightMerged ? 4.05 : a + 1;
        box(r, a0, a1, 3, 3.17, -0.14, 1.14, CAP);
        if (!frontJoin) stripes(r, a, a + 1, 2.66, 2.88, 1);
      }
      for (const [a, nbCol, endBox, seamBox] of [
        [0, leftCol, [-0.06, 0.18], [0, 0.07]],
        [3, rightCol, [3.82, 4.06], [3.93, 4]],
      ]) {
        const [wx, wz] = worldCol(r, a), col = wallColAt(wx, wz, r.y, h);
        if (col?.corner) continue;
        if (present(r, a, 0) && present(r, a, 1)) {
          if (nbCol) { if (!nbCol.corner) box(r, seamBox[0], seamBox[1], 0, 2.98, 1, 1.07, 0x5d6268); }
          else box(r, endBox[0], endBox[1], 0, 2.98, -0.04, 1.12, CONCRETE);
        }
      }
      if (present(r, 0, 1, -1)) box(r, 0, 1, 1.95, 2.13, -1.06, 0.06, CAP, 0, 0.5);
      else if (present(r, 0, 0, -1)) box(r, 0.1, 0.9, 1, 1.18, -0.95, -0.2, CONCRETE, 0, 0.3);
      slitFrame(r, 2, 1);
    },
    steelwall(r) {
      const h = r.def.size[1];
      const [lx, lz] = worldCol(r, -1), [rx, rz] = worldCol(r, 4);
      const leftCol = wallColAt(lx, lz, r.y, h), rightCol = wallColAt(rx, rz, r.y, h);
      const leftMerged = !!leftCol, rightMerged = !!rightCol;
      for (let a = 0; a < 4; a++) {
        const [wx, wz] = worldCol(r, a), col = wallColAt(wx, wz, r.y, h);
        const corner = !!col?.corner;
        const [fx, fz] = worldCol(r, a, 1), frontJoin = !!wallColAt(fx, fz, r.y, h);
        for (let level = 0; level < 4; level++) {
          if (!present(r, a, level) || corner) continue;
          if (level === 3) {
            const a0 = a === 0 && !leftMerged ? -0.05 : a;
            const a1 = a === 3 && !rightMerged ? 4.05 : a + 1;
            if (!frontJoin) stripes(r, a, a + 1, 3.2, 3.8, 1);
            box(r, a0, a1, 4, 4.12, -0.08, 1.12, STEEL);
            continue;
          }
          if (!frontJoin) {
            box(r, a, a + 1, level + 0.93, level + 1.05, 1, 1.09, STEEL);
            for (const u of [0.18, 0.82]) box(r, a + u - 0.04, a + u + 0.04, level + 0.46, level + 0.54, 1, 1.06, STEEL_LIGHT);
          }
        }
      }
      const ribs = [
        [0, leftMerged ? [0, 0.09] : [-0.04, 0.18]],
        [2, [1.92, 2.08]],
        [3, rightMerged ? [3.91, 4] : [3.82, 4.04]],
      ];
      for (const [colIdx, [r0, r1]] of ribs) {
        const [wx, wz] = worldCol(r, colIdx), col = wallColAt(wx, wz, r.y, h);
        if (col?.corner) continue;
        for (let level = 0; level < 4; level++) {
          if (present(r, colIdx, level)) box(r, r0, r1, level, level + 1, 1, 1.15, STEEL);
        }
      }
      for (const a of [0, 3]) if (present(r, a, 1, -1)) box(r, a + 0.35, a + 0.65, 1.15, 3.35, -0.85, -0.6, STEEL, 0, -0.38);
      slitFrame(r, 1, 1);
    },
    gate(r) {
      for (const a of [0, 6]) {
        if (!present(r, a, 3)) continue;
        box(r, a - 0.08, a + 1.08, 4, 4.18, -0.14, 1.14, STEEL);
        stripes(r, a, a + 1, 3.15, 3.85, 1);
        box(r, a + 0.36, a + 0.64, 4.18, 4.42, 0.36, 0.64, r.open ? 0x39ff6a : r.stage === 2 ? 0xff3b28 : AMBER, 0, 0, lamps);
        box(r, a, a + 1, 0, 0.24, 1, 1.13, 0x4b4742);
      }
      box(r, 1, 6, 0, 0.07, 0.28, 0.72, STEEL);
      // Two leaves over the door voxels; they run into the pillars as the door opens.
      const ease = r.door * r.door * (3 - 2 * r.door), half = 2.5 * (1 - 0.93 * ease);
      // A shut door that is damaged is plated cell by cell: holes show, the plates rust and split.
      const plated = !r.open && r.door === 0 && r.stage > 0, plate = r.stage === 1 ? 0x6b5446 : 0x7c3f22;
      for (const [b0, b1] of [[1, 1.11], [-0.11, 0]]) {
        if (plated) {
          const out0 = b0 > 0.5 ? b1 : b0 - 0.03, out1 = out0 + 0.03;
          for (let a = 1; a < 6; a++) for (let level = 0; level < 3; level++) {
            if (!present(r, a, level)) continue;
            box(r, a, a + 1, Math.max(0.08, level), Math.min(2.95, level + 1), b0, b1, plate);
            box(r, a + 0.02, a + 0.98, level + 0.5, level + 0.63, out0, out1, STEEL);
            const q = noise(r.x + a, level, r.z);
            if (q < (r.stage === 1 ? 0.4 : 0.8)) box(r, a + 0.47, a + 0.53, level + 0.1, level + 0.95, out0, out1 + 0.01, CRACK, (q - 0.4) * 1.6);
          }
          continue;
        }
        for (const side of [0, 1]) {
          const a0 = side ? 6 - half : 1, a1 = a0 + half;
          if (!r.open && !present(r, side ? 5 : 1, 0)) continue;
          box(r, a0, a1, 0.08, 2.95, b0, b1, 0x555d64);
          const out0 = b0 > 0.5 ? b1 : b0 - 0.03, out1 = out0 + 0.03;
          for (const h of [0.55, 1.5, 2.45]) box(r, a0 + 0.02, a1 - 0.02, h, h + 0.13, out0, out1, STEEL);
          box(r, side ? a0 : a1 - 0.14 * half, side ? a0 + 0.14 * half : a1, 0.08, 2.95, out0, out1, YELLOW);
        }
      }
    },
    sandbags(r) {
      const tones = CHUNK_COLORS.sandbags, sag = r.stage === 2 ? 0.75 : 1, mesh = r.band ? farBags : bags;
      const [lx, lz] = worldCol(r, -1), [rx, rz] = worldCol(r, 4);
      const leftMerged = !!wallColAt(lx, lz, r.y, 1), rightMerged = !!wallColAt(rx, rz, r.y, 1);
      for (let a = 0; a < 4; a++) {
        const [wx, wz] = worldCol(r, a), col = wallColAt(wx, wz, r.y, 1);
        if (!present(r, a, 0) || col?.corner) continue;
        const bag = (u, h, b, roll) => box(r, a + u - 0.3, a + u + 0.3, h, h + 0.33 * sag, b - 0.24, b + 0.24,
          tones[Math.floor(noise(r.x + a * 7, Math.floor(h * 9), r.z + Math.floor(u * 5)) * 3)], 0, roll, mesh);
        for (const [row, h] of [[0, 0], [1, 0.31], [0, 0.62]]) {
          for (const u of row ? [0.02, 0.52] : [0.27, 0.77]) { bag(u, h * sag, 1.02, 0); bag(u, h * sag, -0.02, 0); }
        }
        if (r.stage < 2 || noise(r.x, a, r.z) > 0.5) { bag(0.27, 0.93, 0.5, 0.06); bag(0.77, 0.93, 0.5, -0.07); }
      }
      // Bridge sandbag courses cleanly across merged straight seams.
      if (leftMerged && present(r, 0, 0)) box(r, -0.22, 0.22, 0.31 * sag, 0.64 * sag, 0.24, 0.76, tones[1], 0, 0.04, mesh);
      if (rightMerged && present(r, 3, 0)) box(r, 3.78, 4.22, 0.31 * sag, 0.64 * sag, 0.24, 0.76, tones[0], 0, -0.04, mesh);
    },
    wire(r) {
      if (r.stage > 2) return;
      // Bright steel, then sagging with rust in it, then flat red coils with two torn out: about to go.
      const squash = [1, 0.75, 0.48][r.stage], tints = [[0x8e969d, 0xaab1b7], [0x8a5a3c, 0xaab1b7], [0x7a3318, 0xa04a22]][r.stage];
      for (let a = 0; a < 4; a++) for (const b of [0.5, 1.5]) {
        if (r.stage === 2 && a === (b < 1 ? 1 : 2)) continue;
        const x = r.ox + r.ax * a + r.lx * (b - 0.5), z = r.oz + r.az * a + r.lz * (b - 0.5);
        const g = ctx.groundAt ? ctx.groundAt(x, r.y, z) : r.y;
        put(r.band ? farCoils : coils, x, g + 0.45 * squash, z, 1, squash, 1.02, tints[a & 1], r.yaw);
      }
      for (const a of [0.06, 2, 3.94]) {
        const x = r.ox + r.ax * (a - 0.5) + r.lx * 0.5, z = r.oz + r.az * (a - 0.5) + r.lz * 0.5;
        const g = ctx.groundAt ? ctx.groundAt(x, r.y, z) : r.y;
        put(boxes, x, g + 0.6, z, 0.1, 1.2, 0.1, 0x5a4a38, r.yaw, 0, (noise(r.x, a * 9, r.z) - 0.5) * 0.3 * (1 + r.stage));
      }
    },
    traps(r) {
      // Steel, then rust, then glowing rust on bent stumps with a bar torn off: about to go.
      const ruined = r.stage === 2, tint = [0x4b4f54, 0x6e4a33, 0x9a3b1a][r.stage] ?? 0x9a3b1a;
      // Only the hedgehog's own steel counts: its foot can be buried in a bank.
      const steel = (a, level, b) => {
        const id = ctx.getBlock(Math.floor(r.ox + r.ax * a + r.lx * b), r.y + level, Math.floor(r.oz + r.az * a + r.lz * b));
        return id === METAL_BLOCK || id === RUST_BLOCK;
      };
      for (const [a, b] of [[0, 0], [2, 1], [4, 0]]) {
        const tall = steel(a, 1, b);
        if (!tall && !steel(a, 0, b)) continue;
        const h = tall ? 1.05 : 0.6, x = a + 0.5, z = b + 0.5, L = tall ? 1.55 : 1, lean = ruined ? (a - 1) * 0.12 : 0;
        box(r, x - 0.1, x + 0.1, h - L, h + L, z - 0.1, z + 0.1, tint, 0.78 + lean, 0);
        box(r, x - 0.1, x + 0.1, h - L, h + L, z - 0.1, z + 0.1, tint, -0.78, 0.45 + lean);
        if (!ruined) box(r, x - 0.1, x + 0.1, h - L, h + L, z - 0.1, z + 0.1, STEEL, 0, 0.95);
        box(r, x - 0.56, x + 0.56, tall ? 1.99 : 0.99, tall ? 2.1 : 1.1, z - 0.56, z + 0.56, ruined ? tint : STEEL);
      }
    },
  };

  function scaffold(r, now) {
    const [w, h, d] = r.def.size, left = Math.max(0, r.buildUntil - now);
    const k = Math.min(1, Math.max(0, 1 - left / (r.def.buildMs || 4000)));
    const height = r.def.block === null ? 1.1 : h, back = -0.3, front = (r.kind === 'wire' || r.kind === 'traps' ? d : 1) + 0.3;
    for (const a of [-0.15, w / 2, w + 0.15]) for (const b of [back, front]) box(r, a - 0.045, a + 0.045, 0, height + 0.5, b - 0.045, b + 0.045, 0xb98a2e);
    for (const b of [back, front]) for (let y = 1; y <= height + 0.4; y += 1) box(r, -0.2, w + 0.2, y - 0.035, y + 0.035, b - 0.035, b + 0.035, 0x8d939a);
    const y = k * height;
    box(r, -0.15, w + 0.15, y - 0.03, y + 0.05, back, front, AMBER, 0, 0, planes);
    if (sparkIn <= 0 && ctx.fx) {
      const a = Math.random() * w - 0.5, b = (Math.random() < 0.5 ? back + 0.3 : front - 0.3) - 0.5;
      ctx.fx.sparks(r.ox + r.ax * a + r.lx * b, r.y + y, r.oz + r.az * a + r.lz * b, 5, { speed: 3.5, size: 0.6, life: 0.3 });
    }
  }

  /** 0 close, 1 further off, 2 too far for dressing; the edges are a little sticky. */
  function bandOf(r) {
    const eye = ctx.camera?.position;
    if (!eye) return 0;
    const d = Math.hypot(r.x - eye.x, r.z - eye.z), edge = dressRange();
    if (d > (r.band === 2 ? edge : edge + 12)) return 2;
    return d > (r.band ? CLOSE : CLOSE + 6) ? 1 : 0;
  }

  function rebuild() {
    boxes.count = bags.count = coils.count = lamps.count = farBags.count = farCoils.count = 0;
    joints = computeWallJoints([...records.values()]);
    for (const r of records.values()) {
      r.band = bandOf(r);
      if (r.buildUntil > 0 && r.kind === 'wire') continue;
      if (r.band === 2 && r.kind !== 'wire') continue;
      draw[r.kind](r);
      if (wornOf(r) > 0 && (r.kind === 'wall' || r.kind === 'steelwall' || r.kind === 'gate')) damageDressing(r);
    }
    const eye = ctx.camera?.position, edge = dressRange() + 12;
    for (const col of joints.corners) {
      if (eye && Math.hypot(col.x - eye.x, col.z - eye.z) > edge) continue;
      drawCornerPillar(col);
    }
    for (const mesh of [bags, coils, lamps, farBags, farCoils]) send(mesh);
    baseBoxes = boxes.count;
    dirty = false;
  }
  let baseBoxes = 0;

  function signature(r) {
    let sig = 17;
    for (const c of r.shape) sig = (sig * 31 + (ctx.getBlock(c.x, c.y, c.z) || 0)) | 0;
    return sig;
  }

  function burst(r, count, force, pick) {
    const tones = CHUNK_COLORS[r.kind] ?? CHUNK_COLORS.wall, cells = r.shape.filter(pick);
    if (!cells.length) return;
    for (let i = 0; i < count; i++) {
      const c = cells[Math.floor(Math.random() * cells.length)], out = (1 + Math.random() * force) * (Math.random() < 0.7 ? -1 : 1);
      masonry.chunk(c.x + Math.random(), c.y + Math.random(), c.z + Math.random(),
        r.lx * out + (Math.random() - 0.5) * force, Math.random() * force * 0.9, r.lz * out + (Math.random() - 0.5) * force,
        0.14 + Math.random() * Math.random() * 0.55, tones[Math.floor(Math.random() * tones.length)]);
    }
  }

  function centre(r, h) {
    const a = r.def.size[0] / 2 - 0.5;
    return [r.ox + r.ax * a, r.y + h, r.oz + r.az * a];
  }

  function onStage(id, stage, x, y, z) {
    const r = records.get(id) ?? fallen.get(id);
    if (!r || !OWN.has(r.kind)) return;
    const before = r.stage, fx = ctx.fx, [cx, cy, cz] = centre(r, r.def.size[1] * 0.55);
    r.stage = stage;
    dirty = true;
    if (stage < before || (stage === before && stage < 3)) {
      fx?.sparks(cx, cy, cz, 14, { speed: 4, size: 0.7, life: 0.5 });
      return;
    }
    if (r.kind === 'wire') { fx?.sparks(x, y + 0.5, z, 10); return; }
    const h = r.def.size[1];
    if (stage === 3) {
      // A wall that went over has thrown its stones already ('wallfall' comes first).
      burst(r, r.fell ? 12 : 18 + r.shape.length * 3, 5.5, () => true);
      const [w] = r.def.size;
      for (let a = 0; a < w; a++) {
        const p = [r.ox + r.ax * a, r.y + 0.6, r.oz + r.az * a];
        fx?.emit('dust', p, { count: r.fell ? 2 : 9, scale: 1.9, color0: [0.25, 0.22, 0.18], color1: [0.33, 0.29, 0.25], alpha: 0.6 });
        fx?.emit('debris', p, { count: 8 });
      }
      fx?.emit('smoke', [cx, cy, cz], { count: 7, scale: 1.3, color0: [0.27, 0.24, 0.21], color1: [0.36, 0.33, 0.3] });
      fx?.shakeAt?.(cx, cy, cz, 5);
      fallen.delete(id);
      records.delete(id);
    } else {
      burst(r, stage === 1 ? 9 : 22, stage === 1 ? 2.5 : 4, c => c.level >= (stage === 1 ? h - 1 : Math.min(1, h - 1)));
      fx?.emit('dust', [cx, cy, cz], { count: stage === 1 ? 7 : 14, scale: stage === 1 ? 1 : 1.5, color0: [0.25, 0.22, 0.18], color1: [0.33, 0.29, 0.25], alpha: 0.6 });
      fx?.shakeAt?.(cx, cy, cz, stage === 1 ? 1.5 : 3);
    }
  }

  function onWear(id, column) {
    const r = records.get(id);
    if (!r) return;
    const k = 1 - r.hp / r.maxHp, h = Math.min(1.5, r.def.size[1] - 1), a = Math.min(r.def.size[0] - 1, column);
    const tones = CHUNK_COLORS[r.kind] ?? CHUNK_COLORS.wall;
    // Out of both faces: the side that is hit and the side somebody stands behind.
    for (const face of [1, -1]) masonry.chips(r.ox + r.ax * a + r.lx * 0.6 * face, r.y + h, r.oz + r.az * a + r.lz * 0.6 * face, r.lx * face, r.lz * face, tones, k);
    ctx.fx?.shakeAt?.(r.ox + r.ax * a, r.y + h, r.oz + r.az * a, 1 + k * 2);
  }

  function updateChunks(dt) {
    chunkMesh.count = 0;
    masonry.update(dt, true);
    send(chunkMesh);
  }

  return {
    onState(state) {
      const rows = state?.structures;
      if (!Array.isArray(rows) || rows === rowsSeen) return;
      rowsSeen = rows;
      const live = new Set(), nextMounted = new Set();
      let mountKey = '';
      for (const row of rows) {
        if (isWallMountable(row[1]) && row[9] < 3) {
          mountKey += `${row[0]}:${row[3]},${row[4]},${row[5]};`;
          for (const c of buildShape(row[1], { x: row[3], y: row[4], z: row[5] }, row[6])) {
            if (c.level === 0) nextMounted.add(`${c.x},${c.y - 1},${c.z}`);
          }
        }
        if (!OWN.has(row[1])) continue;
        live.add(row[0]);
        let r = records.get(row[0]);
        if (!r) {
          records.set(row[0], r = makeRecord(row));
          if (settled) landed(r);
          r.stage = row[9];
          r.door = row[11] ? 1 : 0;
          dirty = true;
        }
        const worn = wornOf(r);
        const open = !!row[11], until = row[10] || 0;
        if (r.stage !== row[9] || r.open !== open || !r.buildUntil !== !until) dirty = true;
        r.hp = row[7]; r.maxHp = row[8]; r.stage = row[9]; r.buildUntil = until; r.open = open; r.mend = row[12] || 0;
        if (wornOf(r) !== worn) dirty = true;
      }
      if (mountKey !== mountedSig) { mountedSig = mountKey; mountedTops = nextMounted; dirty = true; }
      for (const [id, r] of records) {
        if (live.has(id)) continue;
        records.delete(id);
        r.goneFor = 0;
        fallen.set(id, r);
        dirty = true;
      }
      settled = true;
    },
    onEvent(entry) {
      masonry.onEvent(entry);
      if (entry[0] === 'wallfall') { const r = records.get(entry[1]) ?? fallen.get(entry[1]); if (r) r.fell = true; return; }
      if (entry[0] === 'wear') { onWear(entry[1], entry[6]); return; }
      if (entry[0] === 'wall') onStage(entry[1], entry[2], entry[3], entry[4], entry[5]);
      else if (entry[0] === 'breach') {
        const [, , , x, y, z] = entry, fx = ctx.fx;
        if (!fx) return;
        fx.emit('dust', [x + 0.5, y + 1.5, z + 0.5], { count: 26, scale: 2.8, color0: [0.25, 0.22, 0.18], color1: [0.33, 0.29, 0.25], alpha: 0.6 });
        fx.emit('smokeColumn', [x + 0.5, y + 0.8, z + 0.5], { count: 8, scale: 0.8, color0: [0.4, 0.38, 0.35] });
        fx.emit('ember', [x + 0.5, y + 1, z + 0.5], { count: 18, scale: 1.2 });
        fx.shakeAt?.(x, y, z, 7);
      }
    },
    update(dt, frame) {
      const now = frame.serverTime;
      for (const [id, r] of fallen) if ((r.goneFor += dt) > 3) fallen.delete(id);
      for (const r of records.values()) {
        if (r.kind !== 'gate') continue;
        const want = r.open ? 1 : 0;
        if (r.door === want) continue;
        r.door = want > r.door ? Math.min(1, r.door + dt / DOOR_SECONDS) : Math.max(0, r.door - dt / DOOR_SECONDS);
        dirty = true;
      }
      checkIn -= dt;
      if (checkIn <= 0) {
        // Voxel deltas may land after the rows: the decor follows what is really there.
        checkIn = CHECK_SECONDS;
        for (const r of records.values()) {
          const sig = signature(r);
          if (sig !== r.signature || bandOf(r) !== r.band) { r.signature = sig; dirty = true; }
        }
      }
      if (dirty) rebuild();
      boxes.count = baseBoxes;
      planes.count = 0;
      sparkIn -= dt;
      if (Number.isFinite(now)) for (const r of records.values()) {
        if (r.buildUntil > now) scaffold(r, now);
        // Somebody is mending it: sparks run over the damage.
        else if (r.mend === 1 && sparkIn <= 0 && ctx.fx) {
          const a = Math.random() * r.def.size[0] - 0.5, b = Math.random() < 0.5 ? 0.6 : -0.6;
          ctx.fx.sparks(r.ox + r.ax * a + r.lx * b, r.y + Math.random() * r.def.size[1], r.oz + r.az * a + r.lz * b, 6, { speed: 3, size: 0.7, life: 0.35 });
        }
      }
      if (sparkIn <= 0) sparkIn = 0.14;
      send(boxes);
      send(planes);
      if (masonry.busy || chunkMesh.count) updateChunks(dt);
      else masonry.update(dt, false);
    },
    dispose() {
      for (const mesh of owned) { group.remove(mesh); mesh.dispose?.(); }
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      group.parent?.remove(group);
      records.clear();
      fallen.clear();
      masonry.dispose();
    },
  };
}
