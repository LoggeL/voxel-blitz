// Combat-only HUD feedback. The controller owns every timer, animation handle,
// pool, and transient combat value. Gameplay supplies stable DOM/state objects
// and the presentation callbacks needed by death transitions.

import {
  WEAPON_NAMES,
  THROWABLE_NAMES,
  GRENADE_HUD_ICONS,
  el,
  clamp01,
  resolveKey,
  weaponImagePath,
  isVehicleKillKey,
  DEPLOYABLE_KILL_ART,
} from './hud-support.js';
import { KILL_KEY_ICONS, svgIcon } from './conquest/icons.js';
import { TITAN_LABELS } from '../../../shared/titan-contract.js';
import { DamageNumberPool } from './damage-numbers.js';
import { BASTION_ENEMIES } from '../../../shared/bastion.js';
import { unitDisplayName, unitIcon } from '../invasion/unit-names.js';
import { DeathTreatment } from './death-treatment.js';
import { DamageDirectionIndicator } from './damage-direction.js';
import { displaySettings } from './display-settings.js';

const KILLFEED_MAX_ROWS = 5;
const KILLFEED_HOLD_MS = 4000;
const KILLFEED_REMOVE_MS = 320;
const HITMARK_MS = 210;
const KILLMARK_MS = 520;
/** Health damage in one hit that paints the heaviest screen blood. */
const WOUND_FULL_DAMAGE = 40;
/** Screen blood outlasts the pain flash: linear fade per second, shown at 1.4x so it holds first. */
const BLOOD_FADE_PER_S = 0.75;
const bloodOpacity = (value) => Math.min(1, value * 1.4);

const EMPTY = Object.freeze({});
const VEHICLE_TYPE_LABELS = Object.freeze({ jeep: 'JEEP', tank: 'TANK', gunship: 'GUNSHIP', helicopter: 'ATTACK HELI', transport: 'TRANSPORT', plane: 'JET', jeep_at: 'AT JEEP',
  aa: 'MOBILE AA', mortar: 'MORTAR', boat: 'PATROL BOAT', fpv: 'FPV DRONE', artillery: 'ROCKET TRUCK' });
const TITANFALL_MINION_ID = /^tfg\d+$/;
/**
 * Armour hit confirmations: yellow when the hit did damage, a white spark when the armour shrugged it off.
 * `part` and `block` are the Invasion unit marks for a breakable part and a shot that was blocked outright
 * (shared/invasion/hit-fx.js); only invasion-weakpoints.css draws them.
 */
const ARMOR_MARKS = Object.freeze({ armor: 'vb-armor-hit', spark: 'vb-armor-spark', part: 'vb-armor-part', block: 'vb-armor-block' });

function nowDefault() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function requestFrameDefault(callback) {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
  return setTimeout(() => callback(nowDefault()), 16);
}

function cancelFrameDefault(handle) {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
  else clearTimeout(handle);
}

/** Owns transient combat presentation across gameplay HUD rebuilds. */

/** Invasion support calls and defences: credited kills, no weapon slot art. */
export const INVASION_KILL_NAMES = Object.freeze({
  airstrike: 'AIRSTRIKE', orbital: 'ORBITAL LANCE', napalm: 'NAPALM RUN', emp: 'EMP STRIKE', sentry: 'SENTRY POD', bertha_shell: 'GRAND BERTHA',
  belldrop: 'BELL DROP', freight: 'FREIGHT 404', decoytank: 'DECOY REGIMENT', hornets: 'HORNETS',
  mines: 'MINES', mgturret: 'MG TURRET', atturret: 'AT TURRET', tesla: 'TESLA TOWER', flameturret: 'FLAME TURRET',
  mortarpit: 'MORTAR PIT', railgun: 'RAILGUN', tankRail: 'TANK RAILGUN',
  springplate: 'SPRING PLATE', thresher: 'THRESHER', wreckarm: 'WRECKING ARM', trebuchet: 'JUNK TREBUCHET',
  gunshipCannon: 'GUNSHIP 30MM', gunshipRocket: 'GUNSHIP ROCKETS', gunshipMissile: 'HELLFIRE',
  relicClapper: 'THE CLAPPER', relicOrgan: 'THE PIPE ORGAN', relicSaw: 'THE HALO SAW', relicCenser: 'THE COLLECTION',
});

