/**
 * The coins the TITHE loses: brass discs that fly out in an arc, spin over the ground on a pool of light and jump to
 * whoever walks over them. Two instanced draws, made with the first coin. Events start the flights; the list in the
 * state (`x.bestiary.c`) adds what a late joiner missed and takes away what ran out.
 */
import { COIN_RULES } from '../../../../../shared/invasion/extras/bestiary.js';

const MAX = COIN_RULES.max + 16, FLY_S = 0.62, TAKE_S = 0.26, FADE_S = 0.4;
/** A coin that is in no list for this long is gone. */
const LOST_S = 1.2;

function coinGeometry(THREE) {
  // A struck coin: raised rim, a slot through the middle.
  const profile = [[0, 0.022], [0.105, 0.022], [0.12, 0.034], [0.158, 0.034], [0.17, 0.024], [0.17, -0.024], [0.158, -0.034], [0.12, -0.034], [0.105, -0.022], [0, -0.022]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, -y)), 20).rotateX(Math.PI / 2);
}

export function glowTexture(THREE, n = 48) {
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.min(1, Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1));
    data.set([255, 255, 255, Math.round((1 - d) ** 2 * 255)], (y * n + x) * 4);
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createCoins(ctx, { onLand = () => {} } = {}) {
  const THREE = ctx.THREE, coins = new Map();
  let art = null;

  function build() {
    if (art) return;
    const texture = glowTexture(THREE);
    const body = new THREE.InstancedMesh(coinGeometry(THREE), new THREE.MeshStandardMaterial({ color: 0xe0a43c, roughness: 0.3, metalness: 0.75, emissive: 0x7a3f06 }), MAX);
    const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: texture, color: 0xffa02c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }), MAX);
    for (const mesh of [body, pool]) { mesh.frustumCulled = mesh.visible = false; mesh.count = 0; mesh.userData.noShadow = true; ctx.root.add(mesh); }
    art = { body, pool, texture, m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3() };
  }

  function add(id, to, value, from = null) {
    let coin = coins.get(id);
    if (!coin) {
      if (coins.size >= MAX) return null;
      coin = { id, to, from: from ?? to, value, t: from ? 0 : FLY_S, mode: from ? 'fly' : 'lie', seed: (id * 2.399) % 6.283, unseen: 0, x: to[0], y: to[1], z: to[2] };
      coins.set(id, coin);
    }
    return coin;
  }

  /** The chest of a player, or null. */
  function chest(id) {
    if (id === String(ctx.selfId) && ctx.camera) { const p = ctx.camera.position; return [p.x, p.y - 0.5, p.z]; }
    const row = (ctx.players ?? []).find?.(p => String(p?.id) === id);
    return row && Number.isFinite(row.x) ? [row.x, row.y + 1.1, row.z] : null;
  }

  return {
    build,
    get size() { return coins.size; },
    get draws() { return art && coins.size ? 2 : 0; },

    drop([, id, fx, fy, fz, x, y, z, value]) { add(id, [x, y, z], value, [fx, fy, fz]); },

    take([, id, playerId]) {
      const coin = coins.get(id);
      if (!coin || coin.mode === 'take') return;
      coin.mode = 'take'; coin.t = 0; coin.from = [coin.x, coin.y, coin.z]; coin.taker = String(playerId);
    },

    sync(list) {
      const known = new Set();
      for (const [id, x, y, z, value] of list ?? []) {
        known.add(id);
        const coin = add(id, [x, y, z], value);
        if (coin) { coin.value = value; coin.unseen = 0; coin.listed = true; }
      }
      for (const coin of coins.values()) if (coin.listed && !known.has(coin.id) && coin.mode === 'lie') { coin.mode = 'fade'; coin.t = 0; }
    },

    update(dt, time) {
      if (!coins.size) { if (art) art.body.visible = art.pool.visible = false; return; }
      if (!art) build();
      const { body, pool, m, q, e, p, s } = art;
      let n = 0, lit = 0;
      for (const coin of coins.values()) {
        coin.t += dt;
        let size = 1 + Math.min(1, coin.value / 60), y = 0.34, spin = time * 2.6 + coin.seed, tip = 0;
        if (coin.mode === 'fly') {
          const k = Math.min(1, coin.t / FLY_S), a = coin.from, b = coin.to;
          // Up, down and one small bounce.
          const hop = k < 0.78 ? Math.sin(k / 0.78 * Math.PI) * 1.7 : Math.sin((k - 0.78) / 0.22 * Math.PI) * 0.28;
          coin.x = a[0] + (b[0] - a[0]) * k; coin.z = a[2] + (b[2] - a[2]) * k;
          coin.y = (k < 0.78 ? a[1] + (b[1] - a[1]) * (k / 0.78) : b[1]) + hop;
          tip = coin.t * 19; y = 0.34 * k;
          if (k >= 1) { coin.mode = 'lie'; coin.y = b[1]; onLand(coin); }
        } else if (coin.mode === 'take') {
          const k = Math.min(1, coin.t / TAKE_S), to = chest(coin.taker) ?? coin.from;
          coin.x = coin.from[0] + (to[0] - coin.from[0]) * k * k; coin.y = coin.from[1] + (to[1] - coin.from[1]) * k; coin.z = coin.from[2] + (to[2] - coin.from[2]) * k * k;
          size *= 1 - 0.6 * k; spin += k * 14;
          if (k >= 1) { coins.delete(coin.id); continue; }
        } else if (coin.mode === 'fade') {
          size *= 1 - Math.min(1, coin.t / FADE_S);
          if (coin.t >= FADE_S) { coins.delete(coin.id); continue; }
        } else {
          y += Math.sin(time * 2.2 + coin.seed) * 0.05;
          if (!coin.listed && (coin.unseen += dt) > LOST_S + FLY_S) { coin.mode = 'fade'; coin.t = 0; }
          p.set(coin.x, coin.y + 0.05, coin.z);
          pool.setMatrixAt(lit++, m.compose(p, q.identity(), s.setScalar(1.5 * size)));
        }
        p.set(coin.x, coin.y + y * size, coin.z);
        body.setMatrixAt(n++, m.compose(p, q.setFromEuler(e.set(tip, spin, 0)), s.setScalar(size)));
      }
      body.count = n; pool.count = lit;
      body.instanceMatrix.needsUpdate = pool.instanceMatrix.needsUpdate = true;
    },

    clear() { coins.clear(); },
    dispose() {
      coins.clear();
      if (!art) return;
      for (const mesh of [art.body, art.pool]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
      art.texture.dispose();
      art = null;
    },
  };
}
