import { DEFAULT_TRAITOR_PERCENT, TTT_TRAITOR_PERCENTS } from '../../../shared/ttt.js';
import { DEFAULT_INVASION_DIFFICULTY, INVASION_DIFFICULTIES, INVASION_DIFFICULTY_IDS, normalizeInvasionDifficulty } from '../../../shared/invasion/rules.js';
import { DUEL_KILL_LIMITS, DEFAULT_DUEL_KILL_LIMIT, DUEL_WEAPONS, MAP_IDS, MODE_IDS, MODE_RULES, isModeMapCompatible, mapForMode, titanfallScoreLimit } from '../../../shared/modes.js';
import { el, MAP_LABELS, MODE_LABELS, WEAPON_NAMES, loadPref, savePref } from './hud-support.js';
import { INVASION_BOTS_PREF, INVASION_DEFAULT_BOTS, INVASION_LABEL, INVASION_LOBBY, isInvasionLobby } from './menu-constants.js';
import {
  BREAKTHROUGH_RULES, CONQUEST_VARIANTS, DEFAULT_CONQUEST_VARIANT, KIT_IDS, KITS, TEAM_DISPLAY,
} from '../../../shared/conquest-contract.js';
import { BATTLEFIELD_INFO } from '../../../shared/world/battlefields.js';
import { conquestPlanFor } from '../../../shared/world/battlefield-plans.js';
import { MAX_BOTS, lobbyCapacity, modeAllowsBots } from '../../../shared/lobby-limits.js';

