import { WEAPONS, WEAPON_IDS } from '../../../shared/combatmath.js';
import { WEAPON_NAMES, WEAPON_CLASSES, DEPLOYABLE_ART, weaponImagePath } from '../ui/hud-support.js';
import { usesOwnedLoadout } from '../../../shared/modes.js';
import { KIT_DIGIT_ROLES, KIT_GADGET_LABELS, kitWeaponRole as kitRole, kitWeaponDigit } from '../../../shared/conquest-kits.js';
import { ICON_PATHS } from '../ui/conquest/icons.js';
import { bindingLabel } from '../keybindings.js';
import { titanWeaponRole, TITANFALL_DIGIT_ROLES } from '../../../shared/titan-contract.js';

/** Conquest kit wheel segment order: one role per segment, clockwise from the top. */
export const KIT_WHEEL_ROLES = Object.freeze(['primary', 'gadget', 'sidearm', 'melee']);
/** Titanfall kit wheel segment order (docs/titanfall.md §6.2): the AT weapon takes the gadget segment. */
export const TITANFALL_WHEEL_ROLES = Object.freeze(['primary', 'at', 'sidearm', 'melee']);

/**
 * Wheel categories outside the kit wheels, clockwise from the top. A roster too
 * long for one segment per weapon shares one segment per category. Every weapon
 * id belongs to exactly one (pinned by tools/contracts/weapon-wheel-contracts.mjs).
 */
export const WHEEL_GROUPS = Object.freeze([
  ['rifle', 'RIFLES', ['rifle', 'doppler']],
  ['close', 'CLOSE', ['smg', 'shotgun']],
  ['precision', 'PRECISION', ['sniper', 'lance', 'kraber', 'chargerifle']],
  ['heavy', 'HEAVY', ['lmg', 'minigun', 'flamethrower']],
  ['launcher', 'LAUNCHERS', ['rocket', 'mgl', 'glaive', 'stinger', 'archer']],
  ['special', 'SPECIAL', ['longarc', 'bubble', 'selvedge', 'thunderbolt']],
  ['sidearm', 'SIDEARM', ['revolver']],
  ['melee', 'MELEE', ['knife']],
].map(([group, label, ids]) => Object.freeze({ group, label, ids: Object.freeze(ids) })));

/** Category fields of a wheel entry; `order` is the place clockwise around the wheel. */
const WHEEL_PLACE = new Map(WHEEL_GROUPS.flatMap(({ group, label, ids }, at) =>
  ids.map((id, index) => [id, { group, groupLabel: label, order: at * 100 + index }])));

/** Kit-relative slot binding that equips `id` in Conquest (`slot1` primary … `slot4` melee). */
function kitSlotAction(id) {
  const index = kitWeaponDigit(id);
  return index >= 0 ? `slot${index + 1}` : null;
}

/** Kit-relative digit of the gadget role (slot key 3): a deployable gadget answers to it too. */
const GADGET_DIGIT = KIT_DIGIT_ROLES.indexOf('gadget');

/** Wheel art for a deployable gadget: its slot art (DEPLOYABLE_ART), else its Conquest glyph (public/js/ui/conquest/icons.js) as an SVG image. */
function deployableIcon(id) {
  if (DEPLOYABLE_ART[id]) return DEPLOYABLE_ART[id];
  const path = ICON_PATHS[id];
  return path ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#f2f4f5" d="${path}"/></svg>`)}` : '';
}

/**
 * Wheel entry for a deployable gadget (the Support's M-81 MORTAR): no weapon
 * slot; picking it asks to place the deployable (`onDeployable`), like slot key 3.
 */
function deployableEntry(id) {
  const label = KIT_GADGET_LABELS[id];
  return {
    id,
    name: label?.name || id.toUpperCase(),
    cls: label?.hint || '',
    icon: deployableIcon(id),
    key: bindingLabel(`slot${GADGET_DIGIT + 1}`),
    // The mortar is placed; the FPV drone is launched (and, flying, its link cut).
    ammo: id === 'fpv' ? 'LAUNCH' : 'PLACE',
    owned: true,
    current: false,
    slot: null,
    deployable: id,
    role: `GADGET · ${label?.role || id.toUpperCase()}`,
  };
}

