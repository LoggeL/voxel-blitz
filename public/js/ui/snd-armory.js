// The S&D armory's damage figures and weapon inspector. Desktop buys on the tile and the
// inspector explains it; on touch a row only selects and the inspector's button confirms.
// Every number comes from the shared weapon rules the server resolves hits with.
import { reloadPlan } from '../../../shared/combatmath.js';
import { combatDamage } from '../../../shared/combat-balance.js';
import { POWERUP_RULES } from '../../../shared/powerups.js';
import { WEAPON_PRICES } from '../../../shared/modes.js';
import { QUARRY_RULES } from '../../../shared/quarry-rules.js';
import { el, WEAPON_NAMES, WEAPON_CLASSES, QUARRY_BLOCK_DAMAGE, weaponCardDamage, weaponImagePath } from './hud-support.js';

const FULL_HEALTH = POWERUP_RULES.maxHealth;
const shown = (value) => Number(combatDamage(value).toFixed(1));
const money = (value) => `$${Number(value).toLocaleString()}`;
/** True for weapons whose listed damage needs a held trigger (the VOLTLANCE). */
const needsCharge = (def) => !!def.charge && def.charge.minDamageMult < 1;
const healthShare = (perShot) => Math.min(1, perShot / FULL_HEALTH);

/** The inspector's label/value rows for one weapon. */
export function armoryStatRows(def) {
  const melee = def.mode === 'melee';
  const quarry = def.projectile === 'quarry';
  const damage = weaponCardDamage(def).text;
  const rows = [];
  if (quarry) rows.push(['PULSE DMG', damage], ['BLOCK DMG', QUARRY_BLOCK_DAMAGE]);
  else if (def.glaive) rows.push(['DAMAGE', `${shown(def.glaive.outDamage)} OUT · ${shown(def.glaive.backDamage)} BACK`]);
  else if (def.doublet) rows.push(['DAMAGE', `${damage} ROUNDS`]);
  else if (def.pellets > 1) rows.push(['DAMAGE', `${damage} PELLETS`]);
  else rows.push(['DAMAGE', damage]);
  if (melee) rows.push(['BACKSTAB', `×${def.melee.backstabMult}`]);
  else if (quarry) rows.push(['HEADSHOT', `BLOCK ×${def.headMult}`]);
  else rows.push(['HEADSHOT', def.headMult > 1 ? `×${def.headMult}` : '—']);
  // A one-round tube or cell is paced by its reload; its rpm cap would only mislead.
  if (def.magSize !== 1) rows.push(['FIRE RATE', `${def.rpm} RPM`]);

  if (melee) rows.push(['AMMO', '—']);
  else if (def.glaive) rows.push(['AMMO', `${def.magSize} RETURNING DISCS`]);
  else if (def.spareRounds != null) rows.push(['AMMO', `${def.magSize} + ${def.spareRounds} SHELLS`]);
  else if (quarry) rows.push(['AMMO', `${def.magSize} CELLS + ${def.spareMags} PACKS`]);
  else rows.push(['AMMO', `${def.magSize} + ${def.spareMags} MAGS`]);
  if (!melee && !def.glaive) rows.push(['RELOAD', `${reloadPlan(def, 0).seconds.toFixed(1)} s`]);

  if (melee) rows.push(['REACH', `${def.melee.reach} m`]);
  else if (quarry) rows.push(['GRAB', `${QUARRY_RULES.range} m · ${def.charge.ms / 1000} s`]);
  else if ((!def.projectile || def.projectile === 'bolt') && def.damage[0] !== def.damage[1]) {
    // damageAtDistance: close damage up to falloffStart, linear down to the far value.
    const far = `${shown(def.damage[1])}${def.doublet ? ' per round' : def.pellets > 1 ? ' per pellet' : ''}`;
    rows.push(['FULL DAMAGE', `up to ${def.falloffStart ?? 20} m`]);
    rows.push(['FAR DAMAGE', `${far} from ${def.damage[2]} m`]);
  }
  if (needsCharge(def)) rows.push(['FULL CHARGE', `${def.charge.ms / 1000} s`]);
  return rows;
}

/** What one close-range trigger pull does to an unarmored, full-health body. */
export function armoryKillLine(def) {
  // Afterburn, variable payloads and returning discs make a plain hit count misleading.
  if (def.flame) return 'SETS TARGETS ON FIRE';
  if (def.projectile === 'quarry') return 'AIM AT COVER · RELEASE TO THROW';
  if (def.glaive) return 'DISCS HIT ON THE WAY OUT AND BACK';
  const { perShot } = weaponCardDamage(def);
  const hits = Math.ceil(FULL_HEALTH / perShot - 1e-9);
  const unit = def.doublet ? 'BURST' : def.mode === 'melee' ? 'SWING' : def.projectile ? 'HIT' : def.pellets > 1 ? 'BLAST' : 'BODY HIT';
  const note = needsCharge(def) ? ' (FULL CHARGE)' : def.pellets > 1 && !def.doublet ? ' (ALL PELLETS)'
    : ['rocket', 'bubble'].includes(def.projectile) ? ' (DIRECT)' : '';
  return `${hits} ${unit}${hits === 1 ? '' : 'S'} TO KILL${note}`;
}

/** Damage figure and health-share meter inside an armory tile. */
export function buildDamageMeter(parent, def) {
  const { text, perShot } = weaponCardDamage(def);
  const row = el('div', 'vb-buy-dmg', parent);
  el('span', 'vb-buy-dmg-val', row).textContent = `${def.projectile === 'quarry' ? 'PULSE' : 'DMG'} ${text}`;
  const fill = el('i', '', el('span', 'vb-buy-dmg-bar', row));
  fill.style.transform = `scaleX(${healthShare(perShot).toFixed(3)})`;
}