const CONQUEST_KITS = KIT_IDS.map(id => KITS[id].label.toLowerCase()).join(', ');
const COUNT_WORDS = Object.freeze({ 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven' });
const majorityWord = flags => {
  const n = Math.floor(flags / 2) + 1;
  return COUNT_WORDS[n] ?? String(n);
};
const CONQUEST_VARIANT_LABELS = Object.freeze({ conquest: 'Conquest · ticket bleed', breakthrough: 'Breakthrough · sectors' });
// Invasion is a Conquest variant on the wire and its own entry in the mode menu.
const INVASION_OPTION = INVASION_LOBBY.conquestVariant;
const MODE_OPTIONS = MODE_IDS.flatMap(id => (id === INVASION_LOBBY.gameMode ? [id, INVASION_OPTION] : [id]));
const MODE_OPTION_LABELS = Object.freeze({ ...MODE_LABELS, [INVASION_OPTION]: INVASION_LABEL });
const mapAllowed = (option, id) => (option === INVASION_OPTION ? id === INVASION_LOBBY.map
  : isModeMapCompatible(option, id) && !(option === 'conquest' && id === INVASION_LOBBY.map));
/** The battlefield's identity (Frontier, Redrock Canyon, Ironfjord) that leads the Conquest and Breakthrough hints. */
const battlefieldLead = map => (BATTLEFIELD_INFO[map] ? `${BATTLEFIELD_INFO[map].name}: ${BATTLEFIELD_INFO[map].tagline}. ` : '');
/** The one line that stays visible under the rules menu; the full hint sits behind MATCH DETAILS. */
const variantSummary = (variant, map) => {
  if (variant === 'breakthrough') {
    return `${TEAM_DISPLAY[BREAKTHROUGH_RULES.attackers]} attacks ${(BREAKTHROUGH_RULES.sectors[map] ?? BREAKTHROUGH_RULES.sectors.frontier).length} sectors in order.`;
  }
  const flags = conquestPlanFor(map).flags.length;
  return `${flags} flags. Hold ${majorityWord(flags)} or more to bleed enemy tickets.`;
};
/** The Conquest hint with the chosen battlefield's identity, dimensions and flag count. */
export const conquestHint = (map) => {
  const plan = conquestPlanFor(map);
  return battlefieldLead(map)
    + `${plan.dimensions.sx} × ${plan.dimensions.sz} battlefield · ${TEAM_DISPLAY.alpha} vs ${TEAM_DISPLAY.bravo} · `
    + `${plan.flags.length} flags · kits: ${CONQUEST_KITS}. `
    + 'Squads of four deploy on HQ, held flags, squadmates or vehicles. Drive jeeps and tanks, fly attack and transport helicopters and jets. '
    + `Hold ${majorityWord(plan.flags.length)} or more flags to bleed enemy tickets.`;
};
/** Lobby summary of Breakthrough, read from BREAKTHROUGH_RULES and the battlefield's plan and sector table. */
export const breakthroughHint = (map) => {
  const plan = conquestPlanFor(map);
  const sectors = BREAKTHROUGH_RULES.sectors[map] ?? BREAKTHROUGH_RULES.sectors.frontier;
  return battlefieldLead(map)
    + `Breakthrough on ${plan.dimensions.sx} × ${plan.dimensions.sz}: ${TEAM_DISPLAY[BREAKTHROUGH_RULES.attackers]} attacks, `
    + `${TEAM_DISPLAY[BREAKTHROUGH_RULES.attackers === 'alpha' ? 'bravo' : 'alpha']} defends ${sectors.length} sectors `
    + `(${sectors.map(s => s.join(' + ')).join(' → ')}). Attackers start with ${BREAKTHROUGH_RULES.tickets} tickets, `
    + `+${BREAKTHROUGH_RULES.refillPerSector} per sector taken; hold every flag of a sector to break through. Defenders fall back behind each lost sector. `
    + 'Same kits, squads and vehicles; the attackers bring more armour.';
};

/**
 * Map menu label: the map label without a trailing "W × H" size, which the
 * capacity line under the menu already shows. The closed menu is about 30
 * characters wide, and "FRONTIER · 768 × 768 · 16 PLAYERS" was cut off.
 */
export const mapOptionLabel = id => String(MAP_LABELS[id] || id).replace(/\s*·\s*\d+\s*×\s*\d+\s*$/, '');

/** Host controls edit the authoritative waiting room, never a draft lobby. */
export class LobbySettings {
  constructor(parent, onChange) {
    this.root = el('div', 'vb-lobby-settings', parent);
    this.controls = {};
    for (const [key, label, id] of [
      ['gameMode', 'GAME MODE', 'game-mode-select'],
      ['map', 'ARENA MAP', 'map-select'],
      ['bots', 'BOTS', 'bot-count'],
      ['duelKillLimit', '1V1 WIN CONDITION', 'duel-kill-limit'],
      ['traitorPercent', 'TRAITOR SHARE', 'traitor-percent'],
      ['conquestVariant', 'CONQUEST RULES', 'conquest-variant'],
      ['invasionDifficulty', 'DIFFICULTY', 'invasion-difficulty'],
    ]) {
      const field = el('div', 'vb-menu-field-group', this.root);
      field.setAttribute('data-field', key); // lobby layout places fields by key
      const caption = el('label', 'vb-label', field);
      caption.textContent = label;
      caption.htmlFor = id;
      const select = el('select', 'vb-select', field, id);
      this.controls[key] = select;
      select.addEventListener('change', () => {
        if (select.disabled) return;
        const option = this.controls.gameMode.value;
        const invasion = option === INVASION_OPTION;
        const gameMode = invasion ? INVASION_LOBBY.gameMode : option;
        if (key === 'gameMode') {
          this.syncMaps(option, this.controls.map.value);
          // Invasion opens with a squad of allies; the count stays selectable.
          if (invasion && !(Number(this.controls.bots.value) > 0)) {
            this.controls.bots.value = String(Math.round(Number(loadPref(INVASION_BOTS_PREF, INVASION_DEFAULT_BOTS)) || 0));
          }
        }
        const limit = lobbyCapacity(gameMode, this.controls.map.value);
        const settings = {
          gameMode,
          duelKillLimit: Number(this.controls.duelKillLimit.value),
          traitorPercent: Number(this.controls.traitorPercent.value),
          conquestVariant: invasion ? INVASION_OPTION : this.controls.conquestVariant.value,
          // Omitted outside Invasion: the room keeps what it has.
          ...(invasion ? { invasionDifficulty: this.controls.invasionDifficulty.value } : {}),
          map: this.controls.map.value,
          bots: !modeAllowsBots(gameMode) ? 0 : Math.max(0, Math.min(Number(this.controls.bots.value), limit - this.humanCount)),
        };
        if (invasion) savePref(INVASION_BOTS_PREF, settings.bots);
        // A rapid second map choice must use the already-trimmed bot request.
        this.controls.bots.value = String(settings.bots);
        savePref('vb-mode', settings.gameMode);
        savePref('vb-map', settings.map);
        savePref('vb-bots', settings.bots);
        onChange(settings);
      });
    }
    this.options(this.controls.gameMode, MODE_OPTIONS, MODE_OPTION_LABELS);
    this.options(this.controls.bots, Array.from({ length: MAX_BOTS + 1 }, (_, i) => String(i)), {});
    this.options(this.controls.duelKillLimit, DUEL_KILL_LIMITS.map(String),
      Object.fromEntries(DUEL_KILL_LIMITS.map(n => [n, `First to ${n} kills`])));
    this.controls.duelKillLimit.value = String(DEFAULT_DUEL_KILL_LIMIT);
    this.options(this.controls.traitorPercent, TTT_TRAITOR_PERCENTS.map(String),
      Object.fromEntries(TTT_TRAITOR_PERCENTS.map(n => [n, `${n}%`])));
    this.controls.traitorPercent.value = String(DEFAULT_TRAITOR_PERCENT);
    this.options(this.controls.conquestVariant, CONQUEST_VARIANTS.filter(id => id !== INVASION_OPTION), CONQUEST_VARIANT_LABELS);
    this.controls.conquestVariant.value = DEFAULT_CONQUEST_VARIANT;
    this.options(this.controls.invasionDifficulty, INVASION_DIFFICULTY_IDS,
      Object.fromEntries(INVASION_DIFFICULTY_IDS.map(id => [id, INVASION_DIFFICULTIES[id].name])));
    this.controls.invasionDifficulty.value = DEFAULT_INVASION_DIFFICULTY;
    this.traitorCount = el('div', 'vb-field-desc', this.controls.traitorPercent.parentNode, 'lobby-traitor-count');
    this.traitorCount.setAttribute('role', 'status');
    this.loadout = el('div', 'vb-field-desc', this.root, 'lobby-weapon-set');
    this.capacity = el('div', 'vb-map-capacity', this.root, 'lobby-map-capacity');
    this.capacity.setAttribute('role', 'status');
    this.humanCount = 1;
    this.hint = el('div', 'vb-field-desc', this.root);
    this.brief = el('details', 'vb-lobby-brief', this.root);
    el('summary', '', this.brief).textContent = 'MATCH DETAILS';
    this.briefText = el('p', 'vb-field-desc', this.brief);
  }

  options(select, values, labels) {
    select.innerHTML = '';
    for (const value of values) {
      const option = el('option', '', select);
      option.value = value;
      option.textContent = labels[value] || value;
    }
  }

  /** `option` is a mode-menu value: a mode id, or Invasion. */
  syncMaps(option, preferred) {
    const mode = option === INVASION_OPTION ? INVASION_LOBBY.gameMode : option;
    const maps = MAP_IDS.filter((id) => mapAllowed(option, id));
    const options = this.controls.map.options;
    // Ping/readiness updates must leave the native map menu intact.
    if (options.length !== maps.length || maps.some((id, index) => options[index].value !== id)) {
      this.options(this.controls.map, maps, MAP_LABELS);
    }
    const chosen = mapForMode(mode, preferred);
    this.controls.map.value = maps.includes(chosen) ? chosen : maps[0];
    for (const option of this.controls.map.options) {
      const limit = lobbyCapacity(mode, option.value);
      option.textContent = `${mapOptionLabel(option.value)} · ${limit} PLAYERS`;
      option.disabled = this.humanCount > limit;
    }
  }

  update(state, isHost) {
    const invasion = isInvasionLobby(state.gameMode, state.map, state.conquestVariant);
    const option = invasion ? INVASION_OPTION : state.gameMode;
    this.humanCount = state.members?.filter(member => !member.bot).length || 1;
    this.controls.duelKillLimit.value = String(state.duelKillLimit ?? DEFAULT_DUEL_KILL_LIMIT);
    this.controls.duelKillLimit.parentNode.hidden = state.gameMode !== 'duel';
    this.controls.traitorPercent.value = String(state.traitorPercent ?? DEFAULT_TRAITOR_PERCENT);
    this.controls.traitorPercent.parentNode.hidden = state.gameMode !== 'ttt';
    this.controls.conquestVariant.value = CONQUEST_VARIANTS.includes(state.conquestVariant) && state.conquestVariant !== INVASION_OPTION
      ? state.conquestVariant : DEFAULT_CONQUEST_VARIANT;
    this.controls.conquestVariant.parentNode.hidden = state.gameMode !== 'conquest' || invasion;
    this.controls.invasionDifficulty.value = normalizeInvasionDifficulty(state.invasionDifficulty);
    this.controls.invasionDifficulty.parentNode.hidden = !invasion;
    const botsLabel = this.controls.bots.parentNode.children?.[0];
    if (botsLabel) botsLabel.textContent = invasion ? 'ALLIED BOTS' : 'BOTS';
    this.traitorCount.textContent = `${state.traitorCount ?? 0} TRAITORS / ${state.members?.length || 0} PLAYERS (including bots). Rounded down, at least one per side. Roles after ${Math.round(MODE_RULES.ttt.prepMs / 1000)} seconds.`;
    this.controls.gameMode.value = option;
    this.syncMaps(option, state.map);
    this.controls.bots.value = String(modeAllowsBots(state.gameMode) ? state.bots : 0);
    const limit = lobbyCapacity(state.gameMode, state.map);
    for (const option of this.controls.bots.options) {
      option.disabled = Number(option.value) > limit - this.humanCount;
      option.hidden = option.disabled;
    }
    for (const [key, select] of Object.entries(this.controls)) {
      select.disabled = !isHost || state.phase !== 'waiting' || (key === 'bots' && !modeAllowsBots(state.gameMode));
    }
    this.loadout.textContent = state.gameMode === 'duel'
      ? `BASE 1V1 WEAPON SET: ${DUEL_WEAPONS.map(id => WEAPON_NAMES[id] || id).join(' · ')}. No throwables.` : '';
    this.capacity.textContent = `${state.members?.length || 0} / ${limit} SLOTS · ${MAP_LABELS[state.map] || state.map}`;
    const variant = this.controls.conquestVariant.value;
    this.brief.hidden = state.gameMode !== 'conquest' || invasion;
    this.briefText.textContent = this.brief.hidden ? ''
      : variant === 'breakthrough' ? breakthroughHint(state.map) : conquestHint(state.map);
    this.hint.textContent = invasion
      ? 'Everyone defends together: build between waves, hold five lines against the Iron Choir. Allied bots man your side.'
      : state.gameMode === 'conquest'
      ? variantSummary(variant, state.map) : state.gameMode === 'titanfall'
      ? `Attrition, MILITIA vs IMC: pilots wallrun, call titans from orbit and rodeo enemy titans. First to ${titanfallScoreLimit(1)}-${titanfallScoreLimit(8)} points (scales with team size), up to 8 v 8.` : state.gameMode === 'bastion'
      ? `1–4 players defend ${MAP_LABELS[state.map] || state.map} stage by stage: build, hold, fall back, extract. No friendly bots.` : state.gameMode === 'duel'
      ? 'Share the invite link. Two players, no bots. Both players must be ready.' : isHost
      ? 'Smaller maps reduce bots. Joining friends replace bots when full. Changes reset readiness.'
      : 'The host can change settings while everyone joins.';
  }
}