/** Kills of what the soldiers built and left standing: they fight by the dozen and say nothing about who did what. */
const STANDING_GUNS = new Set(['sentry', 'mines', 'mgturret', 'atturret', 'tesla', 'flameturret', 'mortarpit', 'railgun', 'springplate', 'thresher', 'wreckarm', 'trebuchet']);

export class CombatHudController {
  constructor({ dom, matchDom, state, isBuilt, getHudRoot, closeBuyMenuDirect,
    resetScope, setReloadProgress, hideCrosshairForAds, updateCrosshairStress }) {
    this.dom = dom;
    this.matchDom = matchDom;
    this.st = state;
    this._isBuilt = isBuilt;
    this._getHudRoot = getHudRoot;
    this._closeBuyMenuDirect = closeBuyMenuDirect;
    this._resetScope = resetScope;
    this._setReloadProgress = setReloadProgress;
    this._hideCrosshairForAds = hideCrosshairForAds;
    this._updateCrosshairStress = updateCrosshairStress;

    this._now = nowDefault;
    this._random = Math.random;
    this._requestFrame = requestFrameDefault;
    this._cancelFrame = cancelFrameDefault;
    // Browser timer functions may require their global receiver. Wrappers keep
    // timer calls safe as ordinary methods in strict ES modules.
    this._setTimer = (callback, delay) => setTimeout(callback, delay);
    this._clearTimer = (handle) => clearTimeout(handle);

    this.names = new Map();
    this._killfeedRows = new Map();

    this._onPainFrame = () => this._stepPain();
    this._onHitmarkTimeout = () => this._finishHitmark();

    this.dead = false;
    this.flashV = 0;
    this.flashRAF = 0;
    this.painImpulse = 0;
    this.bloodV = 0;
    this.painDirectionSeed = 0;
    this.hmTimer = 0;
    this._hitmarkerNode = null;
    this._painLastAt = 0;
    this._disposed = false;

    this._damageNumbers = new DamageNumberPool({
      getLayer: () => this.dom.dmglayer,
      isBuilt: () => this._isBuilt(),
      isDisposed: () => this._disposed,
      now: () => this._now(),
      random: () => this._random(),
      requestFrame: (callback) => this._requestFrame(callback),
      cancelFrame: (handle) => this._cancelFrame(handle),
    });
    this._damageDirection = new DamageDirectionIndicator({
      getLayer: () => (this._isBuilt() ? this.dom.damageDir : null),
      now: () => this._now(),
      requestFrame: (callback) => this._requestFrame(callback),
      cancelFrame: (handle) => this._cancelFrame(handle),
      reducedMotion: () => displaySettings().reducedMotion,
    });
    this._deathTreatment = new DeathTreatment({
      getDom: () => this.dom,
      getHudRoot: () => this._getHudRoot(),
      isDead: () => this.dead,
      isDisposed: () => this._disposed,
      setTimer: (callback, delay) => this._setTimer(callback, delay),
      clearTimer: (handle) => this._clearTimer(handle),
    });
  }

  _stress() {
    if (!this._updateCrosshairStress) return;
    const s = this.st;
    this._updateCrosshairStress(
      s.panic,
      s.pain,
      !this.dead && s.alive !== false,
    );
  }

  /* ------------------------------------------------------------- events */

  setNames(players) {
    if (Array.isArray(players)) {
      for (const player of players) {
        if (player && player.id != null) {
          // Bastion NPC rows may omit a name; the shared profile names the role.
          this.names.set(String(player.id), String(player.name || BASTION_ENEMIES[player.npcRole]?.name || player.id));
        }
      }
    }
    return this.names;
  }

