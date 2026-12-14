// Shared procedural 3D cockpit builder, paint-wear material toolkit, and live
// canvas MFD / gauge renderer for Conquest first-person vehicle interiors.
// All materials stay within the standard cockpit shader families (vertex-lit
// steel with optional wear map, tone-unmapped basic displays/needles/lamps, and
// translucent HUD glass) and keep fog enabled for VehicleView invariants.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';

export const COCKPIT_COLORS = Object.freeze({
  rubber: 0x1b1d1b,
  leather: 0x2b241d,
  steel: 0x8d938c,
  gunmetal: 0x383e40,
  darkSteel: 0x24282b,
  panel: 0x1e2226,
  coaming: 0x15181b,
  console: 0x2a2f33,
  black: 0x111314,
  chrome: 0xbac0b8,
  brass: 0xa08136,
  amber: 0xd99b2a,
  red: 0xb8362a,
  olive: 0x454c34,
  cushion: 0x3b3d34,
  hazardY: 0xd8a228,
  hudGreen: 0x7ef29a,
});

const WEAR_REPEAT = 1.6;
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

export const hash2 = (x, z) => {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

export const shadeHex = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();

export const mixHex = (base, blot, t = 0.5) => new THREE.Color(base).lerp(new THREE.Color(blot), t).getHex();

/** Matte, slightly desaturated interior paint so low sunlight never bleaches flat steel. */
export const fadedInterior = hex => {
  const color = new THREE.Color(hex);
  const grey = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  return color.lerp(new THREE.Color(grey, grey, grey), 0.3).multiplyScalar(0.84).getHex();
};

/** Vertex colors with baked sky/underside shading + metre-true planar UVs for uniform paint wear. */
export function tintGeometry(geometry, hex, shadeAt = null) {
  const out = geometry.index ? geometry.toNonIndexed() : geometry;
  if (out !== geometry) geometry.dispose();
  if (!out.attributes.normal) out.computeVertexNormals();
  const color = new THREE.Color(hex);
  const position = out.attributes.position;
  const normal = out.attributes.normal;
  const count = position.count;
  const colors = new Float32Array(count * 3);
  let uv = out.attributes.uv;
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
    out.setAttribute('uv', uv);
  }
  for (let i = 0; i < count; i++) {
    const k = (0.9 + normal.getY(i) * 0.14 + normal.getZ(i) * 0.04) * (shadeAt ? shadeAt(position.getY(i), position.getZ(i)) : 1);
    colors[i * 3] = Math.min(1.3, color.r * k);
    colors[i * 3 + 1] = Math.min(1.3, color.g * k);
    colors[i * 3 + 2] = Math.min(1.3, color.b * k);
  }
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    n.set(0, 0, 0);
    for (let j = i; j < i + 3 && j < count; j++) {
      n.x += normal.getX(j);
      n.y += normal.getY(j);
      n.z += normal.getZ(j);
    }
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let j = i; j < i + 3 && j < count; j++) {
      const u = ax > ay && ax > az ? position.getZ(j) : position.getX(j);
      const v = ay >= ax && ay > az ? position.getZ(j) : position.getY(j);
      uv.setXY(j, u * WEAR_REPEAT, v * WEAR_REPEAT);
    }
  }
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

