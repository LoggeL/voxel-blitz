/**
 * Choir fabricators. The server owns the voxel building (fabricatorCells(): 9 x 9 plinth, 7 x 7 kiln
 * with its mouth toward -X, pipe stacks up to 9 m) and its health; this
 * module draws what sells it: the brass-and-ceramic superstructure with amber vents, a beacon that
 * shows from the front line where to push, the objective marker with health, smoke and sparks that
 * grow as it takes damage, and the staged explosion when it goes down.
 *
 *   ['outpost', id, line, side, hp01, x, y, z]   on change and every 2 s; x y z = base centre
 *   ['outpost_down', id, x, y, z]                blown up
 * An outpost whose keyframes stop without an outpost_down (match reset) fades out silently.
 */
import * as THREE from '../../vendor/three.module.js';
import { patchCharacterMaterial } from '../../engine/character-light.js';
import { geo, merge } from '../units/kit.js';

export const OUTPOST_FX_CAPS = Object.freeze({
  outposts: 12, collapses: 6, tasks: 64, markers: 5,
  /** Particles only within `range` of the camera, the detailed meshes within `detail`. */
  range: 300, detail: 560,
});
const CAPS = OUTPOST_FX_CAPS;

const STALE_S = 7, FADE_S = 0.9, TOMB_S = 8, RISE_S = 1.2;
/** The crown's plinth sits on the kiln's upper course. */
const CROWN_DROP = 1;
const HALO_Y = 16.6, BEAM_Y = 17.4, BEAM_H = 230, MARK_Y = 20;
const MAIN_BLAST_S = 1.7, PIECES_S = 9, COLLAPSE_S = 30, MARK_DOWN_S = 2.6;
const AMBER = new THREE.Color(0xff9a1e), HOT = new THREE.Color(0xff4a08), WHITE_HOT = new THREE.Color(0xffd9a0);

const CORNERS = [[5.1, 5.1], [-5.1, 5.1], [-5.1, -5.1], [5.1, -5.1]];
/** Organ pipes on the roof, open to the players' side: [x, top, z, height]. */
const PIPES = Array.from({ length: 9 }, (_, i) => {
  const a = -1.15 + i * (2.3 / 8), h = 3 + 4.6 * Math.cos(a * 1.2);
  return [Math.cos(a) * 3.85, 8.7 - CROWN_DROP + h, Math.sin(a) * 3.85, h];
});
/** Where sparks, smoke and fire come out: the vents of the four faces. */
const VENTS = [];
for (let k = 0; k < 4; k++) {
  const c = Math.round(Math.cos(k * Math.PI / 2)), s = Math.round(Math.sin(k * Math.PI / 2));
  for (const h of [2, 3.4, 5.2]) VENTS.push([-3.95 * s, h, -3.95 * c]);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const turned = (geometry, quarters) => geometry.clone().rotateY(quarters * Math.PI / 2);

function facesGeometry() {
  const frame = () => [
    geo.box(7.6, 0.35, 0.8, { mat: 'brass', at: [0, 1.15, -3.85] }),
    geo.arch(5.6, 5, 0.45, { mat: 'ceramic', frame: 0.55, at: [0, 1.1, -3.74] }),
    geo.cyl(0.42, 0.3, { mat: 'core', axis: 'z', at: [0, 5.3, -3.82], seg: 18 }),
    geo.torus(0.56, 0.12, { mat: 'brass', axis: 'z', at: [0, 5.3, -3.84], seg: 28 }),
    geo.box(7.9, 0.45, 0.6, { mat: 'shade', at: [0, 6.2, -3.75] }),
  ];
  const vented = merge([
    frame(),
    geo.box(4.2, 3.4, 0.14, { mat: 'dark', at: [0, 2.95, -3.58] }),
    [0, 1, 2, 3].map(k => geo.slit(3.3 - k * 0.2, 0.28, { at: [0, 1.85 + k * 0.72, -3.7], d: 0.16 })),
  ]);
  const mouth = merge(frame());
  // Quarter turn 1 is the west wall, where the kiln's mouth stays open.
  const sides = [0, 1, 2, 3].map(k => turned(k === 1 ? mouth : vented, k));
  const all = merge(sides);
  for (const g of [vented, mouth, ...sides]) g.dispose();
  return all;
}

function pylonGeometry() {
  const slit = geo.slit(0.2, 2.6, { at: [0, 4.2, -0.7], d: 0.16 });
  const slits = [0, 1, 2, 3].map(k => turned(slit, k));
  const all = merge([
    geo.lathe([[0, -1.2], [0.95, -1.2], [1, 0.5], [0.74, 1.05], [0.62, 6.8], [0.8, 7.3], [0.8, 7.7], [0.52, 8.2], [0.4, 9.9], [0, 9.9]], { mat: 'ceramic', seg: 10 }),
    geo.torus(0.76, 0.14, { at: [0, 1.1, 0], seg: 18 }),
    geo.torus(0.82, 0.17, { at: [0, 7.5, 0], seg: 18 }),
    geo.torus(0.52, 0.11, { at: [0, 9.1, 0], seg: 16 }),
    geo.cone(0.4, 1.7, { at: [0, 10.75, 0], seg: 10 }),
    geo.sphere(0.26, { mat: 'core', at: [0, 11.75, 0], seg: [12, 8] }),
    slits,
  ]);
  for (const g of [slit, ...slits]) g.dispose();
  return all;
}

function crownGeometry() {
  const parts = [
    geo.cyl(4.35, 0.75, { mat: 'steel', at: [0, 8.35, 0], seg: 32, bevel: 0.12 }),
    geo.torus(4.25, 0.24, { at: [0, 8.78, 0], seg: 48 }),
    geo.lathe([[0, 8.7], [3.45, 8.7], [3.35, 9.6], [2.85, 10.8], [2.05, 11.9], [1.25, 12.7], [0.7, 13.2], [0.45, 13.6], [0, 13.7]], { mat: 'ceramic', seg: 28 }),
    geo.torus(2.98, 0.16, { at: [0, 10.62, 0], seg: 40 }),
    geo.cyl(0.24, 3.4, { mat: 'steel', at: [0, 15.2, 0], r2: 0.12, seg: 10 }),
  ];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    parts.push(geo.slit(0.22, 1, { at: [Math.sin(a) * 3.38, 9.55, Math.cos(a) * 3.38], rot: [0, a, 0], d: 0.22 }));
  }
  for (const [x, roofTop, z, h] of PIPES) {
    // Authored against the plinth at 8 m; the whole crown drops below.
    const top = roofTop + CROWN_DROP, r = 0.26 + h * 0.018;
    parts.push(geo.cyl(r, h, { mat: 'brass', at: [x, top - h / 2, z], seg: 10 }),
      geo.torus(r + 0.05, 0.07, { mat: 'ceramic', at: [x, top - 0.25, z], seg: 14 }),
      geo.cyl(r * 0.78, 0.14, { mat: 'amber', at: [x, top + 0.04, z], seg: 10 }));
  }
  return merge(parts).translate(0, -CROWN_DROP, 0);
}

