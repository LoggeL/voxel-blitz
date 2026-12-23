// The RIVET operator is ~88 rigid meshes in a dozen materials, hung on joints
// that only ever move whole. This draws a body as one mesh per material: every
// avatar shares one vertex buffer whose vertices name their joint, and the
// joints' matrices go to the shader in a small texture, written once in a frame
// that draws the body. Materials stay the avatar's own, so team colour, skins,
// hit flash and fades work as before. The source meshes leave the scene graph
// while their batch draws; release() puts them back for whoever needs them
// (a skin change, the bounds of a dying body's parts).

import * as THREE from '../vendor/three.module.js';
import { castsShadow, isCoarseShadowPart } from '../engine/dynamic-shadows.js';
import { farRivetGeometry, nearRivetGeometry } from '../engine/rivet-detail.js';
import { FOREARM, UPPER_ARM } from './operator-model.js';

// three blends four bones per vertex. A rigid part has one, and nothing else in
// the game is skinned, so the chunks read just that one, already in mesh space.
THREE.ShaderChunk.skinbase_vertex = `#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
#endif`;
THREE.ShaderChunk.skinnormal_vertex = `#ifdef USE_SKINNING
	objectNormal = mat3( boneMatX ) * objectNormal;
#endif`;
THREE.ShaderChunk.skinning_vertex = `#ifdef USE_SKINNING
	transformed = ( boneMatX * vec4( transformed, 1.0 ) ).xyz;
#endif`;

const LAYOUT = Object.freeze([['position', 3, Float32Array, 0], ['normal', 3, Float32Array, 0],
  ['uv', 2, Float32Array, 0], ['color', 4, Uint8Array, 1]]);
const GETTERS = ['getX', 'getY', 'getZ', 'getW'];
/** Holds a standing, crouching or lying body with its reach, in avatar space. */
const BODY_SPHERE = Object.freeze({ y: 0.9, z: 0.15, radius: 2 });

// Page-owned, like the part geometries they are made of: every avatar of the
// same model (and the same split into materials) draws the same buffers.
const bodyAttributes = new Map(), bodyGeometries = new Map();

let sharedDepth = null;
/** One depth material for all bodies: three's own would switch programs between a skinned and a plain caster. */
const depthMaterial = () => (sharedDepth ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));

const batchable = object => object.isMesh && object.visible && object.geometry.userData.pageOwned === true
  && !object.isInstancedMesh && !Array.isArray(object.material) && object.children.length === 0
  && object.geometry.groups.length === 0 && object.renderOrder === 0 && object.layers.mask === 1;
const identity = new THREE.Matrix4(), rest = new THREE.Matrix4(), normalRest = new THREE.Matrix3();
const vertex = new THREE.Vector3();

/** The joints below `avatar.group` in parent-first order, each with the meshes that move with it. */
function collectJoints(avatar) {
  const joints = [], entries = [];
  // Only the body's own joints: whatever hangs in a hand is not part of it.
  const own = new Set([avatar.pack, avatar.pouches, avatar.lElbow, avatar.rElbow, avatar.lHand, avatar.rHand,
    ...Object.values(avatar.lLeg.userData.joints || {}), ...Object.values(avatar.rLeg.userData.joints || {})]);
  const visit = (node, parent) => {
    const slot = joints.length;
    // A reaching arm stretches its sleeve along the bone: the next joint's distance says how far.
    const reach = node === avatar.lArm || node === avatar.rArm ? UPPER_ARM : node === avatar.lElbow || node === avatar.rElbow ? FOREARM : 0;
    const next = node === avatar.lArm ? avatar.lElbow : node === avatar.rArm ? avatar.rElbow
      : node === avatar.lElbow ? avatar.lHand : node === avatar.rElbow ? avatar.rHand : null;
    joints.push({ node, parent, next, reach, matrix: new THREE.Matrix4(), shown: true });
    const before = entries.length;
    // Parts before joints: putting parts back changes the order of children, and the order names the shared buffers.
    for (const child of node.children) {
      if (batchable(child)) entries.push({ mesh: child, geometry: nearRivetGeometry(child.geometry), node, slot, silhouette: isCoarseShadowPart(child) });
    }
    for (const child of node.children) if (own.has(child)) visit(child, slot);
    if (entries.length === before) joints.length = slot;
  };
  for (const part of [avatar.torso, avatar.hips, avatar.head, avatar.lLeg, avatar.rLeg, avatar.lArm, avatar.rArm]) visit(part, -1);
  return { joints, entries };
}