let sharedWear = null;
/** Shared tiling military paint-wear, scratches and grime texture; null in headless Node tests. */
export function cockpitWearTexture() {
  if (sharedWear !== null) return sharedWear || null;
  const canvas = globalThis.document?.createElement?.('canvas');
  const g = canvas?.getContext?.('2d');
  if (!g || typeof g.createRadialGradient !== 'function' || typeof g.stroke !== 'function') {
    sharedWear = false;
    return null;
  }
  const size = 256;
  canvas.width = canvas.height = size;
  g.fillStyle = '#e5e6e3';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 4800; i++) {
    g.fillStyle = hash2(i, 3) < 0.5 ? 'rgba(255,255,255,0.2)' : 'rgba(34,32,26,0.12)';
    g.fillRect(hash2(i, 1) * size, hash2(i, 2) * size, 2, 2);
  }
  for (let i = 0; i < 24; i++) {
    const x = 18 + hash2(i, 5) * (size - 36);
    const y = 18 + hash2(i, 7) * (size - 36);
    const r = 7 + hash2(i, 9) * 14;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot?.addColorStop(0, i % 3 ? 'rgba(46,42,32,0.18)' : 'rgba(245,245,235,0.22)');
    blot?.addColorStop(1, 'rgba(46,42,32,0)');
    g.fillStyle = blot ?? 'rgba(0,0,0,0)';
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 56; i++) {
    const x = hash2(i, 11) * size;
    const y = hash2(i, 13) * size;
    const a = (hash2(i, 15) - 0.5) * 1.4;
    const l = 4 + hash2(i, 17) * 20;
    g.strokeStyle = i % 4 ? 'rgba(255,255,250,0.68)' : 'rgba(24,22,18,0.45)';
    g.lineWidth = i % 7 ? 0.8 : 1.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  sharedWear = new THREE.CanvasTexture(canvas);
  sharedWear.colorSpace = THREE.SRGBColorSpace;
  sharedWear.wrapS = sharedWear.wrapT = THREE.RepeatWrapping;
  sharedWear.anisotropy = 4;
  sharedWear.name = 'cockpit-paint-wear';
  return sharedWear;
}

/** Standard worn cockpit solid material (matches Jeep cockpit shader family). */
export function createCockpitSolidMaterial({ roughness = 0.72, metalness = 0.24, name = 'cockpit-frame' } = {}) {
  const wear = cockpitWearTexture();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: wear, roughness, metalness });
  mat.name = name;
  if (wear) mat.color.setScalar(1.26);
  return mat;
}

/** Translucent HUD combiner / canopy glass tint material (named with 'glass' for clearance raycast). */
export function createCockpitGlassMaterial({ color = 0x8dffbd, opacity = 0.14, name = 'cockpit-hud-glass' } = {}) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  mat.name = name;
  return mat;
}

