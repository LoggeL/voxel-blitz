// Choir cores: the glowing drops of heavy, siege and boss units. A core arcs out of the wreck, hovers
// over its landing spot in a brass cage, blinks during its last seconds and flies to the soldier who
// takes it. Rules and the inv_fx kinds (core, core_take, core_gone, cores) live in
// server/modes/conquest/invasion/pickups.js; this module only draws them. Two dozen may lie about, so
// bodies, cages and glows are one instanced draw each.
import { uploadInstances, uploadRange } from '../../weapons/instancing.js';

/** Index = tier. size: radius of the glowing body in metres. */
const LOOKS = [null,
  { name: 'CHOIR CORE', size: 0.24, arc: 1.6 },
  { name: 'GREAT CORE', size: 0.36, arc: 2.3 },
  { name: 'HEART CORE', size: 0.62, arc: 3.4 },
];
const DROP_S = 0.8, SETTLE_S = 0.45, TAKE_S = 0.32, GONE_S = 0.5;
const BLINK_S = 6;
/** A core whose removal never arrived fades this long after its clock ran out. */
const ORPHAN_S = 3;
const EMBER_EVERY_S = 0.4, EMBER_RANGE = 45;

export function coreLabel(tier, mags, grenades, rockets, supply) {
  const parts = [(LOOKS[tier] ?? LOOKS[1]).name];
  if (mags > 0) parts.push(`+${mags} MAG`);
  if (grenades > 0) parts.push(`+${grenades} GRENADE${grenades > 1 ? 'S' : ''}`);
  if (rockets > 0) parts.push(`+${rockets} ROCKET${rockets > 1 ? 'S' : ''}`);
  if (supply > 0) parts.push(`+${supply} SUPPLY`);
  return parts.join(' · ');
}

/** 1 = lit, 0 = dark at `phase` of the blink cycle. */
export const blinkLit = phase => (phase - Math.floor(phase) < 0.6 ? 1 : 0);