  nameFor(id) {
    const key = String(id);
    return this.names.get(key) ?? unitDisplayName(key) ?? (key.startsWith('struct-') ? 'SENTRY' : key);
  }

  killfeed(ev, selfId = null) {
    const kf = this.dom.kf;
    if (!kf || !ev || this._disposed) return;
    // Titanfall attrition minions (ids `tfg<n>`): minion-on-minion kills stay out of the feed.
    if (TITANFALL_MINION_ID.test(String(ev.killer)) && TITANFALL_MINION_ID.test(String(ev.victim))) return;

    // Invasion: machines fall by the hundred, and an own kill is counted under the crosshair. The feed is for the soldiers,
    // and for the big machines one of them brought down himself.
    if (ev.vtype && globalThis.document?.body?.dataset?.invasion && (!ev.vbig || !ev.killer || STANDING_GUNS.has(String(ev.w)))) return;

    const classes = ['kf-row'];
    if (ev.hs) classes.push('kf-hs');
    if (ev.ns) classes.push('kf-no-scope');
    // The own kills and deaths stand out in the short touch feed.
    if (selfId != null && String(ev.killer) === String(selfId)) classes.push('kf-own-kill');
    if (selfId != null && String(ev.victim) === String(selfId)) classes.push('kf-own-death');
    const row = el('div', classes.join(' '));
    const killer = el('b', '', row);
    killer.textContent = this.nameFor(ev.killer);
    const killerIcon = ev.ktype ? unitIcon(ev.ktype, '20px') : null;
    if (killerIcon) killer.prepend(killerIcon);
    const weaponKey = resolveKey(ev.w);
    const throwable = !!(weaponKey && THROWABLE_NAMES[weaponKey]);
    const weapon = el('span', `kf-weapon kf-weapon-${weaponKey || 'world'}`, row);
    if (DEPLOYABLE_KILL_ART[weaponKey]) {
      // The FPV drone and the mortar shell: the deployable's slot art, tinted like the weapons'.
      const icon = el('img', 'kf-weapon-icon vb-weapon-art', weapon);
      icon.src = DEPLOYABLE_KILL_ART[weaponKey];
      icon.dataset.weaponId = weaponKey;
      icon.alt = '';
      icon.setAttribute('aria-hidden', 'true');
    } else if (isVehicleKillKey(weaponKey)) {
      // Mounted weapons, roadkills and the restricted-area timer have no slot art.
      const icon = svgIcon(globalThis.document, KILL_KEY_ICONS[weaponKey], 'kf-vehicle-icon');
      if (icon) weapon.appendChild(icon);
    } else if (weaponKey && WEAPON_NAMES[weaponKey] && !weaponKey.startsWith('choir_')) {
      // (Iron Choir weapons have a name and no slot art: they take the world icon.)
      const icon = el('img', 'kf-weapon-icon vb-weapon-art', weapon);
      icon.src = weaponImagePath(weaponKey);
      icon.dataset.weaponId = weaponKey;
      icon.alt = '';
      icon.setAttribute('aria-hidden', 'true');
    } else if (throwable) {
      // The legacy `grenade` id predates the typed pouch and was always a frag.
      const icon = el('img', 'kf-grenade-icon', weapon);
      icon.src = GRENADE_HUD_ICONS[weaponKey] || GRENADE_HUD_ICONS.frag;
      icon.alt = '';
      icon.setAttribute('aria-hidden', 'true');
    } else {
      const icon = el('span', 'kf-world-icon', weapon);
      icon.textContent = '·';
      icon.setAttribute('aria-hidden', 'true');
    }
    const weaponName = el('span', 'kf-weapon-name', weapon);
    weaponName.textContent = throwable
      ? THROWABLE_NAMES[weaponKey]
      : (WEAPON_NAMES[weaponKey] || INVASION_KILL_NAMES[weaponKey] || 'ENVIRONMENT');
    const markers = [];
    if (ev.hs) markers.push('HEADSHOT');
    if (ev.lr) markers.push('LONG RANGE');
    if (ev.ns) markers.push('NO-SCOPE');
    for (const marker of markers) {
      const badge = el('em', 'kf-marker', row);
      badge.textContent = marker;
    }
    const victim = el('span', '', row);
    victim.textContent = this.nameFor(ev.victim);
    const victimIcon = ev.vtype ? unitIcon(ev.vtype, '20px') : null;
    if (victimIcon) victim.prepend(victimIcon);

    this._appendFeedRow(row);
  }

