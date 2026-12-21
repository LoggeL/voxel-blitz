/**
 * The win moment (server: server/modes/conquest/invasion/finale.js). After the CATHEDRAL has fallen, every unit
 * still standing loses power: its animation breaks into ever slower jerks, its cores flicker and go dark, it sags,
 * and when the ring from the boss reaches it, it plays its death with dark cores and crumples into a dark wreck.
 *
 *   ['finale', startMs, x, y, z, leadMs, spreadMs, reach, [n, atMs, ...]]   starts the run and the ring
 *   ['powerdown', n, code, x, y, z, yaw256]                                 one unit crumples (no blast, no flash)
 *
 * While the run lasts, evaluate() and push() of the view's unit types and the view's _wreck() are wrapped; all
 * of them are restored after.
 */
import * as THREE from '../../vendor/three.module.js';

const DARK_GLOW = 0.03;
const DARK_SCORCH = 0.55;
/** A unit's cores start to fail this long before it goes down, and are out for the last `OUT_MS`. */
const FAIL_MS = 900;
const OUT_MS = 220;
const SAG_MS = 500;
/** Matches FINALE.curve on the server: collapse time grows with distance^0.6. */
const CURVE = 0.6;
const RING_FADE_MS = 700;

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** How a unit looks `e` ms into the run when it goes down at `at` ms. */
export function powerAt(e, at, seed, out = {}) {
  const left = at - e;
  const fail = smooth(1 - left / FAIL_MS);
  const on = smooth(e / 250);
  const beat = Math.floor(e / 70);
  const out_ = left < OUT_MS;
  const drop = out_ || hash(beat, seed) < on * (0.16 + 0.74 * fail);
  out.power = out_ ? DARK_GLOW : drop ? DARK_GLOW + 0.1 * (1 - fail) : 1 - 0.35 * on - 0.3 * fail;
  out.scorch = DARK_SCORCH * (out_ ? 1 : drop ? 0.25 + 0.6 * fail : 0.3 * fail) * on;
  out.jitter = out_ ? 0.2 : on * (0.25 + fail) * (drop ? 1 : 0.35);
  out.sag = smooth(1 - left / SAG_MS);
  out.hz = 14 - 11 * fail;
  out.beat = beat;
  return out;
}

/** Radius of the ring `e` ms into the run. */
export function ringRadius(e, lead, spread, reach) {
  return e <= lead ? 0 : reach * ((e - lead) / spread) ** (1 / CURVE);
}

function createRing(parent) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
  geometry.translate(0, 0.5, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color('#ffb257') }, opacity: { value: 0 } },
    vertexShader: `
varying float vHeight;
void main() {
  vHeight = position.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,
    fragmentShader: `