function haloGeometry() {
  const parts = [geo.torus(2.9, 0.22, { mat: 'brass', seg: 56 }), geo.torus(2.25, 0.1, { mat: 'ceramic', seg: 48 })];
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    parts.push(geo.slit(0.18, 0.75, { at: [Math.sin(a) * 2.9, 0, Math.cos(a) * 2.9], rot: [0, a, 0], d: 0.5 }));
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    parts.push(geo.tube([Math.sin(a) * 1.15, 0, Math.cos(a) * 1.15], [Math.sin(a) * 2.75, 0, Math.cos(a) * 2.75], 0.07, { mat: 'brass' }));
  }
  return merge(parts);
}

function glowTexture(n = 64) {
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.min(1, Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1));
      data.set([255, 255, 255, Math.round((1 - d) ** 2.3 * 255)], (y * n + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The glow is tens of metres wide, so as a plain billboard it cuts through the terrain and the kiln
 * and shows as a haze with a straight hard edge. It is tested against depth from closer to the camera
 * (same place on screen) and fades out before it reaches the ground.
 */
function softenGlow(material, ground) {
  material.onBeforeCompile = shader => {
    shader.uniforms.opGround = { value: ground };
    shader.vertexShader = `uniform float opGround;
varying vec2 vOpGlow;
${shader.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;', `vOpGlow = vec2( dot( viewMatrix[ 1 ].xyz, mvPosition.xyz ) + cameraPosition.y - opGround, max( 2.0, scale.y * 0.2 ) );
	mvPosition.xyz *= 1.0 - min( scale.x * 0.3 / max( length( mvPosition.xyz ), 0.001 ), 0.6 );
	gl_Position = projectionMatrix * mvPosition;`)}`;
    shader.fragmentShader = `varying vec2 vOpGlow;
${shader.fragmentShader.replace('#include <opaque_fragment>', `diffuseColor.a *= smoothstep( 0.0, vOpGlow.y, vOpGlow.x );
	#include <opaque_fragment>`)}`;
  };
  material.customProgramCacheKey = () => 'invasion-outpost-glow-v1';
  return material;
}

function createAssets() {
  const beam = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
  beam.translate(0, 0.5, 0);
  return {
    texture: glowTexture(),
    geometry: {
      faces: facesGeometry(), pylon: pylonGeometry(), crown: crownGeometry(), halo: haloGeometry(),
      core: new THREE.IcosahedronGeometry(0.95, 2), beam,
      disc: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      ring: new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2),
    },
  };
}

/** Lit ceramic, brass and steel from the kit's baked attributes, plus soot and a hit flash. */
function createMaterial() {
  const uniforms = { opDamage: { value: 0 }, opFlash: { value: 0 }, opGlow: { value: 1 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  material.name = 'invasion-outpost';
  patchCharacterMaterial(material);
  const base = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    base?.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 surf;
varying vec4 vOpSurf;
varying vec3 vOpLocal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vOpSurf = surf; vOpLocal = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float opDamage;
uniform float opFlash;
uniform float opGlow;
varying vec4 vOpSurf;
varying vec3 vOpLocal;
float opHash( vec3 p ) {
  p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float soot = opHash( floor( vOpLocal * 1.6 ) ) * 0.6 + opHash( floor( vOpLocal * 5.0 ) ) * 0.4;
    float burnt = smoothstep( 1.0 - opDamage * 1.1, 1.08 - opDamage * 0.9, soot ) * ( 1.0 - step( 0.01, vOpSurf.z ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.03, 0.025, 0.02 ), burnt * 0.9 );
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vOpSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vOpSurf.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * vOpSurf.z * opGlow + vec3( 1.0, 0.52, 0.18 ) * opFlash * 0.45;`);
  };
  material.customProgramCacheKey = () => 'invasion-outpost-v1';
  return { material, uniforms };
}

const BEAM_VERTEX = `
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  vH = position.y;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vN = normalMatrix * vec3( position.x, 0.0, position.z );
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform float time;
varying float vH;
varying vec3 vN;
varying vec3 vV;
void main() {
  float core = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 1.5 );
  // MSAA extrapolates vH past 1 on the rim: an unclamped pow is NaN and blooms into a block.
  float fade = pow( max( 1.0 - vH, 0.0 ), 1.6 ) * smoothstep( 0.0, 0.012, vH );
  float band = 0.74 + 0.26 * sin( vH * 85.0 - time * 5.0 );
  gl_FragColor = vec4( color, core * fade * band * opacity );
}`;

const SIDE_LABEL = { north: 'NORTH', center: 'CENTER', south: 'SOUTH' };

/** Screen-space objective markers: diamond, health bar, distance; clamped to the edge off screen. */
function createMarkers(doc) {
  const root = doc.createElement('div');
  root.className = 'inv-outpost-markers';
  root.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:calc(var(--z-menu, 100) - 10);';
  root.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(root);
  const items = new Map();
  const view = new THREE.Vector3();
  const make = (tag, css, parent, text) => {
    const node = doc.createElement(tag);
    node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  };
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  function item(key) {
    let it = items.get(key);
    if (it) return it;
    const node = make('div', 'position:absolute;left:0;top:0;width:0;height:0;will-change:transform;', root);
    const icon = make('i', 'position:absolute;left:-10px;top:-10px;width:16px;height:16px;transform:rotate(45deg);'
      + 'border:2px solid #ffb020;border-radius:3px;background:rgba(10,16,25,.78);box-shadow:0 0 12px #ff7a2ecc;', node);
    make('b', 'position:absolute;left:4px;top:4px;width:8px;height:8px;border-radius:2px;background:#ff7a2e;', icon);
    const box = make('div', 'position:absolute;left:-58px;top:15px;width:116px;text-align:center;color:#eef3f6;'
      + 'font:700 11px/1.25 "Rajdhani","Barlow Condensed",system-ui,sans-serif;letter-spacing:1.6px;text-shadow:0 1px 2px #000;', node);
    const label = make('span', 'display:block;', box);
    const bar = make('span', 'display:block;position:relative;height:5px;margin:3px 16px 2px;background:#2a1408cc;'
      + 'border:1px solid #ff7a2e88;border-radius:2px;overflow:hidden;', box);
    const fill = make('i', 'position:absolute;left:0;top:0;bottom:0;background:#ff9a1e;', bar);
    const dist = make('span', 'display:block;color:#9fb0bd;font-variant-numeric:tabular-nums;', box);
    it = { node, icon, label, bar, fill, dist, seen: false };
    items.set(key, it);
    return it;
  }

  return {
    items,
    root,
    /** entries: [{ key, x, y, z, hp, side, dim, down, fade }] */
    update(entries, camera, width, height) {
      for (const it of items.values()) it.seen = false;
      for (const e of entries) {
        const it = item(e.key);
        it.seen = true;
        view.set(e.x, e.y, e.z);
        const metres = view.distanceTo(camera.position);
        view.applyMatrix4(camera.matrixWorldInverse);
        const behind = view.z > -0.1;
        let sx, sy;
        if (behind) {
          const len = Math.hypot(view.x, view.y);
          sx = len > 1e-3 ? view.x / len * 9 : 0;
          sy = len > 1e-3 ? view.y / len * 9 : -9;
        } else {
          view.applyMatrix4(camera.projectionMatrix);
          sx = view.x; sy = view.y;
        }
        const off = behind || Math.abs(sx) > 0.92 || sy > 0.72 || sy < -0.74;
        if (off) {
          const k = Math.min(0.92 / Math.max(1e-6, Math.abs(sx)), (sy > 0 ? 0.72 : 0.74) / Math.max(1e-6, Math.abs(sy)), behind ? Infinity : 1);
          sx *= k; sy *= k;
        }
        const px = Math.round((sx + 1) / 2 * width), py = Math.round((1 - sy) / 2 * height);
        it.node.style.transform = `translate3d(${px}px,${py}px,0)`;
        it.node.style.opacity = String(((e.dim ? 0.55 : 1) * (e.fade ?? 1)).toFixed(2));
        if (e.down) {
          text(it.label, 'FABRICATOR DESTROYED');
          text(it.dist, '');
          it.bar.style.display = 'none';
        } else {
          text(it.label, SIDE_LABEL[e.side] ? `FABRICATOR · ${SIDE_LABEL[e.side]}` : 'FABRICATOR');
          text(it.dist, `${Math.round(metres)} m`);
          it.bar.style.display = 'block';
          it.fill.style.width = `${Math.round(e.hp * 100)}%`;
          it.fill.style.background = e.hp < 0.34 ? '#ff4b3a' : '#ff9a1e';
        }
      }
      for (const [key, it] of items) {
        if (it.seen) continue;
        it.node.remove();
        items.delete(key);
      }
    },
    dispose() {
      items.clear();
      root.remove();
    },
  };
}

export function create(ctx) {
  const random = ctx.random ?? Math.random;
  const group = new THREE.Group();
  group.name = 'invasion-outposts';
  ctx.root?.add(group);
  const shadows = ctx.app?.worldview?.dynamicShadows;
  shadows?.addCasterRoot(group);
  /** key -> standing outpost */
  const views = new Map();
  const collapses = [];
  /** key -> { x, z, until }: keyframes still in flight must not raise what just blew up */
  const tombs = new Map();
  let assets = null, markers = null, clock = 0;
  const entries = [], point = [0, 0, 0];

  const eyeDistance = (x, y, z) => {
    const eye = ctx.camera?.position;
    return eye ? Math.hypot(eye.x - x, eye.y - y, eye.z - z) : 0;
  };
  const at = (o, local) => {
    point[0] = o.x + local[0]; point[1] = o.y + local[1]; point[2] = o.z + local[2];
    return point;
  };
  const pick = list => list[Math.floor(random() * list.length) % list.length];
  const emit = (kind, x, y, z, count, scale) => ctx.fx?.emit?.(kind, [x, y, z], { count, scale });

  function createView(key, x, y, z) {
    assets ??= createAssets();
    const g = assets.geometry;
    const root = new THREE.Group();
    root.name = `invasion-outpost-${key}`;
    root.position.set(x, y, z);
    const { material, uniforms } = createMaterial();
    const detail = new THREE.Group();
    root.add(detail);
    const solid = geometry => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      detail.add(mesh);
      return mesh;
    };
    const faces = solid(g.faces);
    const crown = solid(g.crown);
    const pylons = CORNERS.map(([cx, cz]) => {
      const mesh = solid(g.pylon);
      mesh.position.set(cx, 0, cz);
      return mesh;
    });
    const halo = solid(g.halo);
    halo.position.y = HALO_Y;
    const additive = { map: assets.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
    const coreMat = new THREE.MeshBasicMaterial({ color: AMBER.clone(), toneMapped: false });
    const core = new THREE.Mesh(g.core, coreMat);
    core.position.y = HALO_Y;
    core.userData.noShadow = true;
    detail.add(core);
    const glowMat = softenGlow(new THREE.SpriteMaterial({ ...additive, color: AMBER.clone(), opacity: 0.8 }), y);
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = HALO_Y;
    root.add(glow);
    const discMat = new THREE.MeshBasicMaterial({ ...additive, color: AMBER.clone(), opacity: 0.22 });
    const disc = new THREE.Mesh(g.disc, discMat);
    disc.position.y = 0.09;
    disc.scale.setScalar(13);
    disc.renderOrder = 2;
    disc.userData.noShadow = true;
    root.add(disc);
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { color: { value: AMBER.clone() }, opacity: { value: 0 }, time: { value: 0 } },
      vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(g.beam, beamMat);
    beam.position.y = BEAM_Y;
    beam.scale.set(1.2, BEAM_H, 1.2);
    beam.renderOrder = 4;
    beam.userData.noShadow = true;
    root.add(beam);
    group.add(root);
    return { key, x, y, z, root, detail, faces, crown, pylons, halo, core, glow, disc, beam,
      material, uniforms, coreMat, glowMat, discMat, beamMat,
      line: 0, side: '', hp: 1, shown: 1, last: clock, age: 0, fade: 0, flash: 0,
      seed: random() * Math.PI * 2, smokeT: random(), sparkT: random(), fireT: random(), columnT: random(), popT: 1.5 };
  }

  function release(view) {
    view.root.parent?.remove(view.root);
    for (const m of [view.material, view.coreMat, view.glowMat, view.discMat, view.beamMat]) m.dispose();
  }

  function removeView(view) {
    views.delete(view.key);
    release(view);
  }

  /** One damage keyframe that took health: flash and sparks, more at the two break points. */
  function hit(view, before, hp) {
    view.flash = 1;
    if (eyeDistance(view.x, view.y, view.z) > CAPS.range) return;
    const [x, y, z] = at(view, pick(VENTS));
    ctx.fx?.sparks?.(x, y, z, Math.round(clamp(6 + (before - hp) * 160, 6, 42)), { speed: 8, size: 1, life: 0.5 });
    for (const edge of [0.66, 0.33]) {
      if (!(before > edge && hp <= edge)) continue;
      ctx.fx?.explosion?.(x, y + 1, z, edge > 0.5 ? 3.2 : 4.5, 'shell');
      ctx.fx?.shards?.(x, y + 1, z, edge > 0.5 ? 18 : 30, 0.16);
      emit('smoke', view.x, view.y + 7, view.z, 10, 2);
    }
  }

  function smoulder(view, dt) {
    const d = 1 - view.hp;
    if ((view.smokeT -= dt) <= 0) {
      view.smokeT = lerp(2.4, 0.16, d);
      if (d < 0.05) {
        const [px, top, pz] = pick(PIPES);
        emit('exhaust', view.x + px, view.y + top + 0.3, view.z + pz, 2, 1.6);
      } else {
        const [x, y, z] = at(view, pick(VENTS));
        emit('smoke', x, y, z, 1 + Math.round(3 * d), 0.9 + 1.5 * d);
      }
    }
    if (d >= 0.1 && (view.sparkT -= dt) <= 0) {
      view.sparkT = lerp(2.2, 0.18, d) * (0.6 + 0.8 * random());
      const [x, y, z] = at(view, pick(VENTS));
      ctx.fx?.sparks?.(x, y, z, Math.round(4 + 14 * d), { speed: 5 + 5 * d, size: 0.85, life: 0.5 });
    }
    if (d >= 0.4 && (view.fireT -= dt) <= 0) {
      view.fireT = lerp(0.9, 0.16, (d - 0.4) / 0.6);
      const [x, y, z] = at(view, pick(VENTS));
      emit('fire', x, y, z, 2 + Math.round(4 * d), 1 + 1.4 * d);
      emit('ember', x, y + 0.5, z, 2 + Math.round(5 * d), 1.2);
    }
    if (d >= 0.55 && (view.columnT -= dt) <= 0) {
      view.columnT = lerp(1.8, 0.7, (d - 0.55) / 0.45);
      emit('smokeColumn', view.x, view.y + 10, view.z, 2, 1.2 + d);
    }
    if (d >= 0.75 && (view.popT -= dt) <= 0) {
      view.popT = 1.4 + 2.2 * random();
      const [x, y, z] = at(view, pick(VENTS));
      ctx.fx?.explosion?.(x, y, z, 2.2, 'bolt');
    }
  }

  function updateView(view, dt) {
    view.age += dt;
    if (clock - view.last > STALE_S) {
      view.fade += dt / FADE_S;
      if (view.fade >= 1) { removeView(view); return; }
    }
    const alive = 1 - view.fade, d = 1 - view.hp, t = clock + view.seed;
    const dist = eyeDistance(view.x, view.y + HALO_Y, view.z);
    const rise = Math.min(1, view.age / RISE_S);
    view.detail.visible = dist < CAPS.detail;
    view.detail.scale.y = (0.08 + 0.92 * (1 - (1 - rise) ** 3)) * Math.max(0.01, alive);
    view.shown += (view.hp - view.shown) * Math.min(1, dt * 6);
    view.flash = Math.max(0, view.flash - dt * 5);
    const flicker = d > 0.6 ? 0.72 + 0.28 * Math.sin(t * 23) * Math.sin(t * 7.3) : 1;
    view.uniforms.opDamage.value += (d - view.uniforms.opDamage.value) * Math.min(1, dt * 4);
    view.uniforms.opFlash.value = view.flash;
    view.uniforms.opGlow.value = (1.05 + 0.3 * Math.sin(t * 2)) * flicker + view.flash * 0.8;
    view.halo.rotation.y += dt * (0.45 + 1.6 * d);
    view.halo.rotation.z = 0.28 * d * Math.sin(t * 2.7);
    const pulse = Math.sin(t * (2.2 + 4 * d));
    view.coreMat.color.copy(AMBER).lerp(HOT, d).multiplyScalar((1.9 + 0.6 * pulse) * flicker);
    view.core.scale.setScalar(1 + 0.09 * pulse);
    view.glowMat.color.copy(AMBER).lerp(HOT, d * 0.8);
    view.glowMat.opacity = (0.72 + 0.18 * pulse) * flicker * alive;
    view.glow.scale.setScalar(clamp(dist * 0.075, 10, 34));
    view.discMat.opacity = (0.18 + 0.06 * pulse) * alive;
    view.beamMat.uniforms.color.value.copy(AMBER).lerp(HOT, d * 0.75);
    view.beamMat.uniforms.opacity.value = 0.72 * flicker * alive * rise;
    view.beamMat.uniforms.time.value = t;
    // Keeps a few pixels of width from across the map without becoming a wall up close.
    const radius = clamp(dist * 0.0065, 1.1, 4.2);
    view.beam.scale.set(radius, BEAM_H, radius);
    if (!view.fade && dist < CAPS.range) smoulder(view, dt);
  }

  function startCollapse(key, x, y, z, view) {
    while (collapses.length >= CAPS.collapses) endCollapse(collapses.shift());
    assets ??= createAssets();
    const root = view?.root ?? new THREE.Group();
    if (!view) {
      root.name = `invasion-outpost-${key}`;
      root.position.set(x, y, z);
      group.add(root);
    }
    const c = { key, x: root.position.x, y: root.position.y, z: root.position.z, root, view, t: 0, tasks: [],
      pylons: [], crown: null, halo: null, smokeT: 0, blown: false,
      ring: null, ringMat: null };
    x = c.x; y = c.y; z = c.z;
    if (view) {
      view.detail.visible = eyeDistance(x, y, z) < CAPS.detail;
      view.detail.scale.y = 1;
      c.pylons = view.pylons.map((mesh, i) => {
        const [cx, cz] = CORNERS[i], len = Math.hypot(cx, cz);
        return { mesh, axis: new THREE.Vector3(cz / len, 0, -cx / len), from: Infinity, angle: 0, speed: 0, landed: false };
      });
    }
    const later = (time, run) => { if (c.tasks.length < CAPS.tasks) c.tasks.push({ at: time, run }); };
    const near = () => eyeDistance(x, y, z) < CAPS.range * 1.5;
    later(0, () => {
      ctx.fx?.sparks?.(x, y + HALO_Y, z, 50, { speed: 12, size: 1.2, life: 0.8 });
      emit('ember', x, y + HALO_Y, z, 20, 1.8);
      ctx.fx?.shakeAt?.(x, y, z, 4);
    });
    // Stage one: charges cook off along the walls and the pylons start to go.
    [0.2, 0.48, 0.74, 0.98, 1.22, 1.46].forEach((time, i) => {
      later(time, () => {
        const corner = CORNERS[i % 4], vent = pick(VENTS);
        const px = x + (i & 1 ? corner[0] : vent[0]), pz = z + (i & 1 ? corner[1] : vent[2]);
        const py = y + (i & 1 ? 8 + 3 * random() : vent[1]);
        ctx.fx?.explosion?.(px, py, pz, 2.6 + 1.8 * random(), i & 1 ? 'rocket' : 'shell');
        if (!near()) return;
        ctx.fx?.shards?.(px, py, pz, 16, 0.15);
        emit('fire', px, py, pz, 8, 1.8);
        emit('smoke', px, py + 1, pz, 6, 1.8);
      });
    });
    c.pylons.forEach((p, i) => { p.from = 0.74 + i * 0.24; });
    // Stage two: the main charge.
    later(MAIN_BLAST_S, () => {
      c.blown = true;
      ctx.fx?.explosion?.(x, y + 6, z, 14, 'shell');
      ctx.fx?.explosion?.(x, y + 12, z, 8, 'core');
      ctx.fx?.shakeAt?.(x, y, z, 18);
      ctx.fx?.shards?.(x, y + 9, z, 70, 0.26);
      ctx.fx?.sparks?.(x, y + 8, z, 90, { speed: 18, size: 1.4, life: 0.9 });
      emit('fire', x, y + 6, z, 30, 3.2);
      emit('smokeColumn', x, y + 7, z, 10, 2);
      emit('dust', x, y + 0.6, z, 24, 4);
      emit('ember', x, y + 9, z, 40, 2);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffab4a, transparent: true, opacity: 0.85,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      c.ring = new THREE.Mesh(assets.geometry.ring, ringMat);
      c.ring.position.y = 0.4;
      c.ring.userData.noShadow = true;
      c.ringMat = ringMat;
      root.add(c.ring);
      if (!view) return;
      view.faces.visible = view.core.visible = false;
      const a = random() * Math.PI * 2;
      c.crown = { mesh: view.crown, vx: Math.cos(a) * 3.5, vy: 11, vz: Math.sin(a) * 3.5,
        rx: 0.9 + random(), rz: random() * 2 - 1, floor: -6.2, landed: false };
      c.halo = { mesh: view.halo, vx: -Math.cos(a) * 9, vy: 7, vz: -Math.sin(a) * 9,
        rx: 2 + random() * 3, rz: 2 + random() * 3, floor: 0.4, landed: false };
    });
    // Stage three: what was stored inside goes up in turn.
    [2.05, 2.45, 2.9, 3.45].forEach(time => {
      later(time, () => {
        const a = random() * Math.PI * 2, r = 2 + 5 * random();
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, py = y + 1.5 + 4 * random();
        ctx.fx?.explosion?.(px, py, pz, 3 + 2.2 * random(), 'shell');
        if (!near()) return;
        ctx.fx?.shards?.(px, py, pz, 14, 0.18);
        emit('fire', px, py, pz, 10, 2.2);
      });
    });
    collapses.push(c);
  }

  function endCollapse(c) {
    c.root.parent?.remove(c.root);
    c.ringMat?.dispose();
    if (c.view) release(c.view);
  }

  function flyPiece(c, piece, dt) {
    if (piece.landed) return;
    const p = piece.mesh.position;
    piece.vy -= 20 * dt;
    p.x += piece.vx * dt; p.y += piece.vy * dt; p.z += piece.vz * dt;
    piece.mesh.rotation.x += piece.rx * dt;
    piece.mesh.rotation.z += piece.rz * dt;
    if (piece.vy < 0 && p.y <= piece.floor) {
      p.y = piece.floor;
      piece.landed = true;
      const wx = c.x + p.x, wz = c.z + p.z;
      if (piece === c.crown) ctx.fx?.explosion?.(wx, c.y + 2, wz, 5.5, 'shell');
      emit('dust', wx, c.y + 0.6, wz, 14, 2.6);
      ctx.fx?.shards?.(wx, c.y + 1.2, wz, 20, 0.2);
    }
  }

  /** false once the collapse is over. */
  function updateCollapse(c, dt) {
    c.t += dt;
    if (c.t >= COLLAPSE_S) return false;
    for (let i = 0; i < c.tasks.length;) {
      if (c.tasks[i].at > c.t) { i++; continue; }
      c.tasks.splice(i, 1)[0].run();
    }
    const view = c.view, t = c.t;
    if (view) {
      const step = Math.min(dt, 0.05);
      for (const p of c.pylons) {
        if (t < p.from || p.landed) continue;
        p.speed += (1.2 + 6.5 * Math.sin(p.angle + 0.1)) * step;
        p.angle = Math.min(1.5, p.angle + p.speed * step);
        p.mesh.quaternion.setFromAxisAngle(p.axis, p.angle);
        if (p.angle >= 1.5) {
          p.landed = true;
          const reach = 8 / Math.hypot(p.mesh.position.x, p.mesh.position.z);
          emit('dust', c.x + p.mesh.position.x * (1 + reach), c.y + 0.5, c.z + p.mesh.position.z * (1 + reach), 10, 2.2);
        }
      }
      if (c.crown) flyPiece(c, c.crown, step);
      if (c.halo) flyPiece(c, c.halo, step);
      // Core overloads before the main blast, flashes with it and dies away.
      if (!c.blown) {
        const k = Math.min(1, t / MAIN_BLAST_S);
        view.coreMat.color.copy(AMBER).lerp(WHITE_HOT, k).multiplyScalar(2.2 + 3 * k + Math.sin(t * (12 + 30 * k)));
        view.core.scale.setScalar(1 + 1.6 * k * k);
        view.glowMat.opacity = 0.85 + 0.15 * k;
        view.glow.scale.setScalar(16 + 30 * k * k);
        view.uniforms.opGlow.value = 1.3 + 1.4 * k + 0.6 * Math.sin(t * 26);
        view.uniforms.opFlash.value = 0.5 + 0.5 * Math.sin(t * (10 + 24 * k));
        view.beamMat.uniforms.opacity.value = 0.72 + 0.28 * Math.sin(t * (9 + 20 * k));
      } else {
        const k = Math.min(1, (t - MAIN_BLAST_S) / 1.5);
        view.glowMat.color.copy(WHITE_HOT).lerp(HOT, k);
        view.glowMat.opacity = (1 - k) ** 2;
        view.glow.scale.setScalar(52 - 20 * k);
        view.glow.visible = k < 1;
        view.uniforms.opDamage.value = 1;
        view.uniforms.opGlow.value = 0.35 * (1 - k);
        view.uniforms.opFlash.value = 0;
        view.discMat.opacity = 0.22 * (1 - k);
        const beam = Math.max(0, 1 - (t - MAIN_BLAST_S) / 0.9);
        view.beamMat.uniforms.opacity.value = beam * 0.9;
        view.beam.visible = beam > 0;
      }
      view.beamMat.uniforms.time.value = t;
      if (t > PIECES_S - 2) view.detail.position.y = -3.5 * ((t - (PIECES_S - 2)) / 2) ** 2;
      if (t > PIECES_S) view.detail.visible = false;
    }
    if (c.ring) {
      const k = (t - MAIN_BLAST_S) / 1.4;
      if (k >= 1) {
        c.root.remove(c.ring);
        c.ringMat.dispose();
        c.ring = c.ringMat = null;
      } else {
        c.ring.scale.setScalar(3 + 46 * (1 - (1 - k) ** 2));
        c.ringMat.opacity = 0.85 * (1 - k) ** 1.5;
      }
    }
    if (c.blown && (c.smokeT -= dt) <= 0 && eyeDistance(c.x, c.y, c.z) < CAPS.range * 1.5) {
      const heat = 1 - (t - MAIN_BLAST_S) / (COLLAPSE_S - MAIN_BLAST_S);
      c.smokeT = lerp(1.6, 0.3, heat);
      const a = random() * Math.PI * 2, r = 4.5 * random();
      emit('smokeColumn', c.x + Math.cos(a) * r, c.y + 3, c.z + Math.sin(a) * r, 1, 1.4 + heat);
      if (heat > 0.35) {
        emit('fire', c.x + Math.cos(a) * r, c.y + 1.2 + 3 * random(), c.z + Math.sin(a) * r, 3, 1.2 + 1.6 * heat);
        emit('ember', c.x, c.y + 3, c.z, 3, 1.4);
      }
    }
    return true;
  }

  const same = (a, x, z) => Math.abs(a.x - x) < 1 && Math.abs(a.z - z) < 1;

  const handlers = {
    outpost([, id, line, side, hp01, x, y, z]) {
      if (![hp01, x, y, z].every(Number.isFinite)) return;
      const key = String(id), tomb = tombs.get(key);
      if (tomb && tomb.until > clock && same(tomb, x, z)) return;
      const hp = clamp(hp01, 0, 1);
      let view = views.get(key);
      if (view && (!same(view, x, z) || Math.abs(view.y - y) >= 1)) { removeView(view); view = null; }
      if (!view) {
        if (views.size >= CAPS.outposts) {
          let oldest = null;
          for (const v of views.values()) if (!oldest || v.last < oldest.last) oldest = v;
          removeView(oldest);
        }
        view = createView(key, x, y, z);
        view.hp = view.shown = hp;
        view.uniforms.opDamage.value = 1 - hp;
        views.set(key, view);
      } else if (hp < view.hp - 0.004) {
        hit(view, view.hp, hp);
      }
      view.hp = hp;
      view.line = line;
      view.side = side;
      view.last = clock;
      view.fade = 0;
    },
    outpost_down([, id, x, y, z]) {
      if (![x, y, z].every(Number.isFinite)) return;
      const key = String(id), tomb = tombs.get(key);
      if (tomb && tomb.until > clock && same(tomb, x, z)) return;
      tombs.set(key, { x, y, z, at: clock, until: clock + TOMB_S });
      const view = views.get(key) ?? null;
      views.delete(key);
      startCollapse(key, x, y, z, view);
    },
  };

  function updateMarkers() {
    entries.length = 0;
    const state = ctx.state, camera = ctx.camera;
    const over = state?.phase === 'victory' || state?.phase === 'defeat';
    if (camera && !over && ctx.root?.visible !== false) {
      for (const v of views.values()) {
        if (v.fade) continue;
        entries.push({ key: v.key, x: v.x, y: v.y + MARK_Y, z: v.z, hp: v.shown, side: v.side,
          dim: Number.isFinite(state?.front) && v.line !== state.front, down: false, fade: 1,
          d: eyeDistance(v.x, v.y, v.z) });
      }
      entries.sort((a, b) => (a.dim - b.dim) || (a.d - b.d));
      if (entries.length > CAPS.markers) entries.length = CAPS.markers;
      for (const [key, tomb] of tombs) {
        const age = clock - tomb.at;
        if (age < MARK_DOWN_S && entries.length < CAPS.markers + CAPS.collapses && !views.has(key)) {
          entries.push({ key, x: tomb.x, y: tomb.y + MARK_Y, z: tomb.z, down: true, fade: Math.min(1, (MARK_DOWN_S - age) * 2) });
        }
      }
    }
    if (!markers) {
      if (!entries.length) return;
      const doc = ctx.document ?? globalThis.document;
      if (!doc?.body) return;
      markers = createMarkers(doc);
    }
    const canvas = ctx.renderer?.domElement;
    markers.update(entries, camera, canvas?.clientWidth || globalThis.innerWidth || 1280, canvas?.clientHeight || globalThis.innerHeight || 720);
  }

  return {
    /** Diagnostics and tests. */
    outposts: views,
    collapses,
    get markers() { return markers; },
    update(dt) {
      clock += dt;
      for (const view of views.values()) updateView(view, dt);
      for (let i = collapses.length - 1; i >= 0; i--) {
        if (!updateCollapse(collapses[i], dt)) endCollapse(collapses.splice(i, 1)[0]);
      }
      for (const [key, tomb] of tombs) if (tomb.until <= clock) tombs.delete(key);
      updateMarkers();
    },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    dispose() {
      for (const view of [...views.values()]) removeView(view);
      for (const c of collapses.splice(0)) endCollapse(c);
      tombs.clear();
      markers?.dispose();
      markers = null;
      shadows?.removeCasterRoot(group);
      group.parent?.remove(group);
      if (!assets) return;
      assets.texture.dispose();
      for (const geometry of Object.values(assets.geometry)) geometry.dispose();
      assets = null;
    },
  };
}