  /** Conquest hull kill: "KILLER [type] DESTROYED TANK" from vehicle_destroyed. */
  vehicleDestroyed(ev) {
    if (!this.dom.kf || !ev || this._disposed) return;
    const type = typeof ev.type === 'string' ? ev.type : 'vehicle';
    // Titanfall: a titan that died with its pilot already has the crew kill row (TITAN DESTROYED).
    if (TITAN_LABELS[type] && (Number(ev.crewKilled) | 0) > 0) return;
    const typeLabel = VEHICLE_TYPE_LABELS[type] || TITAN_LABELS[type] || 'VEHICLE';
    const row = el('div', `kf-row kf-vehicle-destroyed kf-vehicle-${type}`);
    if (ev.attacker != null) el('b', '', row).textContent = this.nameFor(ev.attacker);
    const weapon = el('span', 'kf-weapon kf-weapon-vehicle', row);
    const icon = svgIcon(globalThis.document, VEHICLE_TYPE_LABELS[type] ? type : 'tank', 'kf-vehicle-icon');
    if (icon) weapon.appendChild(icon);
    el('span', 'kf-weapon-name', weapon).textContent = ev.attacker != null ? 'DESTROYED' : 'WRECKED';
    el('span', 'kf-vehicle-type', row).textContent = typeLabel;
    const crew = Math.max(0, Number(ev.crewKilled) | 0);
    if (crew > 0) {
      const marker = el('em', 'kf-marker', row);
      marker.textContent = `+${crew} CREW`;
      marker.setAttribute('data-compact', `+${crew}`); // touch rows show the short form (styles/touch-controls.css)
    }
    row.setAttribute('role', 'status');
    this._appendFeedRow(row);
  }

  bodyIdentified(ev) {
    if (!this.dom.kf || !ev || this._disposed) return;
    const row = el('div', 'kf-row kf-body-found');
    el('b', '', row).textContent = ev.inspectorName || 'PLAYER';
    el('span', '', row).textContent = 'examined the body of';
    el('b', '', row).textContent = ev.name || 'PLAYER';
    const role = el('span', 'vb-ttt-role-badge', row);
    role.dataset.role = ev.role;
    role.textContent = ev.role === 'traitor' ? 'TRAITOR' : 'INNOCENT';
    row.setAttribute('role', 'status');
    this._appendFeedRow(row);
  }

  /** A mate's ping (or the own answer): "NAME ENEMY HERE", one ordinary feed row. */
  pingCalled({ id, text }) {
    if (!this.dom.kf || this._disposed) return;
    const row = el('div', 'kf-row kf-ping');
    el('b', '', row).textContent = this.nameFor(id);
    el('span', '', row).textContent = text;
    row.setAttribute('role', 'status');
    this._appendFeedRow(row);
  }

  _appendFeedRow(row) {
    const kf = this.dom.kf;
    kf.insertBefore(row, kf.firstChild);

    this._killfeedRows.set(row, 0);
    while (this._killfeedRows.size > KILLFEED_MAX_ROWS) {
      const oldestTracked = this._killfeedRows.keys().next().value;
      this._removeKillRow(oldestTracked);
    }
    while (kf.children && kf.children.length > KILLFEED_MAX_ROWS) {
      this._removeKillRow(kf.lastElementChild || kf.lastChild);
    }

    this._setKillRowTimer(row, () => {
      if (row.isConnected === false) {
        this._killfeedRows.delete(row);
        row?.remove();
        return;
      }
      row.style.transition = 'opacity 300ms linear';
      row.style.opacity = '0';
      this._setKillRowTimer(row, () => this._removeKillRow(row), KILLFEED_REMOVE_MS);
    }, KILLFEED_HOLD_MS);
  }

