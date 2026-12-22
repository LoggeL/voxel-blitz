/**
 * Material and small helpers of the extra support calls (bell, freight, decoys, hornets). Their models are built with
 * the unit kit's rounded shapes (../units/kit.js); one lit program draws them all: `surf` carries roughness, metalness
 * and glow per vertex, and two clip planes let a train come out of a tunnel mouth that stands in an open field.
 */
import * as THREE from '../../vendor/three.module.js';
import { geo, merge } from '../units/kit.js';

export { geo, merge };

const _color = new THREE.Color();

/** `geometry` of the kit in another finish: hex, roughness, metalness, glow. */
export function tone(geometry, hex, rough = 0.6, metal = 0.2, glow = 0) {
  const n = geometry.getAttribute('position').count, color = geometry.getAttribute('color'), surf = geometry.getAttribute('surf');
  _color.set(hex);
  for (let i = 0; i < n; i++) { color.setXYZ(i, _color.r, _color.g, _color.b); surf.setXYZW(i, rough, metal, glow, 0); }
  return geometry;
}

const OPEN = () => new THREE.Vector4(0, 0, 0, 1);

/** A lit material for merged kit geometry. `material.userData.clip` = [Vector4, Vector4]: world half-spaces that are drawn. */
export function createFinish(options = {}) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, ...options });
  const clip = material.userData.clip = [OPEN(), OPEN()];
  material.onBeforeCompile = shader => {
    shader.uniforms.clipA = { value: clip[0] };
    shader.uniforms.clipB = { value: clip[1] };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec3 vSurf;\nvarying vec3 vClipAt;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vSurf = surf.xyz;
  vec4 clipAt = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    clipAt = instanceMatrix * clipAt;
  #endif
  vClipAt = ( modelMatrix * clipAt ).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 clipA;\nuniform vec4 clipB;\nvarying vec3 vSurf;\nvarying vec3 vClipAt;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if ( dot( clipA, vec4( vClipAt, 1.0 ) ) < 0.0 || dot( clipB, vec4( vClipAt, 1.0 ) ) < 0.0 ) discard;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vSurf.z;');
  };
  material.customProgramCacheKey = () => 'invasion-calls-v1';
  return material;
}

export function instanced(geometry, material, count, shadow = true) {
  const m = new THREE.InstancedMesh(geometry, material, count);
  m.frustumCulled = false;
  m.userData.noShadow = !shadow;
  return m;
}

/** Deterministic noise in 0..1 for things every client should see alike. */
export function hash(a, b = 0, c = 0) {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** 0 -> 1 with a springy overshoot. */
export const elastic = (t, bounce = 0.35) => (t <= 0 ? 0 : 1 - Math.exp(-6 * t) * Math.cos(t * 15) * (1 + bounce));
