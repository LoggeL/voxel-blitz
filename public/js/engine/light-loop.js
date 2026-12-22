// Every lit material loops over all point lights of the scene (muzzle flashes, blasts, flares: a fixed count, so no
// shader recompiles when one lights up). Most are off most of the time, yet three's stock loop normalizes, takes
// powers and evaluates the material's reflection for each of them at every pixel. This patch skips a light that is
// off or out of reach; the picture is the same, because such a light adds exactly zero.

import * as THREE from '../vendor/three.module.js';

const LOOP_OPEN = `pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );`;
const LOOP_CLOSE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const INFO = 'void getPointLightInfo(';

/** Patch the shader chunks once, before any lit material compiles. */
export function installLightLoop(chunks = THREE.ShaderChunk) {
  if (chunks.lights_pars_begin.includes('pointLightReaches')) return true;
  const open = chunks.lights_fragment_begin.indexOf(LOOP_OPEN);
  const close = chunks.lights_fragment_begin.indexOf(LOOP_CLOSE, open);
  if (open < 0 || close < 0 || !chunks.lights_pars_begin.includes(INFO)) {
    console.warn('[vb] light loop patch does not fit this three.js; stock loop kept');
    return false;
  }
  const end = close + LOOP_CLOSE.length, body = chunks.lights_fragment_begin;
  chunks.lights_fragment_begin = `${body.slice(0, open)}pointLight = pointLights[ i ];
		if ( pointLightReaches( pointLight, geometryPosition ) ) {
		getPointLightInfo( pointLight, geometryPosition, directLight );${body.slice(open + LOOP_OPEN.length, end)}
		}${body.slice(end)}`;
  chunks.lights_pars_begin = chunks.lights_pars_begin.replace(INFO, `bool pointLightReaches( const in PointLight light, const in vec3 point ) {
		if ( light.color == vec3( 0.0 ) ) return false;
		vec3 away = light.position - point;
		return light.distance <= 0.0 || dot( away, away ) < light.distance * light.distance;
	}
	${INFO}`);
  return true;
}