/**
 * Wheel entry for a carried weapon: HUD names, art and live ammunition. `dry` is
 * an unloaded weapon, `empty` one with nothing left to load either.
 */
function weaponEntry(context, id, mode) {
  const melee = WEAPONS[id].mode === 'melee';
  const ammo = melee ? null : context.weapon?.ammoOf(id);
  const infinite = mode === 'gungame';
  const mag = ammo?.mag || 0;
  const reserve = ammo?.reserve || 0;
  // The RIPTIDE carries no reserve and builds its discs back: dry, never spent.
  const refills = !!WEAPONS[id].glaive;
  const slot = WEAPON_IDS.indexOf(id);
  return {
    id,
    name: WEAPON_NAMES[id] || id.toUpperCase(),
    cls: WEAPON_CLASSES[id] || '',
    icon: weaponImagePath(id),
    ammo: melee ? '∞' : `${mag} / ${infinite ? '∞' : reserve}`,
    dry: !melee && mag <= 0,
    empty: !melee && !refills && mag <= 0 && !infinite && reserve <= 0,
    owned: true,
    current: context.weapon?.slot === slot,
    slot,
  };
}

/** Coordinates wheel input, ownership, and HUD presentation for one live session. */
export class WeaponWheelController {
  /**
   * `onDeployable(id)` places a deployable gadget picked on the Conquest kit wheel
   * (the `mortar` intent); `getContext().deployable` names the one the kit carries.
   */
  constructor({ input, hud, getContext, forceOpen = false, onDeployable = null }) {
    this.input = input;
    this.hud = hud;
    this.getContext = getContext;
    this.onDeployable = typeof onDeployable === 'function' ? onDeployable : null;
    this.forceOpen = forceOpen;
    this.open = false;
    this._entriesSig = '';
    /** The list last handed to the overlay: its picks are indices into this one. */
    this._shown = [];
  }

  /**
   * Wheel entries for what can be drawn right now, in weapon-slot order. In
   * inventory-based modes with a server owned list that is the list (plus the
   * TTT knife); elsewhere the free roster. `key` is the global slot key.
   */
  entries() {
    const context = this.getContext();
    const mode = context.match?.mode;
    const authoritative = Array.isArray(context.self?.owned) && usesOwnedLoadout(mode);
    if (authoritative && mode === 'conquest') return this.kitEntries(context);
    if (authoritative && mode === 'titanfall') return this.kitEntries(context, 'titanfall');
    // Kit-only gadgets (the STINGER) only appear when the authoritative kit owns them.
    const usable = WEAPON_IDS.filter(id => (authoritative
      ? context.self.owned.includes(id) || (mode === 'ttt' && id === 'knife')
      : !WEAPONS[id].gadgetOnly));
    return usable.map((id) => {
      const entry = weaponEntry(context, id, mode);
      return { ...entry, key: entry.slot < 10 ? bindingLabel(`slot${entry.slot + 1}`) : '', ...WHEEL_PLACE.get(id) };
    });
  }

