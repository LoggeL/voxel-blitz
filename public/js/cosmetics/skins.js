import { normalizeCosmeticLoadout } from '../../../shared/career.js';
import { SkinLayer } from './skin-layer.js';
import { refreshAvatarMaterialLists } from '../avatar/avatar.js';
import * as overdrive from './skins/rifle-overdrive.js';
import * as highNoon from './skins/revolver-high-noon.js';
import * as foundry from './skins/minigun-foundry.js';
import * as salvager from './skins/salvager.js';
import * as revenant from './skins/revenant.js';
import { PICKAXE_SKINS } from './skins/pickaxe-tiers.js';

const WEAPON_SKINS = { 'rifle-overdrive': overdrive, 'revolver-high-noon': highNoon, 'minigun-foundry': foundry, ...PICKAXE_SKINS };
const CHARACTER_SKINS = { salvager, revenant };

export function applyGunCosmetics(model, weapon, value) {
  const loadout = normalizeCosmeticLoadout(value);
  const id = loadout.weaponSkins[weapon] || 'standard';
  if (model._skinId !== id) {
    model._skinLayer?.clear();
    model._skinLayer = new SkinLayer();
    WEAPON_SKINS[id]?.apply(model, model._skinLayer);
    model._skinId = id;
    model.root.userData.skin = id;
  }
  const character = loadout.characterSkin;
  if (model._gloveId !== character) {
    model._gloveLayer?.clear();
    model._gloveLayer = new SkinLayer();
    const palette = CHARACTER_SKINS[character]?.palette;
    if (palette) for (const name of ['hand_l', 'hand_r']) {
      const hand = model.root.getObjectByName(name);
      if (hand) model._gloveLayer.tint(hand, { [0x22252a]: palette.glove, [0x15171a]: palette.armor, [0xb09a72]: palette.cuff }, { includeHands: true });
    }
    model._gloveId = character;
  }
}

export function clearGunCosmetics(model) {
  model._skinLayer?.clear(); model._gloveLayer?.clear();
  model._skinLayer = model._gloveLayer = null;
}

export function applyAvatarCosmetics(avatar, value) {
  const loadout = normalizeCosmeticLoadout(value);
  avatar.weaponModel?.setCosmetics(loadout);
  if (avatar._skinId === loadout.characterSkin) return;
  avatar.bodyBatch?.release();    // the layer paints the parts; the roster batches them again
  avatar._skinLayer?.clear();
  avatar._skinLayer = new SkinLayer();
  CHARACTER_SKINS[loadout.characterSkin]?.apply(avatar, avatar._skinLayer);
  avatar._skinId = loadout.characterSkin;
  avatar.group.userData.skin = loadout.characterSkin;
  // All additions participate in normal death fade and hit feedback. Team cloth remains unchanged.
  refreshAvatarMaterialLists(avatar);
  for (const material of avatar.fadeMaterials) material.transparent = true;
}

export function applyBodyCosmetics(body, value) {
  if (!body) return;
  const id = normalizeCosmeticLoadout(value).characterSkin;
  if (body._skinId === id) return;
  const palette = CHARACTER_SKINS[id]?.palette;
  body._skinLayer?.clear();
  body._skinLayer = new SkinLayer();
  if (palette) body._skinLayer.tint(body.group, { [0x44515e]: palette.cloth, [0x202831]: palette.armor });
  body._skinId = id;
}
