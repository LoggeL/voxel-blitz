// Choir cores: the glowing drops of heavy, siege and boss units. A core arcs out of the wreck, hovers
// over its landing spot in a brass cage, blinks during its last seconds and flies to the soldier who
// takes it. Rules and the inv_fx kinds (core, core_take, core_gone, cores) live in
// server/modes/conquest/invasion/pickups.js; this module only draws them.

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

function createAssets(THREE) {
  const texture = glowTexture(THREE);
  const additive = { map: texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const disc = new THREE.PlaneGeometry(2, 2);
  disc.rotateX(-Math.PI / 2);
  // [dark, lit]
  return {
    texture,
    geometry: { body: new THREE.IcosahedronGeometry(1, 2), cage: cageGeometry(THREE), disc },
    body: [
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7a2c06) }),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a1e).multiplyScalar(2.3) }),
    ],
    glow: [
      new THREE.SpriteMaterial({ ...additive, color: 0xff7a1e, opacity: 0.16 }),
      new THREE.SpriteMaterial({ ...additive, color: 0xff8a2a, opacity: 0.85 }),
    ],
    disc: [
      new THREE.MeshBasicMaterial({ ...additive, color: 0xff7a1e, opacity: 0.12 }),
      new THREE.MeshBasicMaterial({ ...additive, color: 0xff7a1e, opacity: 0.6 }),
    ],
    cage: new THREE.MeshLambertMaterial({ color: 0xb58a45, emissive: 0x4a2a06 }),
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
    assets ??= createAssets(THREE);
    const look = LOOKS[tier] ?? LOOKS[1];
    const holder = new THREE.Group();
    const float = new THREE.Group();
    const body = new THREE.Mesh(assets.geometry.body, assets.body[1]);
    body.scale.setScalar(look.size);
    const cage = new THREE.Mesh(assets.geometry.cage, assets.cage);
    cage.scale.setScalar(look.size);
    const glow = new THREE.Sprite(assets.glow[1]);
    glow.scale.setScalar(look.size * 7);
    const disc = new THREE.Mesh(assets.geometry.disc, assets.disc[1]);
    disc.scale.setScalar(look.size * 5.5);
    disc.position.y = 0.04;
    disc.renderOrder = 2;
    for (const mesh of [body, cage, glow, disc]) mesh.userData.noShadow = true;
    float.add(body, cage, glow);
    float.position.y = hoverOf(look);
    holder.add(float, disc);
    holder.position.set(x, y, z);
    group.add(holder);
    const core = { id, tier, look, holder, float, body, cage, glow, disc,
      mode: 'rest', t: 0, duration: 0, arc: 0, from: [x, y, z], to: [x, y, z], start: [0, 0, 0],
      left: Math.max(0, (Number(msLeft) || 0) / 1000), phase: 0, lit: 1, ember: 0, seed: (id * 2.399) % (Math.PI * 2), taker: null };
    cores.set(id, core);
    return core;
  }

  /** The materials are shared and stay until dispose. */
  function warm(target) {
    const core = build(-1, 1, 0, 0, 0, 0);
    cores.delete(core.id);
    target.add(core.holder);
  }

  function remove(core) {
    group.remove(core.holder);
    cores.delete(core.id);
  }

  function setLit(core, lit) {
    if (core.lit === lit) return;
    core.lit = lit;
    core.body.material = assets.body[lit];
    core.glow.material = assets.glow[lit];
    core.disc.material = assets.disc[lit];
  }

  function launch(core, from, to, duration, arc) {
    core.mode = 'drop';
    core.t = 0;
    core.duration = duration;
    core.arc = arc;
    core.from = from;
    core.to = to;
    core.holder.position.set(from[0], from[1], from[2]);
    core.disc.visible = false;
  }

  function fadeOut(core) {
    if (core.mode === 'take' || core.mode === 'gone') return;
    core.mode = 'gone';
    core.t = 0;
    core.disc.visible = false;
    const p = core.holder.position, y = p.y + core.float.position.y;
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
      core.disc.visible = false;
      setLit(core, 1);
      const p = core.holder.position;
      core.start = [p.x, p.y + core.float.position.y, p.z];
      core.float.position.y = 0;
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
    core.body.rotation.y += dt * 0.9;
    core.cage.rotation.x += dt * 0.6;
    core.cage.rotation.y -= dt * 1.3;
    if (core.mode === 'take') {
      const k = Math.min(1, core.t / TAKE_S), e = k * k;
      if (!takerPoint(core.taker, point)) { point[0] = core.start[0]; point[1] = core.start[1] + 1.2; point[2] = core.start[2]; }
      p.set(core.start[0] + (point[0] - core.start[0]) * e, core.start[1] + (point[1] - core.start[1]) * e, core.start[2] + (point[2] - core.start[2]) * e);
      core.float.scale.setScalar(1 - 0.85 * e);
      if (k >= 1) remove(core);
      return;
    }
    if (core.mode === 'gone') {
      const k = Math.min(1, core.t / GONE_S);
      core.float.scale.setScalar(Math.max(0.01, 1 - k));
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
        core.disc.visible = true;
        ctx.fx?.sparks?.(b[0], b[1] + 0.2, b[2], 6 + core.tier * 4, { color: 0xff8a2a, speed: 3, size: 0.7, life: 0.3 });
        if (core.tier >= 2) ctx.fx?.emit?.('dust', [b[0], b[1] + 0.2, b[2]], { count: 2 * core.tier, scale: 0.5 * core.tier });
      }
    }
    core.float.position.y = hoverOf(look) + Math.sin(clock * 2.2 + core.seed) * 0.07;
    if (core.left < BLINK_S) {
      core.phase += dt * (2 + (1 - Math.max(0, core.left) / BLINK_S) * 7);
      setLit(core, blinkLit(core.phase));
    } else {
      core.phase = 0;
      setLit(core, 1);
    }
    core.glow.scale.setScalar(look.size * 7 * (1 + 0.1 * Math.sin(clock * 3.1 + core.seed)));
    core.ember -= dt;
    if (core.ember <= 0 && core.mode === 'rest') {
      core.ember = EMBER_EVERY_S;
      const eye = ctx.camera?.position;
      if (!eye || (eye.x - p.x) ** 2 + (eye.z - p.z) ** 2 < EMBER_RANGE ** 2) {
        ctx.fx?.emit?.('ember', [p.x, p.y + core.float.position.y, p.z], { count: core.tier, scale: 0.25 * core.tier });
      }
    }
  }

  return {
    /** Diagnostics and tests. */
    cores,
    warm,
    update(dt) {
      clock += dt;
      for (const core of cores.values()) step(core, dt);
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
      for (const material of [...assets.body, ...assets.glow, ...assets.disc, assets.cage]) material.dispose();
      assets = null;
    },
  };
}