  /**
   * Conquest wheel: only what the kit carries, straight from the snapshot's
   * authoritative `owned` list, one segment per role in KIT_WHEEL_ROLES order
   * (primary, gadget, sidearm, melee; a kit without a gadget gets three).
   * `key` is the kit-relative slot key that equips the weapon outside the wheel
   * (KIT_DIGIT_ROLES: 1 primary, 2 sidearm, 3 gadget, 4 melee). A deployable
   * gadget (`context.deployable`, the Support's MORTAR: no owned weapon) takes the
   * gadget segment; picking it places the deployable instead of drawing a weapon.
   */
  kitEntries(context = this.getContext(), mode = 'conquest') {
    const titanfall = mode === 'titanfall';
    const roleOf = titanfall ? titanWeaponRole : kitRole;
    const owned = context.self.owned.filter(id => Object.hasOwn(WEAPONS, id) && WEAPON_IDS.includes(id));
    const ordered = (titanfall ? TITANFALL_WHEEL_ROLES : KIT_WHEEL_ROLES).flatMap(role => owned.filter(id => roleOf(id) === role));
    const deployable = !titanfall && typeof context.deployable === 'string' && !ordered.some(id => roleOf(id) === 'gadget')
      ? deployableEntry(context.deployable) : null;
    const entries = ordered.map((id) => {
      const role = roleOf(id);
      const digit = titanfall ? TITANFALL_DIGIT_ROLES.indexOf(role) : -1;
      const action = titanfall ? (digit >= 0 ? `slot${digit + 1}` : null) : kitSlotAction(id);
      const gadgetRole = role === 'gadget' ? KIT_GADGET_LABELS[id]?.role : null;
      return {
        ...weaponEntry(context, id, 'conquest'),
        key: action ? bindingLabel(action) : '',
        role: gadgetRole ? `${role.toUpperCase()} · ${gadgetRole}` : role === 'at' ? 'AT' : role.toUpperCase(),
      };
    });
    // The gadget segment sits right after the primary (KIT_WHEEL_ROLES order).
    if (deployable) {
      const at = entries.findIndex(entry => kitRole(entry.id) !== 'primary');
      entries.splice(at < 0 ? entries.length : at, 0, deployable);
    }
    return entries;
  }

  /**
   * Entry index a slot key pressed while the wheel is open selects: the weapon
   * of that global slot, or on the kit wheel the entry that kit-relative key
   * equips outside it (1 primary, 2 sidearm, 3 gadget, 4 melee). -1 when
   * nothing carried answers the key.
   */
  directIndex(digitSlot, entries = this.entries()) {
    if (!entries.some(entry => entry.role)) return entries.findIndex(entry => entry.slot === digitSlot);
    if (this.getContext()?.match?.mode === 'titanfall') {
      return entries.findIndex(entry => TITANFALL_DIGIT_ROLES.indexOf(titanWeaponRole(entry.id)) === digitSlot);
    }
    return entries.findIndex(entry => (entry.deployable ? GADGET_DIGIT : kitWeaponDigit(entry.id)) === digitSlot);
  }

  /**
   * Open the radial wheel: freezes aim in the input seam and shows the overlay.
   * Unlocked pointers hover directly; locked mouse movement steers a virtual cursor.
   */
  openWheel() {
    const context = this.getContext();
    if (!context.weapon || this.open) return false;
    const entries = this.entries();
    // Nothing carried: there is no wheel to hold the aim for.
    if (!entries.length) return false;
    this.open = true;
    this._shown = entries;
    this.input.setWeaponWheelOpen(true);
    this.hud.setWeaponWheelState({
      open: true,
      entries,
      pointerInteractive: true,
      canMovePointer: () => !this.input.isWeaponWheelClosing(),
    });
    this._entriesSig = '';
    return true;
  }

  /**
   * Close the wheel. A non-null `slot` equips through forceWeapon, which re-checks
   * the authoritative owned list; cancel paths pass null and switch nothing.
   */
  close(slot = null) {
    const context = this.getContext();
    if (!this.open) return false;
    this.open = false;
    this.input.setWeaponWheelOpen(false);
    this.hud.setWeaponWheelState({ open: false });
    if (slot !== null && context.weapon) {
      context.weapon.forceWeapon(slot, { mode: context.match?.mode, owned: context.self?.owned });
    }
    return true;
  }

  /**
   * Confirm a wheel pick by entry index (digit, gamepad confirm, touch/pointer
   * release); the entry's `slot` is what gets equipped. The index counts in the
   * list on screen, so a weapon gained or lost since the last frame cannot shift
   * the pick onto a neighbour. An already-current weapon, one no longer carried,
   * or an index without an entry, just closes.
   */
  commit(index) {
    const context = this.getContext();
    if (!this.open) return;
    const picked = this._shown[index];
    const entry = picked && this.entries().find(candidate => candidate.id === picked.id);
    if (entry?.deployable) {
      this.close();
      this.onDeployable?.(entry.deployable);
      return;
    }
    if (!entry?.owned || entry.current || entry.slot === context.weapon?.slot) {
      this.close();
    } else {
      this.close(entry.slot);
    }
  }