  _setKillRowTimer(row, callback, delay) {
    const prior = this._killfeedRows.get(row);
    if (prior) {
      this._clearTimer(prior);
    }
    let timer = 0;
    timer = this._setTimer(() => {
      if (this._killfeedRows.get(row) === timer) this._killfeedRows.set(row, 0);
      callback();
    }, delay);
    this._killfeedRows.set(row, timer);
  }

  _removeKillRow(row) {
    if (!row) return;
    const timer = this._killfeedRows.get(row);
    if (timer) {
      this._clearTimer(timer);
    }
    this._killfeedRows.delete(row);
    row?.remove();
  }

  clearKillfeed() {
    for (const [row, timer] of this._killfeedRows) {
      if (timer) this._clearTimer(timer);
      row.remove();
    }
    this._killfeedRows.clear();
  }

  hitmark(kind) {
    const hm = this.dom.hitmarker;
    if (!hm || this._disposed) return;
    const resolved = kind === true ? 'head' : (typeof kind === 'string' ? kind : 'body');
    const kill = resolved === 'kill' || resolved === 'killHead';
    const armor = ARMOR_MARKS[resolved] || null;
    const hs = resolved === 'head' || resolved === 'killHead';
    // A kill mark is never downgraded by a trailing body-hit confirmation.
    if (this.hmTimer && this._hitmarkKind?.startsWith('kill') && !kill) return;
    if (this.hmTimer) this._clearTimer(this.hmTimer);
    hm.classList.remove('show', 'pop', 'on');
    hm.classList.add('vb-show');
    hm.classList.toggle('vb-hs', hs);
    hm.classList.toggle('hs', hs);
    hm.classList.toggle('vb-kill', kill);
    for (const [markKind, cls] of Object.entries(ARMOR_MARKS)) hm.classList.toggle(cls, armor !== null && markKind === resolved);
    this._hitmarkerNode = hm;
    this._hitmarkKind = resolved;
    this.hmTimer = this._setTimer(this._onHitmarkTimeout, kill ? KILLMARK_MS : HITMARK_MS);
  }

  _finishHitmark() {
    const hm = this._hitmarkerNode || this.dom.hitmarker;
    if (hm) hm.classList.remove('vb-show', 'show', 'pop', 'on', 'vb-hs', 'hs', 'vb-kill', ...Object.values(ARMOR_MARKS));
    this._hitmarkerNode = null;
    this._hitmarkKind = null;
    this.hmTimer = 0;
  }

  /* -------------------------------------------- own damage / death state */

  /** A blade toward one damage source (damage-direction.js); the dead view shows none. */
  showDamageDirection(source, getPose) {
    if (this._disposed || this.dead) return false;
    return this._damageDirection.add(source, getPose);
  }