/** Collects vertex-colored cockpit solids and merges them into one draw call per logical group. */
export function createPartBuilder(shadeAt = null) {
  const list = [];
  const push = (geometry, hex) => list.push(tintGeometry(geometry, hex, shadeAt));
  return {
    list,
    box(min, max, hex = COCKPIT_COLORS.panel) {
      const sx = Math.max(0.004, max[0] - min[0]);
      const sy = Math.max(0.004, max[1] - min[1]);
      const sz = Math.max(0.004, max[2] - min[2]);
      const g = new THREE.BoxGeometry(sx, sy, sz);
      g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      push(g, hex);
    },
    slab(at, size, hex = COCKPIT_COLORS.panel, tiltX = 0, yawY = 0, rollZ = 0) {
      const g = new THREE.BoxGeometry(Math.max(0.004, size[0]), Math.max(0.004, size[1]), Math.max(0.004, size[2]));
      if (tiltX) g.rotateX(-tiltX);
      if (yawY) g.rotateY(yawY);
      if (rollZ) g.rotateZ(rollZ);
      g.translate(at[0], at[1], at[2]);
      push(g, hex);
    },
    tube(a, b, radius, hex = COCKPIT_COLORS.gunmetal, sides = 10) {
      const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
      const along = to.clone().sub(from);
      const len = along.length();
      if (len < 1e-4) return;
      const g = new THREE.CylinderGeometry(radius, radius, len, sides);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      push(g, hex);
    },
    taperTube(a, b, rTop, rBottom, hex = COCKPIT_COLORS.gunmetal, sides = 10) {
      const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
      const along = to.clone().sub(from);
      const len = along.length();
      if (len < 1e-4) return;
      const g = new THREE.CylinderGeometry(rTop, rBottom, len, sides);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      push(g, hex);
    },
    pipe(points, radius, hex = COCKPIT_COLORS.darkSteel, { segments = 24, radial = 8 } = {}) {
      if (points.length < 2) return;
      const curve = new THREE.CatmullRomCurve3(points.map(pt => new THREE.Vector3(...pt)));
      push(new THREE.TubeGeometry(curve, segments, radius, radial, false), hex);
    },
    /** Seamless elliptic arch tube in the x-y plane at depth z (optional zBow forward offset at crown). */
    archTube(z, [cx, cy], [rx, ry], radius, hex = COCKPIT_COLORS.darkSteel, { from = 0, to = Math.PI, segments = 24, radial = 8, zBow = 0 } = {}) {
      const pts = [];
      for (let i = 0; i <= segments; i++) {
        const t = from + (to - from) * (i / segments);
        pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t), z + zBow * Math.sin(t)]);
      }
      this.pipe(pts, radius, hex, { segments, radial });
    },
    ball(at, radius, hex = COCKPIT_COLORS.steel) {
      const g = new THREE.SphereGeometry(radius, ...(radius < 0.016 ? [6, 4] : [10, 8]));
      g.translate(at[0], at[1], at[2]);
      push(g, hex);
    },
    ring(at, radius, thickness, hex = COCKPIT_COLORS.chrome, { normal = [0, 0, 1], arc = Math.PI * 2, start = 0, segments = 32 } = {}) {
      const g = new THREE.TorusGeometry(radius, thickness, 8, segments, arc);
      if (start) g.rotateZ(start);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(FORWARD, new THREE.Vector3(...normal).normalize()));
      g.translate(at[0], at[1], at[2]);
      push(g, hex);
    },
    /** Recessed MFD bezel with outer frame, corner bolts and tactile bezel keys along the bottom edge. */
    mfdFrame(at, [w, h], { depth = 0.022, border = 0.016, tiltX = 0, yawY = 0, hex = COCKPIT_COLORS.coaming, keyCount = 4 } = {}) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tiltX, yawY, 0, 'YXZ'));
      const origin = new THREE.Vector3(...at);
      const place = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(origin).toArray();
      const hw = w / 2, hh = h / 2;
      // Top, bottom, left, right frame bars.
      this.slab(place(0, hh + border / 2, depth / 2), [w + border * 2, border, depth], hex, tiltX, yawY);
      this.slab(place(0, -(hh + border / 2), depth / 2), [w + border * 2, border, depth], hex, tiltX, yawY);
      this.slab(place(-(hw + border / 2), 0, depth / 2), [border, h, depth], hex, tiltX, yawY);
      this.slab(place(hw + border / 2, 0, depth / 2), [border, h, depth], hex, tiltX, yawY);
      // Corner screws.
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        this.ball(place(sx * (hw + border * 0.5), sy * (hh + border * 0.5), depth + 0.002), 0.0045, COCKPIT_COLORS.steel);
      }
      // Tactile keys along bottom bezel.
      for (let i = 0; i < keyCount; i++) {
        const kx = -hw * 0.68 + (keyCount > 1 ? (i / (keyCount - 1)) * w * 0.68 : 0);
        this.slab(place(kx, -(hh + border * 0.5), depth + 0.003), [w / (keyCount * 2.2), border * 0.45, 0.006], COCKPIT_COLORS.gunmetal, tiltX, yawY);
      }
    },
    /** Military toggle switch row along local X in the tilted frame. */
    toggles(at, count, spacing, { tiltX = 0, yawY = 0, hex = COCKPIT_COLORS.chrome } = {}) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tiltX, yawY, 0, 'YXZ'));
      const origin = new THREE.Vector3(...at);
      const place = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(origin).toArray();
      for (let i = 0; i < count; i++) {
        const lx = (i - (count - 1) / 2) * spacing;
        const flip = i % 2 === 0 ? 1 : -0.6;
        this.tube(place(lx, 0, 0), place(lx, 0, 0.009), 0.007, COCKPIT_COLORS.steel, 6);
        this.tube(place(lx, 0, 0.008), place(lx, 0.011 * flip, 0.028), 0.0032, hex, 6);
      }
    },
    mesh(material, name) {
      if (!list.length) {
        const empty = new THREE.Mesh(new THREE.BufferGeometry(), material);
        empty.name = name;
        return empty;
      }
      const merged = mergeGeometries(list);
      for (const g of list) g.dispose();
      list.length = 0;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = name;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    },
  };
}

/**
 * Create a mapped screen plane sampling a normalized UV rectangle `[u0, v0, u1, v1]`
 * (canvas pixels converted automatically when `atlasSize` is supplied).
 */