function glowTexture(THREE, n = 64) {
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.min(1, Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1));
      data.set([255, 255, 255, Math.round((1 - d) ** 2.2 * 255)], (y * n + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Three crossed brass rings in one geometry, around a unit sphere. */
function cageGeometry(THREE) {
  const position = [], normal = [];
  for (const [rx, ry] of [[0, 0], [Math.PI / 2, 0], [0, Math.PI / 2]]) {
    const ring = new THREE.TorusGeometry(1.42, 0.085, 6, 30);
    ring.rotateX(rx);
    ring.rotateY(ry);
    const flat = ring.toNonIndexed();
    for (const v of flat.attributes.position.array) position.push(v);
    for (const v of flat.attributes.normal.array) normal.push(v);
    flat.dispose();
    ring.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return geometry;
}

/** More than the server leaves lying (24), plus those on their way out. */
const CAPACITY = 40;
/** [dark, lit]: colour of the body; colour and opacity of the glow round it and of the light on the ground. */
const BODY = [[0x7a2c06, 1], [0xff7a1e, 2.3]], GLOW = [[0xff7a1e, 0.16], [0xff8a2a, 0.85]], DISC = [[0xff7a1e, 0.12], [0xff7a1e, 0.6]];

function createAssets(THREE, group) {
  const texture = glowTexture(THREE);
  const geometry = { body: new THREE.IcosahedronGeometry(1, 2), cage: cageGeometry(THREE), glow: new THREE.PlaneGeometry(1, 1) };
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 1);
  alpha.setUsage(THREE.DynamicDrawUsage);
  geometry.glow.setAttribute('iAlpha', alpha);
  const glowMaterial = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  glowMaterial.onBeforeCompile = shader => {
    shader.vertexShader = `attribute float iAlpha;\nvarying float vAlpha;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAlpha = iAlpha;')}`;
    shader.fragmentShader = `varying float vAlpha;\n${shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.a *= vAlpha;')}`;
  };
  glowMaterial.customProgramCacheKey = () => 'invasion-pickup-glow-v1';
  const batch = (shape, material, capacity, colored) => {
    const mesh = new THREE.InstancedMesh(shape, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colored) { mesh.setColorAt(0, new THREE.Color()); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
    mesh.count = 0;
    mesh.visible = mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    group.add(mesh);
    return mesh;
  };
  const tone = ([color, k]) => new THREE.Color(color).multiplyScalar(k), plain = ([color, k]) => ({ color: new THREE.Color(color), k });
  return {
    texture, geometry, alpha,
    body: batch(geometry.body, new THREE.MeshBasicMaterial(), CAPACITY, true),
    cage: batch(geometry.cage, new THREE.MeshLambertMaterial({ color: 0xb58a45, emissive: 0x4a2a06 }), CAPACITY, false),
    glow: batch(geometry.glow, glowMaterial, CAPACITY * 2, true),
    tones: { body: BODY.map(tone), glow: GLOW.map(plain), disc: DISC.map(plain) },
  };
}

export function create(ctx) {
  const THREE = ctx.THREE;
  const group = new THREE.Group();
  group.name = 'invasion-pickups';
  ctx.root.add(group);
  /** id -> core */
  const cores = new Map();
  let assets = null, clock = 0;

  const hoverOf = look => look.size * 1.5 + 0.35;

  function build(id, tier, x, y, z, msLeft) {
    assets ??= createAssets(THREE, group);
    const look = LOOKS[tier] ?? LOOKS[1];
    // `holder.position` its spot on the ground, `lift` the hover above it, `disc` the light on the ground, `swell` the glow's breath.
    const core = { id, tier, look, holder: { position: new THREE.Vector3(x, y, z) }, lift: hoverOf(look), size: 1, disc: true, swell: 1,
      turn: 0, cageX: 0, cageY: 0,
      mode: 'rest', t: 0, duration: 0, arc: 0, from: [x, y, z], to: [x, y, z], start: [0, 0, 0],
      left: Math.max(0, (Number(msLeft) || 0) / 1000), phase: 0, lit: 1, ember: 0, seed: (id * 2.399) % (Math.PI * 2), taker: null };
    cores.set(id, core);
    return core;
  }

  function remove(core) {
    cores.delete(core.id);
  }

  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3(), turn = new THREE.Quaternion(), euler = new THREE.Euler();
  const flat = new THREE.Quaternion().setFromEuler(euler.set(-Math.PI / 2, 0, 0)), facing = new THREE.Quaternion();

  function draw() {
    const { body, cage, glow, alpha, tones } = assets, eye = ctx.camera;
    let n = 0, g = 0;
    if (eye) facing.copy(eye.quaternion);
    for (const core of cores.values()) {
      if (n >= CAPACITY) break;
      const p = core.holder.position, size = core.look.size, solid = size * core.size;
      position.set(p.x, p.y + core.lift, p.z);
      body.setMatrixAt(n, matrix.compose(position, turn.setFromEuler(euler.set(0, core.turn, 0)), scale.setScalar(solid)));
      body.setColorAt(n, tones.body[core.lit]);
      cage.setMatrixAt(n++, matrix.compose(position, turn.setFromEuler(euler.set(core.cageX, core.cageY, 0)), scale));
      const shine = tones.glow[core.lit];
      glow.setMatrixAt(g, matrix.compose(position, facing, scale.setScalar(solid * 7 * core.swell)));
      glow.setColorAt(g, shine.color);
      alpha.array[g++] = shine.k;
      if (!core.disc) continue;
      const light = tones.disc[core.lit];
      glow.setMatrixAt(g, matrix.compose(position.set(p.x, p.y + 0.04, p.z), flat, scale.setScalar(size * 11)));
      glow.setColorAt(g, light.color);
      alpha.array[g++] = light.k;
    }
    body.count = cage.count = n;
    glow.count = g;
    for (const mesh of [body, cage, glow]) { mesh.visible = mesh.count > 0; uploadInstances(mesh); }
    uploadRange(alpha, g);
  }

  function launch(core, from, to, duration, arc) {
    core.mode = 'drop';
    core.t = 0;
    core.duration = duration;
    core.arc = arc;
    core.from = from;
    core.to = to;
    core.holder.position.set(from[0], from[1], from[2]);
    core.disc = false;
  }

  function fadeOut(core) {
    if (core.mode === 'take' || core.mode === 'gone') return;
    core.mode = 'gone';
    core.t = 0;
    core.disc = false;
    const p = core.holder.position, y = p.y + core.lift;
    ctx.fx?.emit?.('smoke', [p.x, y, p.z], { count: 3, scale: 0.35 * core.tier });
    ctx.fx?.sparks?.(p.x, y, p.z, 5, { color: 0xff8a2a, speed: 2.5, size: 0.6, life: 0.3 });
  }

  /** Where a taken core flies to: the collector's chest. */
  function takerPoint(id, out) {
    if (id === String(ctx.selfId)) {
      const eye = ctx.camera?.position;
      if (eye) { out[0] = eye.x; out[1] = eye.y - 0.45; out[2] = eye.z; return true; }
    }
    for (const row of ctx.players ?? []) {
      if (String(row?.id) !== id || !Number.isFinite(row.x)) continue;
      out[0] = row.x; out[1] = row.y + 1.1; out[2] = row.z;
      return true;
    }
    return false;
  }

  const handlers = {
    core([, id, tier, fx, fy, fz, x, y, z, msLeft]) {
      if (![fx, fy, fz, x, y, z].every(Number.isFinite)) return;
      let core = cores.get(id);
      if (core) {
        if (core.mode === 'take' || core.mode === 'gone') return;
        core.left = msLeft / 1000;
        launch(core, [core.holder.position.x, core.holder.position.y, core.holder.position.z], [x, y, z], SETTLE_S, 0.25);
        return;
      }
      core = build(id, tier, x, y, z, msLeft);
      // The wreck point is the centre of the unit: the body starts there, the hover comes on top.
      launch(core, [fx, fy - hoverOf(core.look), fz], [x, y, z], DROP_S, core.look.arc);
    },
    core_take([, id, playerId, tier, mags, grenades, rockets, supply]) {
      if (String(playerId) === String(ctx.selfId)) ctx.hud?.powerup?.({ type: 'ammo', label: coreLabel(tier, mags, grenades, rockets, supply) });
      const core = cores.get(id);
      if (!core || core.mode === 'take') return;
      core.mode = 'take';
      core.t = 0;
      core.taker = String(playerId);
      core.disc = false;
      core.lit = 1;
      const p = core.holder.position;
      core.start = [p.x, p.y + core.lift, p.z];
      core.lift = 0;
      p.set(core.start[0], core.start[1], core.start[2]);
      ctx.fx?.sparks?.(p.x, p.y, p.z, 10 + core.tier * 6, { color: 0xffb04a, speed: 4, size: 0.8, life: 0.35 });
    },
    core_gone([, id]) {
      const core = cores.get(id);
      if (core) fadeOut(core);
    },
    cores([, rows]) {
      if (!Array.isArray(rows)) return;
      const lying = new Set();
      for (const [id, tier, x, y, z, msLeft] of rows) {
        if (![x, y, z].every(Number.isFinite)) continue;
        lying.add(id);
        const core = cores.get(id);
        if (!core) { build(id, tier, x, y, z, msLeft); continue; }
        if (core.mode === 'take' || core.mode === 'gone') continue;
        core.left = msLeft / 1000;
        if (core.mode === 'rest') { core.to = [x, y, z]; core.holder.position.set(x, y, z); }
      }
      for (const core of [...cores.values()]) if (!lying.has(core.id)) fadeOut(core);
    },
  };

  const point = [0, 0, 0];

  function step(core, dt) {
    const { look } = core, p = core.holder.position;
    core.t += dt;
    core.left -= dt;
    core.turn += dt * 0.9;
    core.cageX += dt * 0.6;
    core.cageY -= dt * 1.3;
    if (core.mode === 'take') {
      const k = Math.min(1, core.t / TAKE_S), e = k * k;
      if (!takerPoint(core.taker, point)) { point[0] = core.start[0]; point[1] = core.start[1] + 1.2; point[2] = core.start[2]; }
      p.set(core.start[0] + (point[0] - core.start[0]) * e, core.start[1] + (point[1] - core.start[1]) * e, core.start[2] + (point[2] - core.start[2]) * e);
      core.size = 1 - 0.85 * e;
      if (k >= 1) remove(core);
      return;
    }
    if (core.mode === 'gone') {
      const k = Math.min(1, core.t / GONE_S);
      core.size = Math.max(0.01, 1 - k);
      if (k >= 1) remove(core);
      return;
    }
    if (core.left < -ORPHAN_S) { fadeOut(core); return; }
    if (core.mode === 'drop') {
      const k = Math.min(1, core.t / core.duration), a = core.from, b = core.to;
      p.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k * k + Math.sin(Math.PI * k) * core.arc, a[2] + (b[2] - a[2]) * k);
      if (k >= 1) {
        core.mode = 'rest';
        p.set(b[0], b[1], b[2]);
        core.disc = true;
        ctx.fx?.sparks?.(b[0], b[1] + 0.2, b[2], 6 + core.tier * 4, { color: 0xff8a2a, speed: 3, size: 0.7, life: 0.3 });
        if (core.tier >= 2) ctx.fx?.emit?.('dust', [b[0], b[1] + 0.2, b[2]], { count: 2 * core.tier, scale: 0.5 * core.tier });
      }
    }
    core.lift = hoverOf(look) + Math.sin(clock * 2.2 + core.seed) * 0.07;
    if (core.left < BLINK_S) {
      core.phase += dt * (2 + (1 - Math.max(0, core.left) / BLINK_S) * 7);
      core.lit = blinkLit(core.phase);
    } else {
      core.phase = 0;
      core.lit = 1;
    }
    core.swell = 1 + 0.1 * Math.sin(clock * 3.1 + core.seed);
    core.ember -= dt;
    if (core.ember <= 0 && core.mode === 'rest') {
      core.ember = EMBER_EVERY_S;
      const eye = ctx.camera?.position;
      if (!eye || (eye.x - p.x) ** 2 + (eye.z - p.z) ** 2 < EMBER_RANGE ** 2) {
        ctx.fx?.emit?.('ember', [p.x, p.y + core.lift, p.z], { count: core.tier, scale: 0.25 * core.tier });
      }
    }
  }

  return {
    /** Diagnostics and tests. */
    cores,
    warm() { assets ??= createAssets(THREE, group); },
    update(dt) {
      clock += dt;
      if (!assets || (!cores.size && !assets.body.count)) return;
      for (const core of cores.values()) step(core, dt);
      draw();
    },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    dispose() {
      for (const core of [...cores.values()]) remove(core);
      group.parent?.remove(group);
      if (!assets) return;
      assets.texture.dispose();
      for (const geometry of Object.values(assets.geometry)) geometry.dispose();
      for (const mesh of [assets.body, assets.cage, assets.glow]) { mesh.material.dispose(); mesh.dispose(); }
      assets = null;
    },
  };
}