uniform vec3 color;
uniform float opacity;
varying float vHeight;
void main() {
  gl_FragColor = vec4( color, opacity * pow( 1.0 - vHeight, 2.4 ) );
}`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'invasion-finale-ring';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.userData.noShadow = true;
  mesh.visible = false;
  parent?.add(mesh);
  return mesh;
}

export function create(ctx) {
  let run = null;
  const wrapped = new Map();
  const look = {};

  function wrap(type) {
    if (!type || wrapped.has(type)) return;
    const { evaluate, push } = type;
    wrapped.set(type, { evaluate, push });
    type.evaluate = function (poser, u, t, x, y, z, yaw, scale) {
      if (run?.dark.has(u.n)) {
        evaluate.call(this, poser, u, t, x, y, z, yaw, scale);
        poser.all *= DARK_GLOW;
        this._finaleScorch = DARK_SCORCH;
        return;
      }
      const at = run?.at.get(u.n);
      if (at === undefined || run.e < 0) {
        this._finaleScorch = 0;
        return evaluate.call(this, poser, u, t, x, y, z, yaw, scale);
      }
      const p = powerAt(run.e, at, u.seed * 97, look);
      const h = u.def.height, j = p.jitter * Math.min(0.3, 0.03 + h * 0.014), s = u.seed * 31;
      // `u` is the view's scratch record, refilled for every unit.
      u.speed = 0;
      u.stateTime = Math.floor(u.stateTime * p.hz) / p.hz;
      evaluate.call(this, poser, u, Math.floor(t * p.hz) / p.hz,
        x + (hash(p.beat, s + 1) - 0.5) * j, y - p.sag * h * 0.07, z + (hash(p.beat, s + 2) - 0.5) * j,
        yaw + (hash(p.beat, s + 3) - 0.5) * 0.14 * p.jitter, scale);
      poser.all *= p.power;
      this._finaleScorch = p.scorch;
    };
    type.push = function (i, matrix, flash, glow, dissolve, scorch) {
      push.call(this, i, matrix, flash, glow, dissolve, Math.max(scorch, this._finaleScorch || 0));
    };
  }

  /** Wrecks of powered-down units are made when their death animation ends, so they are caught at the source. */
  let unhookWrecks = null;
  function hookWrecks() {
    const view = ctx.units, make = view._wreck, own = Object.hasOwn(view, '_wreck');
    view._wreck = function (unit, mode, only) {
      const before = this.wrecks[this.wrecks.length - 1];
      make.call(this, unit, mode, only);
      const wreck = this.wrecks[this.wrecks.length - 1];
      if (wreck && wreck !== before && run?.dark.has(unit.n)) darken(wreck);
    };
    unhookWrecks = () => { if (own) view._wreck = make; else delete view._wreck; };
  }

  function end() {
    unhookWrecks?.();
    unhookWrecks = null;
    for (const [type, original] of wrapped) {
      type.evaluate = original.evaluate;
      type.push = original.push;
      delete type._finaleScorch;
    }
    wrapped.clear();
    if (run?.ring) {
      run.ring.parent?.remove(run.ring);
      run.ring.geometry.dispose();
      run.ring.material.dispose();
    }
    run = null;
  }

  /** The view's wreck throws its parts apart with glowing cores; a powered-down one drops where it stands, dark. */
  function darken(wreck) {
    const type = wreck.type;
    for (const p of wreck.parts) { p.vx *= 0.12; p.vz *= 0.12; p.vy = 0; p.wx *= 0.3; p.wy *= 0.3; p.wz *= 0.3; }
    wreck.type = {
      push: (i, matrix, _flash, _glow, dissolve, scorch) => type.push(i, matrix, 0, DARK_GLOW, dissolve, Math.max(scorch, DARK_SCORCH)),
    };
  }

  function powerdown([, n, code, x, y, z, yaw256]) {
    run?.at.delete(n);
    run?.dark.add(n);
    const dead = ctx.units.death(n, code, x, y, z, (yaw256 || 0) * Math.PI / 128);
    if (!dead) return;
    const fx = ctx.fx, h = dead.def.height, big = Math.min(4, Math.max(1, h / 2));
    fx?.sparks?.(dead.x, dead.y + h * 0.6, dead.z, Math.round(4 * big), { speed: 3 + big, size: 0.7, life: 0.35 });
    fx?.emit?.('dust', [dead.x, dead.y + 0.3, dead.z], { count: Math.round(5 * big), scale: 0.8 * big });
    fx?.emit?.('smoke', [dead.x, dead.y + h * 0.4, dead.z], { count: Math.round(3 * big), scale: 0.6 * big });
    if (h >= 2.6) fx?.shakeAt?.(dead.x, dead.y, dead.z, 8 + h * 2);
  }

  return {
    get active() { return !!run; },
    onEvent(entry) {
      if (entry[0] === 'powerdown') return powerdown(entry);
      if (entry[0] !== 'finale') return;
      end();
      const [, startMs, x, y, z, lead, spread, reach, rows] = entry;
      if (![startMs, x, y, z, lead, spread, reach].every(Number.isFinite) || !Array.isArray(rows)) return;
      const at = new Map();
      for (let i = 0; i + 1 < rows.length; i += 2) at.set(rows[i], rows[i + 1]);
      run = { startMs, x, y, z, lead, spread, reach, at, dark: new Set(), e: 0, ring: createRing(ctx.root) };
      for (const type of ctx.units.types.values()) wrap(type);
      hookWrecks();
    },
    onState(state) {
      if (run && (!state || state.phase === 'build')) end();
    },
    update(dt, frame) {
      if (!run) return;
      run.e = Number.isFinite(frame?.serverTime) ? frame.serverTime - run.startMs : run.e + dt * 1000;
      for (const type of ctx.units.types.values()) wrap(type);
      const { ring, e } = run, out = e - run.lead - run.spread;
      const opacity = 0.6 * smooth((e - run.lead) / 200) * (1 - smooth(out / RING_FADE_MS));
      ring.visible = opacity > 0.002;
      if (ring.visible) {
        const r = Math.max(0.5, ringRadius(e, run.lead, run.spread, run.reach));
        ring.position.set(run.x, run.y - 3, run.z);
        ring.scale.set(r, 13 + r * 0.05, r);
        ring.material.uniforms.opacity.value = opacity;
      }
      // Long after the last unit is down: give the view its own methods back.
      if (out > 9000 && !ctx.units.dying?.size) end();
    },
    dispose: end,
  };
}
