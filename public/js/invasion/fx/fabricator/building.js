/**
 * What a fabricator looks like: the brass and ceramic superstructure on the voxel kiln, its material, its glow and
 * the beacon that shows from the front line where to push. Geometry is built once and shared by every site;
 * `wreck.js` cuts the same parts into the ruin.
 */
import * as THREE from '../../../vendor/three.module.js';
import { patchCharacterMaterial } from '../../../engine/character-light.js';
import { geo, merge } from '../../units/kit.js';

/** The crown's plinth sits on the kiln's upper course. */
const CROWN_DROP = 1;
export const HALO_Y = 16.6, BEAM_Y = 17.4, BEAM_H = 230;
export const AMBER = new THREE.Color(0xff9a1e), HOT = new THREE.Color(0xff4a08), WHITE_HOT = new THREE.Color(0xffd9a0), VIOLET = new THREE.Color(0x9a4dff);

/** The corner towers, in the order of the server's `corner` (fabricator/wreck.js). */
export const CORNERS = [[5.1, 5.1], [-5.1, 5.1], [-5.1, -5.1], [5.1, -5.1]];
/** Organ pipes on the roof, open to the players' side: [x, top, z, height]. */
export const PIPES = Array.from({ length: 9 }, (_, i) => {
  const a = -1.15 + i * (2.3 / 8), h = 3 + 4.6 * Math.cos(a * 1.2);
  return [Math.cos(a) * 3.85, 8.7 - CROWN_DROP + h, Math.sin(a) * 3.85, h];
});
/** Where sparks, smoke and fire come out: the vents of the four faces. */
export const VENTS = [];
for (let k = 0; k < 4; k++) {
  const c = Math.round(Math.cos(k * Math.PI / 2)), s = Math.round(Math.sin(k * Math.PI / 2));
  for (const h of [2, 3.4, 5.2]) VENTS.push([-3.95 * s, h, -3.95 * c]);
}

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

export function createAssets() {
  const beam = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
  beam.translate(0, 0.5, 0);
  const faces = facesGeometry(), pylon = pylonGeometry(), crown = crownGeometry();
  // While it stands, walls, crown and towers are one draw; openBuilding() takes them apart for the collapse.
  const towers = CORNERS.map(([x, z]) => pylon.clone().translate(x, 0, z)), shell = merge([faces, crown, towers]);
  for (const g of towers) g.dispose();
  return {
    texture: glowTexture(),
    geometry: {
      faces, pylon, crown, shell, halo: haloGeometry(),
      core: new THREE.IcosahedronGeometry(0.95, 2), beam,
      disc: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      ring: new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2),
    },
  };
}

/** Lit ceramic, brass and steel from the kit's baked attributes, plus soot and a hit flash. */
export function createMaterial() {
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

/** The meshes and materials of one standing fabricator, added to `group`. */
export function createBuilding(assets, group, key, x, y, z) {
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
  const shell = solid(g.shell);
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
  return { key, x, y, z, root, detail, shell, faces: null, crown: null, pylons: null, halo, core, glow, disc, beam,
    material, uniforms, coreMat, glowMat, discMat, beamMat };
}

/** The shell in its parts, which can fall one by one. */
export function openBuilding(assets, view) {
  if (view.faces) return;
  const g = assets.geometry;
  const part = (geometry, x = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, view.material);
    mesh.position.set(x, 0, z);
    mesh.castShadow = mesh.receiveShadow = true;
    view.detail.add(mesh);
    return mesh;
  };
  view.detail.remove(view.shell);
  view.faces = part(g.faces);
  view.crown = part(g.crown);
  view.pylons = CORNERS.map(([x, z]) => part(g.pylon, x, z));
}

export function releaseBuilding(view) {
  view.root.parent?.remove(view.root);
  for (const m of [view.material, view.coreMat, view.glowMat, view.discMat, view.beamMat]) m.dispose();
}