/** All parts' vertices in one set of attributes, each in its joint's frame and tagged with the joint's slot. */
function attributesOf(entries) {
  const key = entries.map(entry => `${entry.geometry.id}:${entry.slot}`).join();
  const known = bodyAttributes.get(key);
  if (known) return known;
  const starts = [];
  let count = 0;
  for (const { geometry } of entries) { starts.push(count); count += geometry.attributes.position.count; }
  const attributes = Object.fromEntries(LAYOUT.map(([name, size, Type, normalized]) =>
    [name, new THREE.BufferAttribute(new Type(count * size), size, !!normalized)]));
  const slots = new Uint8Array(count * 4);
  entries.forEach(({ mesh, geometry, slot }, i) => {
    const start = starts[i], vertices = geometry.attributes.position.count;
    for (const [name, size, Type] of LAYOUT) {
      const from = geometry.attributes[name], to = attributes[name];
      if (from && from.array instanceof Type && from.itemSize === size && !from.isInterleavedBufferAttribute) to.array.set(from.array, start * size);
      else for (let v = 0; v < vertices; v++) for (let k = 0; k < size; k++) {
        to.setComponent(start + v, k, from && k < from.itemSize ? from[GETTERS[k]](v) : 1);
      }
    }
    for (let v = 0; v < vertices; v++) slots[(start + v) * 4] = slot;
    rest.compose(mesh.userData.restY === undefined ? mesh.position : vertex.copy(mesh.position).setY(mesh.userData.restY), mesh.quaternion,
      mesh.userData.restScaleY === undefined ? mesh.scale : mesh.scale.clone().setY(mesh.userData.restScaleY));
    if (rest.equals(identity)) return;
    normalRest.getNormalMatrix(rest);
    for (let v = start; v < start + vertices; v++) {
      vertex.fromBufferAttribute(attributes.position, v).applyMatrix4(rest).toArray(attributes.position.array, v * 3);
      vertex.fromBufferAttribute(attributes.normal, v).applyMatrix3(normalRest).normalize().toArray(attributes.normal.array, v * 3);
    }
  });
  attributes.skinIndex = new THREE.BufferAttribute(slots, 4);
  const result = { key, attributes, starts };
  bodyAttributes.set(key, result);
  return result;
}

/** One geometry per material over the shared vertices; `casts` also carries every joint's silhouette part, for the shadow. */
function geometriesOf(entries, groups, caster, distant) {
  const { key, attributes, starts } = attributesOf(entries);
  const known = bodyGeometries.get(`${key}|${groups.map(group => group.join('.')).join()}|${caster}|${distant}`);
  if (known) return known;
  const vertices = attributes.position.count;
  const push = (out, i) => {
    const near = entries[i].geometry, geometry = (distant && farRivetGeometry(near)) || near;
    if (!geometry.attributes.position) return;    // a fitting too small to be seen from afar
    const index = geometry.index?.array, start = starts[i];
    if (index) for (let k = 0; k < index.length; k++) out.push(index[k] + start);
    else for (let k = 0; k < geometry.attributes.position.count; k++) out.push(k + start);
  };
  const result = groups.map((group, g) => {
    const list = [];
    for (const i of group) push(list, i);
    const drawn = list.length;
    if (g === caster) entries.forEach((entry, i) => { if (entry.silhouette) push(list, i); });
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(new THREE.BufferAttribute(new (vertices > 65535 ? Uint32Array : Uint16Array)(list), 1));
    geometry.setDrawRange(0, drawn);
    geometry.userData.pageOwned = true;
    geometry.userData.bodyBatch = { drawn, silhouette: list.length - drawn };
    return geometry;
  });
  bodyGeometries.set(`${key}|${groups.map(group => group.join('.')).join()}|${caster}|${distant}`, result);
  return result;
}

/** The joints' matrices in the batch's frame, as three expects a skeleton. */
class JointPalette {
  constructor(joints, root) {
    this.joints = joints;
    this.root = root;
    this.data = new Float32Array(joints.length * 16);
    this.boneTexture = new THREE.DataTexture(this.data, joints.length * 4, 1, THREE.RGBAFormat, THREE.FloatType);
  }

  /** Called by the renderer, once in a frame that draws the body and after the scene's matrices. */
  update() {
    const { joints, data } = this, origin = this.root.position;
    for (let i = 0, at = 0; i < joints.length; i++, at += 16) {
      const joint = joints[i], above = joint.parent < 0 ? null : joints[joint.parent];
      joint.shown = joint.node.visible && (above === null || above.shown);
      if (!joint.shown) { data.fill(0, at, at + 16); continue; }
      if (above) joint.matrix.multiplyMatrices(above.matrix, joint.node.matrix);
      else joint.matrix.copy(joint.node.matrix);
      const e = joint.matrix.elements;
      for (let k = 0; k < 16; k++) data[at + k] = e[k];
      data[at + 12] -= origin.x; data[at + 13] -= origin.y; data[at + 14] -= origin.z;
      if (joint.next !== null) {
        const stretch = -joint.next.position.y / joint.reach;
        data[at + 4] *= stretch; data[at + 5] *= stretch; data[at + 6] *= stretch;
      }
    }
    this.boneTexture.needsUpdate = true;
  }
}