export function makeScreenMesh([x, y, z], [w, h], material, rect, atlasSize, { tiltX = 0, yawY = 0, name = 'cockpit-screen' } = {}) {
  const g = new THREE.PlaneGeometry(w, h);
  const [rx, ry, rw, rh] = rect;
  const [aw, ah] = atlasSize;
  const u0 = rx / aw, u1 = (rx + rw) / aw;
  const v0 = 1 - (ry + rh) / ah, v1 = 1 - ry / ah;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  if (tiltX || yawY) mesh.rotation.set(-tiltX, yawY, 0, 'YXZ');
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Live per-cockpit canvas texture that redraws at `hz` (default 12 Hz) when
 * running in a browser, and returns a clean no-op handle in headless Node.
 */
export function createLiveCanvas(width, height, draw, { hz = 12, name = 'cockpit-mfd' } = {}) {
  const canvas = globalThis.document?.createElement?.('canvas');
  const g = canvas?.getContext?.('2d');
  if (!g || typeof g.arc !== 'function' || typeof g.fillRect !== 'function' || typeof g.fillText !== 'function') {
    return { texture: null, update() {}, dispose() {} };
  }
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.name = name;
  const interval = 1 / Math.max(1, hz);
  let lastDraw = -Infinity;
  let hasDrawn = false;
  return {
    texture,
    update(state, clock = 0, force = false) {
      const now = Number.isFinite(clock) ? clock : 0;
      if (!force && hasDrawn && Math.abs(now - lastDraw) < interval) return;
      lastDraw = now;
      hasDrawn = true;
      g.save();
      draw(g, state, now);
      g.restore();
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}

// ------------------------------------------------------------------ Live MFD Painters

const MFD_FONT = '700 14px "Rajdhani", "Barlow Condensed", system-ui, sans-serif';

export function mfdPanelBg(g, x, y, w, h, { bg = '#04110a', border = '#164528', scanAlpha = 0.14 } = {}) {
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  if (scanAlpha > 0) {
    g.fillStyle = `rgba(0,0,0,${scanAlpha})`;
    for (let sy = 2; sy < h; sy += 4) g.fillRect(0, sy, w, 1);
  }
  g.strokeStyle = border;
  g.lineWidth = 4;
  g.strokeRect(2, 2, w - 4, h - 4);
  return () => g.restore();
}

export function drawRadarMfd(g, x, y, w, h, { headingRad = 0, sweepRad = 0, title = 'RDR', rangeLabel = '400M', accent = '#5ef295', blips = [] } = {}) {
  const end = mfdPanelBg(g, x, y, w, h, { bg: '#031109', border: '#134227' });
  const cx = w / 2, cy = h / 2 + 6, r = Math.min(w, h) * 0.38;
  g.strokeStyle = '#1b5c34';
  g.lineWidth = 1.5;
  for (const frac of [0.35, 0.7, 1]) {
    g.beginPath();
    g.arc(cx, cy, r * frac, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(cx - r, cy); g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r); g.lineTo(cx, cy + r);
  g.stroke();
  // Compass ticks rotating with hull heading.
  g.strokeStyle = accent;
  g.fillStyle = accent;
  g.font = '700 13px "Rajdhani", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + i * (Math.PI / 6) + headingRad;
    const len = i % 3 === 0 ? 8 : 4;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.lineTo(cx + Math.cos(a) * (r - len), cy + Math.sin(a) * (r - len));
    g.stroke();
  }
  ['N', 'E', 'S', 'W'].forEach((dir, i) => {
    const a = -Math.PI / 2 + i * (Math.PI / 2) + headingRad;
    g.fillText(dir, cx + Math.cos(a) * (r - 16), cy + Math.sin(a) * (r - 16));
  });
  // Sweeping phosphor wedge.
  for (let i = 0; i < 6; i++) {
    const a0 = sweepRad - (i + 1) * 0.09, a1 = sweepRad - i * 0.09;
    g.fillStyle = `rgba(94, 242, 149, ${(0.22 * (1 - i / 6)).toFixed(3)})`;
    g.beginPath();
    g.moveTo(cx, cy);
    g.arc(cx, cy, r, a0 - Math.PI / 2, a1 - Math.PI / 2);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = '#b4ffd0';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.sin(sweepRad) * r, cy - Math.cos(sweepRad) * r);
  g.stroke();
  // Blips.
  for (const [bx, by, color = '#ff9842'] of blips) {
    g.fillStyle = color;
    g.fillRect(cx + bx * r - 3, cy + by * r - 3, 6, 6);
  }
  // Ownship chevron.
  g.fillStyle = '#e8fff0';
  g.beginPath();
  g.moveTo(cx, cy - 8); g.lineTo(cx + 6, cy + 6); g.lineTo(cx, cy + 2); g.lineTo(cx - 6, cy + 6);
  g.closePath();
  g.fill();
  // Header strip.
  const hdg = Math.round((((-headingRad * 180) / Math.PI) % 360 + 360) % 360) % 360;
  g.font = MFD_FONT;
  g.fillStyle = accent;
  g.textAlign = 'left'; g.fillText(title, 10, 16);
  g.textAlign = 'center'; g.fillText(`${String(hdg).padStart(3, '0')}°`, cx, 16);
  g.textAlign = 'right'; g.fillText(rangeLabel, w - 10, 16);
  end();
}

export function drawAttitudeMfd(g, x, y, w, h, { pitch = 0, roll = 0, speedKmh = 0, altM = 0, climbMs = 0, title = 'ADI', accent = '#5ef295' } = {}) {
  const end = mfdPanelBg(g, x, y, w, h, { bg: '#051018', border: '#184458' });
  const cx = w / 2, cy = h / 2 + 4;
  g.save();
  g.beginPath();
  g.rect(12, 24, w - 24, h - 46);
  g.clip();
  g.translate(cx, cy);
  g.rotate(-roll);
  const py = THREE.MathUtils.clamp(pitch * 130, -85, 85);
  g.fillStyle = '#114a74';
  g.fillRect(-w, -h + py, w * 2, h);
  g.fillStyle = '#5a3b1b';
  g.fillRect(-w, py, w * 2, h);
  g.strokeStyle = '#e8f4ff';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(-w, py); g.lineTo(w, py);
  g.stroke();
  g.lineWidth = 1.5;
  for (const deg of [-20, -10, 10, 20]) {
    const dy = py - (deg * Math.PI / 180) * 130;
    const span = Math.abs(deg) === 10 ? 22 : 34;
    g.beginPath();
    g.moveTo(-span, dy); g.lineTo(span, dy);
    g.stroke();
  }
  g.restore();
  // Fixed aircraft bore symbol.
  g.strokeStyle = '#ffd34d';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(cx - 34, cy); g.lineTo(cx - 10, cy); g.lineTo(cx, cy + 8); g.lineTo(cx + 10, cy); g.lineTo(cx + 34, cy);
  g.stroke();
  g.fillStyle = '#ffd34d';
  g.fillRect(cx - 2, cy - 2, 4, 4);
  // Top and bottom telemetry strip.
  g.font = MFD_FONT;
  g.textBaseline = 'middle';
  g.fillStyle = accent;
  g.textAlign = 'left'; g.fillText(title, 12, 14);
  g.textAlign = 'right'; g.fillText(`${Math.round(speedKmh)} KPH`, w - 12, 14);
  g.textAlign = 'left'; g.fillText(`ALT ${Math.round(altM)}M`, 12, h - 12);
  const vsi = Math.abs(climbMs) < 0.4 ? 'LVL' : `${climbMs > 0 ? '+' : ''}${climbMs.toFixed(1)}`;
  g.textAlign = 'right'; g.fillText(`VSI ${vsi}`, w - 12, h - 12);
  end();
}

export function drawCautionMfd(g, x, y, w, h, cells = [], { cols = 3, title = 'SYS' } = {}) {
  const end = mfdPanelBg(g, x, y, w, h, { bg: '#070b0d', border: '#1c2a30' });
  g.font = '700 12px "Rajdhani", system-ui, sans-serif';
  g.fillStyle = '#8aa89c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(title, w / 2, 13);
  const rows = Math.max(1, Math.ceil(cells.length / cols));
  const pad = 8, top = 24;
  const cw = (w - pad * (cols + 1)) / cols;
  const ch = (h - top - pad * (rows + 1)) / rows;
  cells.forEach(([label, color, active = true], i) => {
    const cx = pad + (i % cols) * (cw + pad);
    const cy = top + Math.floor(i / cols) * (ch + pad);
    g.fillStyle = active ? color : '#182024';
    g.fillRect(cx, cy, cw, ch);
    g.strokeStyle = active ? '#ffffff44' : '#28343a';
    g.lineWidth = 1.5;
    g.strokeRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1);
    g.fillStyle = active ? '#040a07' : '#4a5a60';
    g.font = `800 ${Math.min(15, Math.floor(ch * 0.46))}px "Rajdhani", system-ui, sans-serif`;
    g.fillText(label, cx + cw / 2, cy + ch / 2 + 1);
  });
  end();
}

export function drawWeaponMfd(g, x, y, w, h, { title = 'WPN', mode = 'READY', lines = [], barFrac = 1, barColor = '#5ef295', accent = '#5ef295' } = {}) {
  const end = mfdPanelBg(g, x, y, w, h, { bg: '#041009', border: '#164528' });
  g.textBaseline = 'middle';
  g.font = '800 14px "Rajdhani", system-ui, sans-serif';
  g.fillStyle = accent;
  g.textAlign = 'left'; g.fillText(title, 12, 18);
  g.textAlign = 'right'; g.fillText(mode, w - 12, 18);
  g.strokeStyle = '#194f2d';
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(10, 30); g.lineTo(w - 10, 30); g.stroke();
  let ly = 48;
  for (const [k, v, color = '#d9ffe6'] of lines) {
    g.font = '700 13px "Rajdhani", system-ui, sans-serif';
    g.fillStyle = '#7db892';
    g.textAlign = 'left'; g.fillText(k, 12, ly);
    g.fillStyle = color;
    g.textAlign = 'right'; g.fillText(v, w - 12, ly);
    ly += 22;
  }
  // Segmented bar near bottom.
  const bx = 12, by = h - 26, bw = w - 24, bh = 12, segs = 12, gap = 3;
  const sw = (bw - gap * (segs - 1)) / segs;
  const lit = Math.max(0, Math.min(1, barFrac)) * segs;
  for (let i = 0; i < segs; i++) {
    g.fillStyle = i + 0.25 < lit ? barColor : '#12291c';
    g.fillRect(bx + i * (sw + gap), by, sw, bh);
  }
  end();
}

export function drawAnalogDial(g, cx, cy, r, { label = '', unit = '', start = Math.PI * 1.25, sweep = Math.PI * 1.5, marks = 12, labels = [], redFrac = 0, redStart = 0, bg = '#101413', tickColor = '#dce2d4', accent = '#d95432' } = {}) {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = bg;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2d3330';
  g.lineWidth = Math.max(2, r * 0.04);
  g.beginPath(); g.arc(0, 0, r * 0.96, 0, Math.PI * 2); g.stroke();
  if (redFrac > 0) {
    g.strokeStyle = accent;
    g.lineWidth = Math.max(4, r * 0.11);
    const a0 = -start + sweep * redStart;
    const a1 = a0 + sweep * redFrac;
    g.beginPath(); g.arc(0, 0, r * 0.84, a0, a1); g.stroke();
  }
  g.strokeStyle = tickColor;
  for (let i = 0; i <= marks; i++) {
    const a = start - (sweep * i) / marks;
    const major = i % 2 === 0;
    g.lineWidth = major ? Math.max(2.5, r * 0.045) : Math.max(1.2, r * 0.022);
    const inner = r * (major ? 0.72 : 0.81), outer = r * 0.91;
    g.beginPath();
    g.moveTo(Math.cos(a) * inner, -Math.sin(a) * inner);
    g.lineTo(Math.cos(a) * outer, -Math.sin(a) * outer);
    g.stroke();
  }
  g.fillStyle = '#edf0e4';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(r * 0.19)}px "Rajdhani", sans-serif`;
  if (labels.length > 1) {
    labels.forEach((text, i) => {
      const a = start - (sweep * i) / (labels.length - 1);
      g.fillText(text, Math.cos(a) * r * 0.56, -Math.sin(a) * r * 0.56);
    });
  }
  if (label) {
    g.font = `800 ${Math.round(r * 0.17)}px "Rajdhani", sans-serif`;
    g.fillText(label, 0, r * 0.36);
  }
  if (unit) {
    g.font = `600 ${Math.round(r * 0.14)}px "Rajdhani", sans-serif`;
    g.fillStyle = '#9aa69a';
    g.fillText(unit, 0, r * 0.56);
  }
  g.restore();
}

/** Shared spoked steering / marine helm wheel geometry centered at origin in local XY plane. */
export function addSpokedWheel(p, { radius = 0.19, rimRadius = 0.017, spokes = 3, spokeAngles = null, grip = Math.PI / 12, leatherWraps = true, rimColor = COCKPIT_COLORS.rubber, spokeColor = COCKPIT_COLORS.gunmetal, hubColor = COCKPIT_COLORS.gunmetal } = {}) {
  p.ring([0, 0, 0], radius, rimRadius, rimColor, { segments: 44 });
  if (leatherWraps) {
    for (const start of [grip - 0.28, Math.PI - grip - 0.28]) {
      p.ring([0, 0, 0], radius, rimRadius * 1.2, COCKPIT_COLORS.leather, { arc: 0.56, start, segments: 10 });
    }
  }
  const angles = spokeAngles ?? Array.from({ length: spokes }, (_, i) => (i / spokes) * Math.PI * 2 + Math.PI / 2);
  for (const a of angles) {
    p.tube([Math.cos(a) * 0.032, Math.sin(a) * 0.032, -0.012], [Math.cos(a) * radius, Math.sin(a) * radius, 0], 0.011, spokeColor, 6);
  }
  p.tube([0, 0, -0.03], [0, 0, 0.014], 0.044, hubColor, 18);
  p.tube([0, 0, 0.014], [0, 0, 0.022], 0.022, COCKPIT_COLORS.black, 18);
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    p.ball([Math.cos(a) * 0.032, Math.sin(a) * 0.032, 0.014], 0.0045, COCKPIT_COLORS.steel);
  }
}

/**
 * Shared 1P .50 M2 HMG + armored gun shield + brass ammo belt + illuminated
 * reflex/ring sight (in the mount pitch node's frame, muzzle toward -Z).
 */
export function addFirstPersonHmg(p, scheme, { shieldWidth = [-0.32, 0.48], shieldHeight = [-0.28, 0.46], wing = true, barrelLength = 1.0, reflexSight = true } = {}) {
  const C = COCKPIT_COLORS;
  const paint = fadedInterior(scheme.body[0][0]);
  const worn = shadeHex(paint, 1.3);
  const dark = shadeHex(paint, 0.55);
  const drab = fadedInterior(scheme.drab);
  const [sx0, sx1] = shieldWidth, [sy0, sy1] = shieldHeight;
  // Armored shield with barrel port & vision slot.
  const plate = (x0, y0, x1, y1) => p.box([x0, y0, -0.53], [x1, y1, -0.5], paint);
  plate(sx0, sy0, sx1, -0.07);
  plate(sx0, -0.07, -0.07, 0.07);
  plate(0.07, -0.07, sx1, 0.07);
  plate(sx0, 0.07, 0.12, 0.28);
  plate(0.28, 0.07, sx1, 0.28);
  plate(0.12, 0.07, 0.28, 0.12);
  plate(0.12, 0.24, 0.28, 0.28);
  plate(sx0, 0.28, sx1, sy1);
  if (wing) p.box([sx1 - 0.03, sy0, -0.5], [sx1, sy1, -0.24], paint);
  p.tube([sx0, sy1, -0.515], [sx1, sy1, -0.515], 0.018, worn);
  p.tube([sx0, sy0, -0.515], [sx0, sy1, -0.515], 0.015, worn);
  for (const x of [sx0 + 0.06, -0.04, 0.2, sx1 - 0.06]) {
    for (const y of [sy0 + 0.06, sy1 - 0.06]) {
      p.tube([x, y, -0.5], [x, y, -0.491], 0.01, C.steel, 6);
    }
  }
  p.tube([-0.06, -0.09, -0.2], [-0.22, -0.2, -0.5], 0.013, dark);
  p.tube([0.06, -0.09, -0.2], [0.28, -0.2, -0.5], 0.013, dark);
  // Receiver, top feed cover, charging handle.
  p.box([-0.065, -0.085, -0.34], [0.065, 0.05, 0.2], C.gunmetal);
  p.box([-0.052, 0.05, -0.3], [0.052, 0.086, 0.06], C.black);
  p.box([-0.07, -0.1, -0.3], [0.07, -0.085, 0.16], C.black);
  for (const z of [-0.26, -0.08, 0.1]) for (const x of [-0.068, 0.068]) p.ball([x, -0.02, z], 0.0085, C.steel);
  p.tube([0.065, -0.02, 0.02], [0.118, -0.02, 0.02], 0.011, C.steel);
  // Perforated barrel jacket, heavy barrel, flash suppressor.
  p.tube([0, 0, -barrelLength], [0, 0, -0.34], 0.024, C.black, 12);
  p.tube([0, 0, -0.68], [0, 0, -0.34], 0.042, C.gunmetal, 14);
  for (let i = 0; i < 5; i++) p.ring([0, 0, -0.64 + i * 0.06], 0.043, 0.005, C.black, { segments: 18 });
  p.tube([0, 0, -barrelLength], [0, 0, -barrelLength + 0.08], 0.034, C.gunmetal, 12);
  // Front post + rear reflex/anti-air ring sight.
  p.box([-0.008, 0.02, -barrelLength + 0.08], [0.008, 0.09, -barrelLength + 0.1], C.black);
  if (reflexSight) {
    p.box([-0.028, 0.086, -0.04], [0.028, 0.104, 0.05], C.gunmetal);
    p.ring([0, 0.155, 0.005], 0.048, 0.0055, C.black, { segments: 24 });
    p.tube([-0.046, 0.155, 0.005], [-0.018, 0.155, 0.005], 0.0025, C.steel, 6);
    p.tube([0.018, 0.155, 0.005], [0.046, 0.155, 0.005], 0.0025, C.steel, 6);
    p.tube([0, 0.108, 0.005], [0, 0.132, 0.005], 0.0025, C.steel, 6);
  }
  // Spade grips + butterfly trigger.
  for (const x of [-0.14, 0.14]) {
    p.tube([x * 0.35, -0.03, 0.2], [x, -0.03, 0.27], 0.014, C.gunmetal);
    p.tube([x, -0.11, 0.28], [x, 0.04, 0.28], 0.022, C.black, 10);
    for (const y of [-0.11, 0.04]) p.ball([x, y, 0.28], 0.024, C.gunmetal);
  }
  p.tube([-0.14, 0.04, 0.28], [0.14, 0.04, 0.28], 0.01, C.gunmetal);
  p.box([-0.045, -0.035, 0.21], [0.045, -0.005, 0.235], C.steel);
  // Ammo box + linked brass belt.
  p.box([-0.33, -0.3, -0.2], [-0.12, -0.06, 0.16], drab);
  p.box([-0.335, -0.07, -0.205], [-0.115, -0.055, 0.165], shadeHex(drab, 0.7));
  p.box([-0.3, -0.2, 0.16], [-0.15, -0.14, 0.166], 0xd8d2b0);
  p.box([-0.34, -0.32, -0.22], [-0.07, -0.3, 0.18], C.gunmetal);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, x = -0.2 + t * 0.14, y = -0.055 + Math.sin(t * Math.PI * 0.72) * 0.085;
    p.tube([x, y, -0.13], [x, y, -0.02], 0.012, C.brass, 8);
    p.tube([x, y, -0.16], [x, y, -0.13], 0.007, C.steel, 6);
  }
}

/** Dispose every geometry, material and texture owned by a cockpit rig. */
export function disposeCockpit(group, materials, extras = []) {
  group?.removeFromParent?.();
  group?.traverse?.(object => {
    if (object.isMesh) object.geometry?.dispose?.();
  });
  for (const mat of Object.values(materials || {})) mat?.dispose?.();
  for (const item of extras) item?.dispose?.();
}
