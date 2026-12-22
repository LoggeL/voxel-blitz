/**
 * Armour as a force field. A boss or siege unit's weak point that is shut (`requires` parts still stand, or the
 * unit is outside the zone's `states`) wears a pulsing red-orange shell over its hit zone, so "why does this
 * do nothing" has a visible answer. When the last required part goes, or the window opens, the shell flickers
 * and bursts; when a window shuts again it fades back in. The rule is the server's (units/system.js damage),
 * read from the presented parts mask and state: nothing here decides damage.
 *
 * One cheap shader sphere per closed zone (a handful at most, one boss at a time), drawn additively on the
 * shared transparent pass; no new render target and no per-frame allocation.
 */

const MAX_FIELDS = 10;
const RANGE = 260;
const FADE_IN = 2.2;          // strength per second while a zone is shut
const FLARE_S = 0.5;          // flicker and burst when it opens
const FORCE_FIELD_ARMOR = 'siege';

const VERTEX = `
varying vec3 vNormal;
varying vec3 vEye;
varying vec2 vUv;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vNormal = normalize( normalMatrix * normal );
  vEye = normalize( -mv.xyz );
  vUv = uv;
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = `
uniform float uTime;
uniform float uStrength;
uniform float uFlare;
varying vec3 vNormal;
varying vec3 vEye;
varying vec2 vUv;
void main() {
  float rim = pow( 1.0 - abs( dot( normalize( vNormal ), normalize( vEye ) ) ), 2.2 );
  // Offset rows of cells: the plates of a shield.
  vec2 g = vUv * vec2( 16.0, 8.0 );
  g.x += step( 1.0, mod( floor( g.y ), 2.0 ) ) * 0.5;
  vec2 f = abs( fract( g ) - 0.5 );
  float seam = smoothstep( 0.4, 0.5, max( f.x, f.y ) );
  float pulse = 0.7 + 0.3 * sin( uTime * 3.2 + vUv.y * 11.0 + vUv.x * 6.0 );
  float a = ( 0.09 + rim * 0.5 + seam * 0.28 ) * pulse * uStrength;
  vec3 color = mix( vec3( 1.0, 0.24, 0.08 ), vec3( 1.0, 0.7, 0.35 ), clamp( uFlare, 0.0, 1.0 ) );
  gl_FragColor = vec4( color * ( 1.0 + uFlare ), min( a * ( 1.0 + uFlare * 2.0 ), 1.0 ) );
}`;

const zonesOf = new WeakMap();

/** The shut-able weak zones of a def that get a field: boss and siege units only. */
export function gatedZones(def) {
  let list = zonesOf.get(def);
  if (list) return list;
  list = [];
  if (def.boss || def.armor === FORCE_FIELD_ARMOR) {
    for (const zone of def.zones || []) if (zone.weak && (zone.requires || zone.states)) list.push(zone);
  }
  zonesOf.set(def, list);
  return list;
}

/** The server's rule for a closed weak zone (units/system.js damage): outside its states, or a required part still on. */
export function fieldClosed(zone, state, lost) {
  return !!((zone.states && !zone.states.includes(state)) || (zone.requires && !zone.requires.every(lost)));
}

export function create(ctx) {
  const THREE = ctx.THREE;
  const group = new THREE.Group();
  group.name = 'invasion-forcefields';
  ctx.root?.add(group);
  const geometry = new THREE.SphereGeometry(1, 28, 16);
  const fields = new Map();   // `${unit}:${zone}` -> { mesh, strength, flare, closed, touched }
  let time = 0;
  let unitFor = null, spare = null;
  // One closure for every zone of the unit being looked at.
  const lost = id => {
    const bit = unitFor.type.zoneBits.get(id);
    return bit !== undefined && ((unitFor.parts >> bit) & 1) === 1;
  };

  function make() {
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uStrength: { value: 0 }, uFlare: { value: 0 } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, fog: false, toneMapped: false,
      // Additive light that leaves the target's alpha alone (see fx/defences.js GLOW).
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.userData.noShadow = true;
    group.add(mesh);
    return { mesh, strength: 0, flare: 0, closed: true, touched: true };
  }

  function drop(key, field) {
    group.remove(field.mesh);
    field.mesh.material.dispose();
    fields.delete(key);
  }

  function place(field, unit, zone) {
    const c = Math.cos(unit.yaw), s = Math.sin(unit.yaw), size = unit.scale || 1;
    const x = (zone.min[0] + zone.max[0]) / 2 * size, y = (zone.min[1] + zone.max[1]) / 2 * size, z = (zone.min[2] + zone.max[2]) / 2 * size;
    const mesh = field.mesh;
    mesh.position.set(unit.x + x * c + z * s, unit.y + y, unit.z - x * s + z * c);
    mesh.rotation.y = unit.yaw;
    // An ellipsoid a little wider than the box it covers.
    mesh.scale.set(
      (zone.max[0] - zone.min[0]) * 0.65 * size + 0.1, (zone.max[1] - zone.min[1]) * 0.65 * size + 0.1,
      (zone.max[2] - zone.min[2]) * 0.65 * size + 0.1);
  }

  function burst(field) {
    const fx = ctx.fx, p = field.mesh.position, size = Math.max(field.mesh.scale.x, field.mesh.scale.y, field.mesh.scale.z);
    fx?.sparks(p.x, p.y, p.z, Math.round(16 + 6 * Math.min(4, size)), { color: 0xff6a2a, speed: 6 + size * 2, size: 1.3, life: 0.55 });
    fx?.emit('ember', [p.x, p.y, p.z], { count: Math.round(4 + 2 * Math.min(4, size)), scale: 0.7 });
  }

  return {
    update(dt) {
      const units = ctx.units, eye = ctx.camera?.position;
      if (!units) return;
      const step = Math.min(0.1, Math.max(0, dt || 0));
      time = (time + step) % 3600;
      for (const field of fields.values()) field.touched = false;
      for (const unit of units.units.values()) {
        if (!unit.present || !unit.visible || !unit.type) continue;
        const zones = gatedZones(unit.def);
        if (!zones.length) continue;
        if (eye && (unit.x - eye.x) ** 2 + (unit.z - eye.z) ** 2 > RANGE * RANGE) continue;
        unitFor = unit;
        for (let k = 0; k < zones.length; k++) {
          const zone = zones[k], key = `${unit.n}:${k}`;
          let field = fields.get(key);
          const closed = fieldClosed(zone, unit.state, lost);
          if (!field) {
            // Shut when first seen: the shell fades in. Open: nothing to show.
            if (!closed || fields.size >= MAX_FIELDS) continue;
            field = make();
            fields.set(key, field);
          }
          field.touched = true;
          if (closed !== field.closed) {
            field.closed = closed;
            if (!closed) { field.flare = FLARE_S; place(field, unit, zone); burst(field); }
          }
          if (field.closed) field.strength = Math.min(1, field.strength + FADE_IN * step);
          else field.flare = Math.max(0, field.flare - step);
          if (field.closed || field.flare > 0) place(field, unit, zone);
        }
      }
      for (const [key, field] of fields) {
        // The unit is gone, hidden or no longer a candidate, or the opening has played out.
        if (!field.touched || (!field.closed && field.flare <= 0)) { drop(key, field); continue; }
        const u = field.mesh.material.uniforms, k = field.closed ? 0 : field.flare / FLARE_S;
        u.uTime.value = time;
        // Opening: a hard flicker that dies with the flare.
        u.uStrength.value = field.closed ? field.strength : k * (0.35 + 0.9 * Math.random());
        u.uFlare.value = field.closed ? 0 : k;
        field.mesh.visible = true;
      }
    },
    // Kept until dispose: with the last shield its program would go, and the next one compile it again.
    warm(target) { spare = make(); target.add(spare.mesh); },
    dispose() {
      for (const [key, field] of fields) drop(key, field);
      spare?.mesh.material.dispose();
      geometry.dispose();
      group.parent?.remove(group);
    },
  };
}