export function buildArmoryInspector(parent) {
  const root = el('aside', 'vb-buy-inspector', parent, 'buy-inspector');
  const name = el('h3', 'vb-buy-insp-name', root);
  const cls = el('div', 'vb-buy-insp-class', root);
  const stage = el('div', 'vb-buy-insp-stage', root);
  const art = el('img', 'vb-buy-insp-art vb-weapon-art', stage);
  // Every mode builds this armory; only an opened one should fetch the picture.
  art.loading = 'lazy';
  art.alt = '';
  art.draggable = false;
  const stats = el('dl', 'vb-buy-insp-stats', root);
  const health = el('div', 'vb-buy-insp-health', root);
  const kill = el('span', 'vb-buy-insp-kill', health);
  const fill = el('i', '', el('span', 'vb-buy-dmg-bar', health));
  const status = el('div', 'vb-buy-insp-status', root, 'buy-inspector-status');
  // Touch only: the one control that spends money. Disabled until painted for touch, so
  // the desktop dialog's Tab cycle never stops on a hidden button.
  const confirm = el('button', 'vb-buy-insp-confirm', root, 'buy-confirm');
  confirm.type = 'button';
  confirm.disabled = true;
  const confirmAction = el('strong', '', confirm);
  const confirmDetail = el('span', '', confirm);
  return { root, name, cls, art, stats, kill, fill, status, confirm, confirmAction, confirmDetail, weapon: null };
}

/**
 * The touch confirm button for `weapon`. `armed` is only true between a row tap and its
 * order, so neither a stray tap after opening nor a second tap after buying spends
 * anything; `sent` reports the order just placed.
 */
export function armoryConfirmOffer(weapon, def, { credits, owned, alive, open, armed, sent }) {
  const price = WEAPON_PRICES[weapon] || 0;
  const cost = price ? money(price) : 'FREE';
  const has = owned.includes(weapon);
  const melee = def.mode === 'melee';
  const blocked = (tone, action, detail) => ({ enabled: false, tone, action, detail });
  if (!alive || !open) return blocked('locked', 'ARMORY LOCKED', alive ? 'BUY WINDOW CLOSED' : 'ELIMINATED');
  if (sent) return blocked('sent', 'ORDER SENT', WEAPON_NAMES[weapon] || def.name);
  if (!armed) return blocked('idle', 'TAP A WEAPON', 'THEN CONFIRM HERE');
  if (credits < price) {
    if (has && melee) return blocked('short', 'OWNED', 'NO AMMO TO REFILL');
    return blocked('short', `NEED ${money(price - credits)} MORE`, `${has ? 'REFILL ' : ''}${cost} · YOU HAVE ${money(credits)}`);
  }
  const left = `${money(credits - price)} LEFT`;
  if (has) return { enabled: true, tone: 'owned', action: `${melee ? 'EQUIP' : 'REFILL'} · ${cost}`, detail: `OWNED · ${left}` };
  return { enabled: true, tone: 'buy', action: `${price ? 'BUY' : 'TAKE'} · ${cost}`, detail: left };
}

/**
 * Paints the inspector for `weapon`. `state` is the armory's view of the
 * authoritative economy; `key` is the weapon's digit shortcut or null; `touch`
 * swaps the status line for the confirm button (`armed`, `sent`).
 */
export function paintArmoryInspector(view, weapon, def, { credits, owned, alive, open, key, touch, armed, sent }) {
  if (view.weapon !== weapon) {
    view.weapon = weapon;
    view.name.textContent = WEAPON_NAMES[weapon] || def.name;
    view.cls.textContent = WEAPON_CLASSES[weapon] || '';
    view.art.src = weaponImagePath(weapon);
    view.art.dataset.weaponId = weapon;
    view.stats.replaceChildren();
    for (const [label, value] of armoryStatRows(def)) {
      el('dt', '', view.stats).textContent = label;
      el('dd', '', view.stats).textContent = value;
    }
    view.kill.textContent = armoryKillLine(def);
    view.fill.style.transform = `scaleX(${healthShare(weaponCardDamage(def).perShot).toFixed(3)})`;
  }

  const price = WEAPON_PRICES[weapon] || 0;
  const has = owned.includes(weapon);
  // The server charges a repeat purchase in full; for the pickaxe it only equips it.
  const melee = def.mode === 'melee';
  const use = key == null ? 'CLICK' : `PRESS ${key} OR CLICK`;
  let tone = 'buy';
  let text = `${use} TO BUY · ${price ? money(price) : 'FREE'} · ${money(credits - price)} LEFT`;
  if (!alive || !open) {
    tone = 'locked';
    text = alive ? 'ARMORY LOCKED' : 'ELIMINATED · ARMORY LOCKED';
  } else if (credits < price) {
    tone = 'short';
    text = !has ? `NEED ${money(price - credits)} MORE`
      : melee ? 'OWNED · NO AMMO TO REFILL' : `OWNED · REFILL NEEDS ${money(price - credits)} MORE`;
  } else if (has) {
    tone = 'owned';
    text = `OWNED · ${use} TO ${melee ? 'EQUIP AGAIN' : 'REFILL AMMO'} · ${price ? money(price) : 'FREE'}`;
  }
  view.status.textContent = text;
  view.status.dataset.tone = tone;

  const offer = armoryConfirmOffer(weapon, def, { credits, owned, alive, open, armed, sent });
  view.confirm.disabled = !touch || !offer.enabled;
  view.confirm.dataset.tone = offer.tone;
  view.confirmAction.textContent = offer.action;
  view.confirmDetail.textContent = offer.detail;
}