  /**
   * Per-frame wheel pump: ?ui=wheel debug force-open, open/close validation against
   * the live gameplay state, highlight streaming, and cancel/release edge handling.
   */
  sync() {
    const context = this.getContext();
    const forced = this.forceOpen && !!context.weapon;
    if (forced && !this.open) this.openWheel();
    const openable = context.enabled && context.alive &&
      context.self?.state === 'alive' && context.spectating !== true &&
      !this.hud.isBuyMenuOpen() && !this.hud.settingsOpen &&
      // Titanfall: no infantry wheel while seated in a titan (§6.2).
      !(context.match?.mode === 'titanfall' && context.self?.vehicleId != null);
    if (this.open && ((!forced && !openable) || this.input.isWeaponWheelOpen?.() === false)) {
      this.close();
      return;
    }
    if (this.input.takeWheelCancelRequest()) {
      if (!this.close()) this.input.setWeaponWheelOpen(false);
      return;
    }
    if (!this.open) {
      if (!this.input.takeWheelOpenRequest() || (!forced && !openable)) return;
      if (!this.openWheel()) return;
    }
    const direct = this.input.takeWheelDirectSlot();
    if (direct !== null) {
      this.commit(this.directIndex(direct, this._shown));
      return;
    }
    const steps = this.input.takeWheelSteps();
    if (steps) this.hud.setWeaponWheelState({ step: steps });
    const vector = this.input.takeWheelVector(this.hud.weaponWheelRadius());
    if (vector.x || vector.y) {
      this.hud.setWeaponWheelState({ dx: vector.x, dy: vector.y });
      if (!this.open) return; // Crossing the outer ring can commit synchronously.
    }
    if (this.input.takeWheelRelease()) {
      const highlighted = this.hud.weaponWheelHighlight();
      if (highlighted >= 0) this.commit(highlighted);
      else this.close();
      return;
    }
    const entries = this.entries();
    const sig = entries.map((entry) =>
      `${entry.id}|${entry.name}|${entry.ammo}|${entry.key}|${entry.owned ? 1 : 0}|${entry.current ? 1 : 0}`).join(';');
    if (sig !== this._entriesSig) {
      this._entriesSig = sig;
      this._shown = entries;
      this.hud.setWeaponWheelState({ entries });
    }
  }

  reset() {
    this.open = false;
    this._entriesSig = '';
    this._shown = [];
    this.input.setWeaponWheelOpen(false);
    this.hud.setWeaponWheelState({ open: false });
  }
}

/**
 * Session side of the grenade pouch radial. Input owns the pouch state (hover,
 * confirm, wheel exclusivity); this closes it when gameplay can no longer use it
 * and routes the overlay's touch picks back into the input seam. The HUD paints
 * it from setState's grenadePouch* fields.
 */
export class GrenadePouchSessionController {
  constructor({ input, hud, getContext }) {
    this.input = input;
    this.hud = hud;
    this.getContext = getContext;
  }

  get open() { return !!this.input.isGrenadePouchOpen?.(); }

  /** Touch: a tapped stocked slot readies it; a tap outside closes without a change. */
  setup() {
    this.hud.setupGrenadePouch?.({
      onPick: (slot) => this.pick(slot),
      onCancel: () => this.input.setGrenadePouchOpen?.(false),
    });
  }

  pick(slot) {
    if (!this.open) return false;
    this.input.setGrenadePouchHover(slot);
    return this.input.setGrenadePouchOpen(false, { confirm: true });
  }

  /** Per frame: the pouch never outlives death, spectating, menus or disabled gameplay. */
  sync() {
    if (!this.open) return;
    const context = this.getContext();
    const usable = context.enabled && context.alive && context.self?.state === 'alive' &&
      context.spectating !== true && !this.hud.isBuyMenuOpen() && !this.hud.settingsOpen;
    if (!usable) this.input.setGrenadePouchOpen(false);
  }

  reset() {
    this.input.setGrenadePouchOpen?.(false);
    this.hud.setGrenadePouchState?.({ open: false });
  }
}