  setPainImpulse(value) {
    if (this._disposed) return;
    const detail = value && typeof value === 'object' ? value : null;
    const raw = detail ? (detail.intensity ?? detail.value ?? detail.damage ?? 0) : value;
    const intensity = clamp01(raw);
    if (intensity === 0) {
      // The scalar 0 resets (respawn, teardown); a hit that did nothing keeps what is on screen.
      if (!detail) this.clearOwnDamage();
      return;
    }

    let x = detail ? Number(detail.x) : NaN;
    let y = detail ? Number(detail.y) : NaN;
    // Damage without a source (fire, falls, water) must not point anywhere.
    const undirected = !!detail?.undirected;
    if (detail && Number.isFinite(Number(detail.angleDeg))) {
      const angle = Number(detail.angleDeg) * Math.PI / 180;
      x = Math.sin(angle);
      y = -Math.cos(angle);
    }
    if (undirected) {
      x = 0;
      y = 0;
    } else if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x, y) < 0.001) {
      this.painDirectionSeed = (this.painDirectionSeed + 137.508) % 360;
      const angle = this.painDirectionSeed * Math.PI / 180;
      x = Math.cos(angle);
      y = Math.sin(angle);
    } else {
      const length = Math.hypot(x, y);
      x /= length;
      y /= length;
    }

    const flash = this.dom.flash;
    // A fire tick between two rounds leaves the wound that is still showing where it points.
    const keepDirection = undirected && (this.flashV > 0 || this.bloodV > 0)
      && !flash?.classList.contains('vb-pain-undirected');
    this.flashV = Math.max(this.flashV, intensity);
    this.painImpulse = Math.max(this.painImpulse, intensity);
    if (!keepDirection) flash?.classList.toggle('vb-pain-undirected', undirected);
    if (flash && !undirected) {
      // Hug the screen border: a diagonal hit lands near its corner, not inside it.
      const reach = Math.max(Math.abs(x), Math.abs(y)) ** 0.8;
      flash.style.setProperty('--pain-x', `${(50 + x / reach * 48).toFixed(2)}%`);
      flash.style.setProperty('--pain-y', `${(50 + y / reach * 48).toFixed(2)}%`);
      flash.style.setProperty('--pain-rotation', `${(Math.atan2(y, x) * 180 / Math.PI).toFixed(2)}deg`);
    }
    // Only wounds bleed: near misses and armor-absorbed hits stay a vignette.
    if (!keepDirection && detail && Number(detail.wound) > 0) this._bleed(Number(detail.wound), !!detail.headshot, x);
    this._paintOwnDamage();
    if (!this._isBuilt() || this.flashRAF) return;

    this._painLastAt = this._now();
    this.flashRAF = this._requestFrame(this._onPainFrame);
  }

  /** Blood on the attacker's side; hard hits and follow-up rounds also spatter the top corners. */
  _bleed(healthDamage, headshot, side) {
    const severity = clamp01(healthDamage / WOUND_FULL_DAMAGE + (headshot ? 0.35 : 0));
    const fresh = this.bloodV <= 0;
    const heavy = severity >= 0.55 || !fresh;
    this.bloodV = Math.max(this.bloodV, 0.6 + 0.4 * severity);
    const { flash, painSpatterLeft: left, painSpatterRight: right } = this.dom;
    flash?.style.setProperty('--pain-scale', (0.85 + 0.25 * severity).toFixed(2));
    flash?.style.setProperty('--pain-flip', this._random() < 0.5 ? '-1' : '1');
    for (const [node, away] of [[left, side > 0.35], [right, side < -0.35]]) {
      if (!node) continue;
      if (fresh) node.style.opacity = '0';
      if (heavy && !away) node.style.opacity = (0.55 + 0.45 * severity).toFixed(2);
    }
  }

  _paintOwnDamage() {
    const { flash, painEdge, painBlood } = this.dom;
    if (flash) flash.style.opacity = this.flashV > 0 || this.bloodV > 0 ? '1' : '0';
    if (painEdge) painEdge.style.opacity = Math.min(1, this.flashV).toFixed(3);
    if (painBlood) painBlood.style.opacity = bloodOpacity(this.bloodV).toFixed(3);
  }

  _stepPain() {
    const now = this._now();
    const dt = Math.min(0.12, (now - this._painLastAt) / 1000);
    this._painLastAt = now;
    this.flashV = Math.max(0, this.flashV * Math.exp(-dt * 6.5) - dt * 0.22);
    this.painImpulse = Math.max(0, this.painImpulse * Math.exp(-dt * 4.8) - dt * 0.1);
    this.bloodV = Math.max(0, this.bloodV - dt * BLOOD_FADE_PER_S);
    this._stress();
    if (this.flashV <= 0.001 && this.painImpulse <= 0.001 && this.bloodV <= 0.001) {
      this.flashV = 0;
      this.painImpulse = 0;
      this.bloodV = 0;
      this._paintOwnDamage();
      this.flashRAF = 0;
      return;
    }
    this._paintOwnDamage();
    this.flashRAF = this._requestFrame(this._onPainFrame);
  }

  clearOwnDamage() {
    this.flashV = 0;
    this.painImpulse = 0;
    this.bloodV = 0;
    if (this.flashRAF) {
      this._cancelFrame(this.flashRAF);
      this.flashRAF = 0;
    }
    this._damageDirection.clear();
    this._paintOwnDamage();
    this._stress();
  }

  clearDamage() {
    this.clearOwnDamage();
    this._damageNumbers.clear();
  }

  hideDeathNote() {
    this._deathTreatment.hideNote();
  }

  setDeathBrutality(value) {
    this._deathTreatment.setBrutality(value);
  }

  setDead(dead, killerName = '', recap = '', cosmetics = null, unitType = null) {
    if (this._disposed) return;
    this.dead = !!dead;
    if (!this.dead) this._deathTreatment.reset();
    else if (this._deathTreatment.brutality <= 0) this._deathTreatment.brutality = 0.85;

    if (this.dead) {
      if (this._closeBuyMenuDirect) this._closeBuyMenuDirect();
      const match = this.matchDom;
      if (match.interactBar) {
        match.interactBar.style.display = 'none';
        if (match.interactFill) match.interactFill.style.width = '0%';
      }
    }
    if (!this._isBuilt()) return;

    const d = this.dom;
    if (d.ch) d.ch.classList.toggle('vb-dead', this.dead);
    if (this.dead) {
      if (this._resetScope) this._resetScope();
      else if (d.scope) {
        d.scope.classList.remove('active', 'exiting');
        d.scope.style.opacity = '';
        d.scope.style.transform = '';
      }
      if (this._setReloadProgress) this._setReloadProgress(null);
      this.clearOwnDamage();
      if (d.lowhp) d.lowhp.style.opacity = '0';
      this._deathTreatment.activate();
      this._deathTreatment.showNote(killerName, recap, cosmetics, unitType);
    } else {
      this.hideDeathNote();
      const state = this.st;
      if (this._hideCrosshairForAds) {
        this._hideCrosshairForAds((Number(state.adsT01) || 0) > 0.35);
      }
      this._stress();
    }
  }

  /* ------------------------------------------------------ damage numbers */

  spawnDamage(amount, sx, sy, visible = true, hs = false, stackKey = null) {
    return this._damageNumbers.spawn(amount, sx, sy, visible, hs, stackKey);
  }

  /* ------------------------------------------------------------ lifecycle */

  reset() {
    this._clearPresentation();
    this.names.clear();
    this.dead = false;
    this.flashV = 0;
    this.painImpulse = 0;
    this.bloodV = 0;
    this.painDirectionSeed = 0;
    this._painLastAt = 0;
    this._disposed = false;
    return this;
  }

  dispose() {
    if (this._disposed) return;
    this._clearPresentation();
    this.names.clear();
    this.dead = false;
    this.flashV = 0;
    this.painImpulse = 0;
    this.painDirectionSeed = 0;
    this._damageDirection.dispose();
    this._disposed = true;

    this.dom = this.matchDom = this.st = EMPTY;
    this._isBuilt = () => false;
    this._getHudRoot = () => null;
    this._closeBuyMenuDirect = null;
    this._resetScope = null;
    this._setReloadProgress = null;
    this._hideCrosshairForAds = null;
    this._updateCrosshairStress = null;
  }

  _clearPresentation() {
    this.clearKillfeed();

    if (this.hmTimer) {
      this._clearTimer(this.hmTimer);
      this.hmTimer = 0;
    }
    this._finishHitmark();

    this.clearOwnDamage();
    this._damageNumbers.reset();

    this._deathTreatment.clear();
  }
}