/** A plain Mesh that takes three's skinning path. */
class BodyMesh extends THREE.Mesh {
  constructor(geometry, material, palette, sphere) {
    super(geometry, material);
    this.isSkinnedMesh = true;
    this.skeleton = palette;
    this.boundingSphere = sphere;
    this.name = 'operator-body';
    this.matrixAutoUpdate = false;
    this.customDepthMaterial = depthMaterial();
  }

  raycast() {}

  /** The shadow draw takes the silhouette parts of the whole body instead of this material's own. */
  onBeforeShadow(renderer, object, camera, shadowCamera, geometry) {
    const { drawn, silhouette } = geometry.userData.bodyBatch;
    geometry.setDrawRange(drawn, silhouette);
  }

  onAfterShadow(renderer, object, camera, shadowCamera, geometry) {
    geometry.setDrawRange(0, geometry.userData.bodyBatch.drawn);
  }
}

export class BodyBatch {
  /** The avatar's batch, drawing already, or null when its body is not the shared model. */
  static for(avatar) {
    const batch = new BodyBatch(avatar);
    return batch.attach() ? batch : null;
  }

  constructor(avatar) {
    this.avatar = avatar;
    this.attached = false;
    this.entries = [];
    this.meshes = [];
    this.palette = null;
    this.sphere = new THREE.Sphere();
    this.root = new THREE.Group();
    this.root.name = 'operator-body-batch';
    this.stand();
  }

  /** Swap the parts for the batch. False when there is nothing to batch. */
  attach() {
    if (this.attached) return true;
    const { avatar, root } = this;
    const { joints, entries } = collectJoints(avatar);
    if (entries.length < 2) return false;
    const materials = [...new Set(entries.map(entry => entry.mesh.material))];
    const groups = materials.map(material => entries.flatMap((entry, i) => (entry.mesh.material === material ? [i] : [])));
    // Whichever casting material covers the most joints also draws the body's shadow.
    const weight = group => (castsShadow(entries[group[0]].mesh) ? group.reduce((sum, i) => sum + (entries[i].silhouette ? 1 : 0), 0) : -1);
    const caster = groups.reduce((best, group, i) => (weight(group) > weight(groups[best]) ? i : best), 0);
    const near = geometriesOf(entries, groups, caster, false), far = geometriesOf(entries, groups, caster, true);
    this.palette?.boneTexture.dispose();
    this.palette = new JointPalette(joints, root);
    this.entries = entries;
    this.meshes = materials.map((material, i) => {
      const source = entries[groups[i][0]].mesh, mesh = new BodyMesh(near[i], material, this.palette, this.sphere);
      mesh.castShadow = i === caster && source.castShadow;
      mesh.receiveShadow = source.receiveShadow;
      mesh.userData.vbShadowPart = i === caster;
      mesh.userData.noShadow = i !== caster;
      mesh.userData.detail = [near[i], far[i]];
      return mesh;
    });
    root.add(...this.meshes);
    for (const { mesh } of entries) mesh.removeFromParent();
    avatar.group.add(root);
    this.attached = true;
    this.setDistant(avatar.distantDetail === true);
    return true;
  }

  /** Put the parts back where they were. */
  release() {
    if (!this.attached) return;
    this.attached = false;
    this.root.removeFromParent();
    this.root.clear();
    this.meshes = [];
    for (const { mesh, node } of this.entries) node.add(mesh);
    this.entries = [];
  }

  setDistant(distant) {
    for (const mesh of this.meshes) {
      mesh.geometry = mesh.userData.detail[distant ? 1 : 0];
      mesh.visible = mesh.geometry.userData.bodyBatch.drawn > 0;
    }
  }

  /** A living body moves with its group. */
  stand() {
    this.root.position.set(0, 0, 0);
    this.sphere.center.set(0, BODY_SPHERE.y, BODY_SPHERE.z);
    this.sphere.radius = BODY_SPHERE.radius;
  }

  /** A dead one lies in loose pieces in world space: stay with the torso and reach to the furthest piece. */
  follow() {
    const { avatar } = this, centre = avatar.torso.position;
    let reach = 0;
    for (const part of [avatar.head, avatar.hips, avatar.lLeg, avatar.rLeg, avatar.lArm, avatar.rArm]) reach = Math.max(reach, part.position.distanceTo(centre));
    this.root.position.copy(centre);
    this.sphere.center.set(0, 0, 0);
    this.sphere.radius = reach + 1.2;
  }

  dispose() {
    this.release();
    this.palette?.boneTexture.dispose();
    this.palette = null;
  }
}
