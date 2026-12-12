import { WEAPON_IDS } from './combatmath.js';

export const WEAPON_CAPTURE_STATES = Object.freeze([
  'pickaxe-lift', 'pickaxe-impact', 'mining-low', 'mining-high',
  'swap-stow', 'swap-draw', 'swap-ready', 'held', 'vaulting', 'scoped', 'firing',
  'quarry-loaded', 'quarry-scoped', 'quarry-flight', 'quarry-pulse', 'charge-low', 'charge-high',
  'reload-open', 'reload-eject', 'reload-load', 'reload-charge', 'reload-incoming',
  'reload-lift', 'reload-slide', 'reload-seated', 'lock-acquire', 'lock-ready', 'empty',
]);

// Reload stills only for actions with visible mechanism work. On the QV-6
// these are the catch unlocking, withdrawal, insertion and final lock.
const RELOAD_CAPTURE_WEAPONS = Object.freeze({
  revolver: ['reload-open', 'reload-eject', 'reload-load'],
  lmg: ['reload-open', 'reload-eject', 'reload-load', 'reload-charge'],
  rocket: ['reload-open', 'reload-load', 'reload-charge'],
  quarry: ['reload-open', 'reload-eject', 'reload-load', 'reload-charge'],
  stinger: ['reload-open', 'reload-eject', 'reload-load', 'reload-charge'],
  doppler: ['reload-eject', 'reload-load', 'reload-charge'],
});

function supports(weapon, state) {
  if (state.startsWith('pickaxe-') || state.startsWith('mining-')) return weapon === 'knife';
  if (state.startsWith('charge-')) return weapon === 'lance' || weapon === 'quarry';
  if (state.startsWith('quarry-')) return weapon === 'quarry';
  if (state.startsWith('lock-')) return weapon === 'stinger';
  if (state === 'empty') return weapon === 'stinger' || weapon === 'quarry';
  if (state.startsWith('reload-')) return RELOAD_CAPTURE_WEAPONS[weapon]?.includes(state);
  return true;
}

export const WEAPON_CAPTURE_SHOTS = Object.freeze(WEAPON_IDS.flatMap((weapon) =>
  WEAPON_CAPTURE_STATES.filter((state) => supports(weapon, state))
    .map((state) => Object.freeze({ weapon, state }))));

export function findWeaponCaptureShot(weapon, state) {
  return WEAPON_CAPTURE_SHOTS.find((entry) =>
    entry.weapon === weapon && entry.state === state) || null;
}
