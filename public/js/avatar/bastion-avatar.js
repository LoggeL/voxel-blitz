import * as THREE from '../vendor/three.module.js';
import { BASTION_ENEMIES } from '../../../shared/bastion.js';
import { SkinLayer } from '../cosmetics/skin-layer.js';
import { createVehicleMaterial } from '../vehicles/voxel-model/material.js';
import { refreshAvatarMaterialLists } from './avatar.js';
import { ARMOR_JOINTS, ARMOR_REPLACES, armorKit } from './bastion-armor.js';

// Role armour rides on the standard combat body inside its hit volumes; the
// whole body is scaled by `bodyScale` (group scale), which is exactly how
// shared/player-hitboxes.js scales the damage zones.
const SIGNAL = Object.freeze({ charging: 0xff5500, cooldown: 0x174052, breach: 0xffc400, slam: 0xff2a2a, strike: 0xff3d00 });
/** Plate darkening at zero health: the role colour keeps its hue. The vehicle
 *  scorch shader is not used here; its blotches are metres wide and would char
 *  whole joint-sized plates at the first hit. */
const MAX_GRIME = 0.4;

function armorMaterial(layer, name) {
  // The shared vehicle paint program: per-enemy flash, fade and scorch.
  const material = createVehicleMaterial({ name });
  material.transparent = true;
  layer.materials.add(material);
  return material;
}

/** Hang one role's cached plates on the operator joints; returns the breakable meshes. */
function dressArmor(av, layer, role, materials) {
  const kit = armorKit(role);
  const broken = [];
  if (!kit) return broken;
  for (const [layerName, joints] of Object.entries(kit)) {
    for (const [joint, geometry] of Object.entries(joints)) {
      const mesh = new THREE.Mesh(geometry, layerName === 'signal' ? materials.signal : materials.armor);
      mesh.name = `bastion_${role}_${joint}_${layerName}`;
      // The body casts the silhouette already; plates add no shadow draws.
      mesh.userData.noShadow = true;
      layer.group(ARMOR_JOINTS[joint](av), `bastion_${joint}`).add(mesh);
      if (layerName === 'broken') broken.push(mesh);
    }
  }
  return broken;
}

/** `{ role: { suit, dark, scale, build(avatar, layer, materials) } }`; materials = { armor, signal }. */
export const ENEMY_LOOKS = Object.freeze(Object.fromEntries(Object.entries(BASTION_ENEMIES)
  .filter(([, profile]) => !profile.vehicle)
  .map(([role, profile]) => [role, Object.freeze({
    suit: profile.look?.suit ?? 0x9d73cc, dark: profile.look?.dark ?? 0x252c36, scale: profile.scale ?? 1,
    build: (av, layer, materials) => dressArmor(av, layer, role, materials),
  })])));

/** Build every role's cached plates up front (loading screen, not first spawn). */
export function prebuildBastionArmor() {
  for (const role of Object.keys(ENEMY_LOOKS)) armorKit(role);
}

/** Show the stock backpack and chest pouches again (role changes and non-Bastion rows). */
function restoreGear(av) {
  if (av.pack) av.pack.visible = true;
  if (av.pouches) av.pouches.visible = true;
}

/** Role equipment preserves the standard combat body and its hit volumes. */
export function updateBastionAvatar(avatar, remote) {
  const role = remote.npcRole;
  const look = ENEMY_LOOKS[role];
  if (!look || avatar.vehicle) return;
  if (avatar.bastionRole !== role) {
    avatar._roleLayer?.clear();
    restoreGear(avatar);
    avatar.bastionRole = role;
    avatar.suitMaterial.color.setHex(look.suit); avatar.darkMaterial.color.setHex(look.dark);
    const layer = avatar._roleLayer = new SkinLayer();
    const materials = { armor: armorMaterial(layer, 'bastion-armor'), signal: armorMaterial(layer, 'bastion-armor-signal') };
    avatar.bastionSignal = materials.signal;
    avatar.bastionArmor = { material: materials.armor, broken: look.build(avatar, layer, materials), shade: 1, shed: false };
    const replaces = ARMOR_REPLACES[role];
    if (replaces?.pack && avatar.pack) avatar.pack.visible = false;
    if (replaces?.pouches && avatar.pouches) avatar.pouches.visible = false;
    refreshAvatarMaterialLists(avatar);
  }
  const scale = Number.isFinite(remote.npcScale) && remote.npcScale > 0 ? remote.npcScale : look.scale ?? 1;
  avatar.bodyScale = scale;
  applyBastionDamage(avatar, remote);
  applyBastionSignal(avatar, remote);
}

/** Grime follows lost health; the loose plates shear off once the armour pool is spent. */
function applyBastionDamage(avatar, remote) {
  const state = avatar.bastionArmor;
  const profile = BASTION_ENEMIES[remote.npcRole];
  if (!state || !profile) return;
  const frac = Number.isFinite(remote.hp) ? Math.max(0, Math.min(1, remote.hp / profile.hp)) : 1;
  const shade = 1 - Math.round((1 - frac) * MAX_GRIME * 20) / 20;
  if (shade !== state.shade) { state.shade = shade; state.material.color.setScalar(shade); }
  const shed = profile.armor > 0 && Number.isFinite(remote.armor) && remote.armor <= 0;
  if (shed !== state.shed) {
    state.shed = shed;
    for (const mesh of state.broken) mesh.visible = !shed;
  }
}

/** Attack tell on the signal material; the roster re-applies it after the hit flash. */
export function applyBastionSignal(avatar, remote) {
  avatar.bastionSignal?.emissive.setHex(SIGNAL[remote.npcAttack] ?? 0x000000);
}
