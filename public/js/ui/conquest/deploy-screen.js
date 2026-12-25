/**
 * Deploy screen while dead in Conquest: map with selectable spawns from the
 * shared deployOptions(), spawn list, a two-row class strip (five base kits,
 * then the level unlocks; locked kits show a padlock, the unlock level and XP
 * progress and cannot be picked; fresh unlocks are named in the section
 * header), one loadout slot under the base row with the picked class's
 * variant and gadget toggles (Engineer: AT launcher or STINGER; Support: none or
 * the MORTAR; Recon: SPAWN BEACON or MOTION SENSOR), a class info line (the hint of the
 * hovered, focused or selected class, or why a tapped class is locked),
 * killer card, countdown to respawnAt and the Deploy button (desktop: beside
 * the unlocks row). A CLASSES / VEHICLES tab pair heads the strip: the
 * VEHICLES tab swaps the class rows for one card per hull type with its
 * career-unlocked upgrades (design docs/design/conquest/upgrades/, variant A).
 * The server holds the chosen
 * spawn and spawns the player once respawnAt passes, so a choice may be sent
 * during the countdown; any later change is re-sent. In Invasion the loadout belt
 * (loadout-belt.js) stands first, the map as a flat strip with the spawns under it
 * (docs/design/invasion/explain/, deploy-a).
 */
import { DEPLOYABLE_ART, GRENADE_HUD_ICONS, el, loadPref, savePref, weaponImagePath } from '../hud-support.js';
import { WEAPONS } from '../../../../shared/combatmath.js';
import { deployModel } from '../conquest-hud-state.js';
import { unitIcon } from '../../invasion/unit-names.js';
import { NorthUpMap } from './big-map.js';
import { bridgeMapModel } from './bridge-hud.js';
import { svgIcon } from './icons.js';
import { downedMedicModel } from './comms-state.js';
import { upgradeInfoText } from './upgrade-cards.js';
import { LoadoutBelt, newPieces } from './loadout-belt.js';

/** The status line counts down to the automatic deploy only once it is this close. */
const DEPLOY_WARN_MS = 15000;
const KIT_PREF = 'vb-conquest-kit';
/** Slot art of a gadget toggle: the launcher's weapon art, the deployable's or the pouch gadget's icon (none for NO GADGET). */
const gadgetArt = id => DEPLOYABLE_ART[id] ?? GRENADE_HUD_ICONS[id] ?? (WEAPONS[id] ? weaponImagePath(id) : null);
/** Vehicle upgrade picks `{type: upgradeId}` (JSON) and the open strip tab ('class' | 'vehicles'). */
const UPGRADE_PREF = 'vb-conquest-vehicle-upgrades';
const TAB_PREF = 'vb-conquest-deploy-tab';
const loadUpgrades = () => {
  try {
    const value = JSON.parse(loadPref(UPGRADE_PREF, '{}'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
};
/** A tapped locked class says when it opens for this long in the class info line. */
const LOCK_NOTE_MS = 4000;
const fmt = n => Math.round(n).toLocaleString('en-US');
const SEAT_SHORT = Object.freeze({ driver: 'DRIVER', gunner: 'GUNNER', commander: 'CMDR', 'front-passenger': 'PASS',
  'rear-left': 'REAR L', 'rear-right': 'REAR R', 'door-left': 'DOOR L', 'door-right': 'DOOR R', 'top-gunner': 'TOP GUN' });
const seatLabel = id => SEAT_SHORT[id] || String(id).toUpperCase();
/** Spawn list sections, in the deployOptions() order: [id, heading, option kinds]. */
const SPAWN_GROUPS = Object.freeze([['base', 'BASE & FLAGS', ['hq', 'flag']], ['squad', 'SQUAD', ['squad', 'beacon']], ['vehicle', 'VEHICLES', ['vehicle']]]);
const spawnGroup = kind => SPAWN_GROUPS.find(group => group[2].includes(kind)) ?? SPAWN_GROUPS[0];

export class DeployScreen {
  constructor(parent, { onDeploy = () => {}, onOpen = () => {}, career = () => null, onCallMedic = () => {} } = {}) {
    this.onDeploy = onDeploy;
    // While down: CALL MEDIC sends the comm rose's NEED MEDIC (the rose itself cannot open here).
    this.onCallMedic = typeof onCallMedic === 'function' ? onCallMedic : () => {};
    this.onOpen = onOpen;
    this.career = typeof career === 'function' ? career : () => null;
    this.unlocks = null;
    this.lockNote = null;
    this.lockNoteUntil = 0;
    /** Kits the latest own kit_unlocks named as new: a NEW tag until picked. */
    this.newKits = new Set();
    /**
     * New kits that arrived while this screen was open (the HUD banner stays hidden
     * under it): also named in the header status, which phones always keep in view.
     */
    this.announceKits = new Set();
    /** Card under the pointer or keyboard / gamepad focus: its hint fills the info line. */
    this.focusKit = null;
    /** Upgrade chip under the pointer or focus (`{type, id}`), and the strip tab on show. */
    this.focusUpgrade = null;
    /** Hull card the gamepad / keyboard works on in the VEHICLES tab (a type, null until the first step). */
    this.padHull = null;
    this.tab = loadPref(TAB_PREF, 'class') === 'vehicles' ? 'vehicles' : 'class';
    this.root = el('section', 'cq-deploy', parent);
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Deploy');
    const panel = el('div', 'cq-deploy-panel', this.root);
    const head = el('header', 'cq-deploy-head', panel);
    const titles = el('div', 'cq-deploy-titles', head);
    el('h2', 'cq-deploy-title', titles).textContent = 'DEPLOY';
    this.teamLabel = el('span', 'cq-deploy-team', titles);
    // NEED MEDIC while down (U, D-pad right or a tap); its label follows the own row's `cqc` request.
    this.medicButton = el('button', 'cq-deploy-medic', head);
    this.medicButton.type = 'button';
    this.medicButton.hidden = true;
    this.medicButton.addEventListener('click', () => this.onCallMedic());
    // Status (refusals, revive wait, auto-deploy) sits in the header, always in view.
    this.status = el('div', 'cq-deploy-status', head);
    this.status.setAttribute('aria-live', 'polite');
    // Tapping the unlock note brings the UNLOCKS row (below the fold on phones) into view.
    this.status.addEventListener('click', () => {
      if (this.status.dataset.tone !== 'new') return;
      this.kits.querySelector('.cq-deploy-section-unlock')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    });
    this.killer = el('div', 'cq-deploy-killer', head);
    this.killerTitle = el('span', 'cq-deploy-killer-title', this.killer);
    this.killerName = el('strong', 'cq-deploy-killer-name', this.killer);
    this.killerDetail = el('span', 'cq-deploy-killer-detail', this.killer);
    this.killer.hidden = true;

    const body = el('div', 'cq-deploy-body', panel);
    const mapCol = el('div', 'cq-deploy-mapcol', body);
    // Invasion: the second of its two questions (the first is the loadout above).
    const where = el('h3', 'cq-deploy-where', mapCol);
    el('i', 'cq-deploy-step', where).textContent = '2';
    where.append('WHERE');
    this.map = new NorthUpMap(mapCol, 'cq-northmap cq-deploy-map', { onPick: spawn => this.select({ spawn }) });
    this.spawnList = el('div', 'cq-deploy-spawns', mapCol);
    this.spawnList.setAttribute('role', 'listbox');
    this.spawnList.setAttribute('aria-label', 'Spawn points');

    // Class strip: under the map and spawn list on desktop (DEPLOY beside the unlocks
    // row), a scrolling third column in phone landscape, stacked on phone portrait.
    const side = el('div', 'cq-deploy-side', body);
    // CLASSES / VEHICLES tabs: the VEHICLES tab fills the same strip with the hull upgrades.
    this.tabs = el('div', 'cq-deploy-tabs', side);
    this.tabs.setAttribute('role', 'tablist');
    this.tabButtons = {};
    for (const [id, label] of [['class', 'CLASSES'], ['vehicles', 'VEHICLES']]) {
      const tab = el('button', 'cq-deploy-tab', this.tabs);
      tab.type = 'button';
      tab.dataset.tab = id;
      tab.setAttribute('role', 'tab');
      el('span', 'cq-deploy-tab-label', tab).textContent = label;
      tab.addEventListener('click', () => this.setTab(id));
      this.tabButtons[id] = tab;
    }
    this.tabLevel = el('span', 'cq-deploy-tab-level', this.tabs);
    this.belt = new LoadoutBelt({ onChange: () => this.select({}), onFocus: infoOnly => { if (this.model) (infoOnly ? this._renderInfo(this.model) : this._render(this.model)); } });
    // A click beside an open list closes it.
    this.root.addEventListener('pointerdown', event => { if (this.belt.open && !event.target?.closest?.('.cq-belt-cell')) this.belt.close(); });
    this.kits = el('div', 'cq-deploy-kits', side);
    this.kits.setAttribute('role', 'radiogroup');
    this.kits.setAttribute('aria-label', 'Class');
    // Re-attached between the two rows on every class rebuild.
    this.kitInfo = el('div', 'cq-kit-info', side);
    this.kitInfo.setAttribute('aria-live', 'polite');

    const foot = el('footer', 'cq-deploy-foot', body);
    this.button = el('button', 'cq-deploy-button', foot);
    this.button.type = 'button';
    this.button.addEventListener('click', () => this.deploy());

    const kit = loadPref(KIT_PREF, 'assault');
    this.selection = { spawn: 'hq', kit, variant: Number(loadPref(`${KIT_PREF}-variant`, '0')) === 1 ? 1 : 0,
      gadget: [1, 2].includes(Number(loadPref(`${KIT_PREF}-gadget`, '0'))) ? Number(loadPref(`${KIT_PREF}-gadget`, '0')) : 0, upgrades: loadUpgrades() };
    this.readied = false;
    this._resend = false;
    this.refused = null;
    this.model = null;
    this.open = false;
    this._spawnSig = '';
    this._kitSig = '';
  }

  setOpen(open, killerInfo = null) {
    const next = !!open;
    if (next && !this.open) { this._reopened = true; this.readied = false; this.refused = null; this._resend = false; this.lockNote = null; this.focusKit = null; this.focusUpgrade = null; this.padHull = null; this.announceKits.clear(); this.belt.reset(); }
    const opening = next && !this.open;
    this.open = next;
    this.root.hidden = !next;
    if (next) this.setKiller(killerInfo);
    // The screen is driven by the mouse: free a pointer lock left over from play.
    if (opening) this.onOpen();
  }

  setKiller(info) {
    const has = info && (info.name || info.killerName);
    this.killer.hidden = !has;
    if (!has) return;
    this.killerTitle.textContent = info.self ? 'YOU DIED' : 'KILLED BY';
    this.killerName.textContent = String(info.name || info.killerName).toUpperCase();
    const icon = info.unitType ? unitIcon(info.unitType, '1.5em') : null;
    if (icon) this.killerName.prepend(icon);
    const bits = [info.weaponName || info.weapon, Number.isFinite(info.distance) ? `${Math.round(info.distance)} M` : null,
      info.headshot ? 'HEADSHOT' : null, Number.isFinite(info.hp) ? `${Math.ceil(info.hp)} HP LEFT` : null].filter(Boolean);
    this.killerDetail.textContent = bits.join(' · ');
  }

  /** deploy_refused for us: back to choosing with the reason shown ({reason:'locked', level} for a class gate). */
  refuse(reason) { this.refused = reason || 'invalid'; this.readied = false; this._resend = false; }

  /** Authoritative kit unlocks (kitUnlockState of the latest own kit_unlocks event). */
  setUnlocks(unlocks) {
    this.unlocks = unlocks ?? null;
    this._kitSig = '';
    if (this.open && this._modelArgs) {
      this.model = this._buildModel() || this.model;
      if (this.model) this._render(this.model);
    }
  }

  _careerView() {
    try { return this.career() ?? null; } catch { return null; }
  }

  /** The deploy model of the latest snapshot args with the current picks, refusal and unlocks (null without one). */
  _buildModel() {
    this.belt.level = this.unlocks?.level ?? 1;
    const belt = this.beltMode ? this.belt.choice() : null;
    return deployModel({ ...this._modelArgs, selection: belt ? { ...this.selection, variant: 0, ...belt } : this.selection, refused: this.refused, unlocks: this.unlocks, career: this._careerView() });
  }

  /** Invasion: the loadout belt stands where Conquest shows the classes. */
  get beltMode() { return !!this._modelArgs?.cq?.invasion; }
  /** Gadget index of the present pick (HUD: which deployable digit 3 asks for). */
  get gadget() { return (this.beltMode ? this.belt.gear.gadget : this.selection.gadget) ?? 0; }

  /** Kits a level-up just opened: tagged NEW on the picker until picked. */
  markNew(kits = []) {
    for (const piece of newPieces(kits)) this.belt.fresh.add(piece.id);
    for (const kit of kits || []) {
      this.newKits.add(kit);
      if (this.open) this.announceKits.add(kit);
    }
    this._kitSig = '';
    if (this.open && this.model) this._render(this.model);
  }

  /** A click on a locked class card: say when it opens (next to the cards), never select it. */
  lockedPick(card) {
    this.lockNote = `${card.label} UNLOCKS AT LV ${card.unlockLevel}`;
    this.lockNoteUntil = this._nowMs() + LOCK_NOTE_MS;
    if (this.model) this._render(this.model);
    return false;
  }

  _nowMs() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }

  /** Hover / focus on a class card (null when it leaves): the info line explains that class. */
  hoverKit(id) {
    this.focusKit = id || null;
    if (this.model) this._renderInfo(this.model);
  }

  /** Hover / focus on an upgrade chip (`{type, id}`, null when it leaves). */
  hoverUpgrade(focus) {
    this.focusUpgrade = focus || null;
    if (this.model) this._renderInfo(this.model);
  }

  /** Show the CLASSES ('class') or VEHICLES ('vehicles') strip; remembered across deaths. */
  setTab(tab) {
    const next = tab === 'vehicles' ? 'vehicles' : 'class';
    if (next === this.tab) return;
    this.tab = next;
    this.lockNote = null;
    this.focusKit = null;
    this.focusUpgrade = null;
    savePref(TAB_PREF, next);
    this._kitSig = '';
    if (this.model) this._render(this.model);
  }

  /** A click on a locked upgrade chip: say when it opens in the info line, never pick it. */
  lockedUpgrade(card, option) {
    const progress = option.progress ? ` · ${fmt(option.progress.xp)} / ${fmt(option.progress.need)} XP` : '';
    this.lockNote = `${card.label} ${option.label} UNLOCKS AT LV ${option.unlockLevel}${progress}`;
    this.lockNoteUntil = this._nowMs() + LOCK_NOTE_MS;
    if (this.model) this._render(this.model);
    return false;
  }

  select(patch) {
    this.lockNote = null;
    if (patch.kit) { this.newKits.delete(patch.kit); this.announceKits.delete(patch.kit); }
    // An upgrade pick `{upgrade: {type, id}}` (id null: stock) replaces that hull's entry.
    const { upgrade, ...rest } = patch;
    if (upgrade) {
      const upgrades = { ...(this.selection.upgrades || {}) };
      if (upgrade.id) upgrades[upgrade.type] = upgrade.id;
      else delete upgrades[upgrade.type];
      rest.upgrades = upgrades;
      savePref(UPGRADE_PREF, JSON.stringify(upgrades));
    }
    this.selection = { ...this.selection, ...rest };
    if (patch.kit) savePref(KIT_PREF, patch.kit);
    if (patch.variant !== undefined) savePref(`${KIT_PREF}-variant`, String(patch.variant));
    if (patch.gadget !== undefined) savePref(`${KIT_PREF}-gadget`, String(patch.gadget));
    this.refused = null;
    // Already readied: the next update re-sends the new choice from a fresh model.
    if (this.readied) this._resend = true;
  }

  /**
   * Gamepad and keyboard: step the spawn (deployable options only) or the kit
   * by `delta`, wrapping. In the VEHICLES tab `hull` moves the focus between
   * the hull cards and `upgrade` steps the focused hull's pick through STOCK
   * and its unlocked upgrades; `tab` flips CLASSES / VEHICLES.
   */
  step(field, delta) {
    const model = this.model;
    if (!this.open || !model) return false;
    if (field === 'tab') { this.setTab(this.tab === 'vehicles' ? 'class' : 'vehicles'); return true; }
    if (this.beltMode && this.tab === 'class') {
      if (field === 'hull') return this.belt.stepPlace(delta);
      if (field === 'kit') return this.belt.stepPiece(delta);
    }
    if (field === 'hull' || field === 'upgrade') return this._stepUpgrade(field, delta);
    // Locked classes are skipped: LB / RB only step through classes the server accepts.
    const list = field === 'spawn' ? model.options.filter(option => option.ok) : field === 'kit' ? (model.kits || []).filter(card => card.unlocked !== false) : [];
    if (list.length < 2) return false;
    const current = field === 'spawn' ? list.findIndex(option => option.spawn === model.selectedKey) : list.findIndex(card => card.selected);
    const next = list[((current < 0 ? (delta > 0 ? -1 : 0) : current) + delta + list.length) % list.length];
    this.select(field === 'spawn' ? { spawn: next.spawn } : { kit: next.id });
    // Show the pick now; the next snapshot update rebuilds the model.
    this.model = this._buildModel() || model;
    this._render(this.model);
    // Short screens scroll the spawn list: a stepped pick stays in view.
    if (field === 'spawn') this.spawnList.querySelector('.cq-spawn.is-selected')?.scrollIntoView?.({ block: 'nearest' });
    return true;
  }

  /** The VEHICLES half of step(): focus starts on the hull the picked spawn seats you in, else the first card. */
  _stepUpgrade(field, delta) {
    const cards = this.model.upgrades || [];
    if (this.tab !== 'vehicles' || !cards.length) return false;
    let index = cards.findIndex(card => card.type === this.padHull);
    if (index < 0) index = Math.max(0, cards.findIndex(card => card.spawn));
    else if (field === 'hull') index = (index + delta + cards.length) % cards.length;
    const card = cards[index];
    this.padHull = card.type;
    this.focusUpgrade = null;
    if (field === 'upgrade') {
      // Locked chips are skipped, as LB / RB skip locked classes.
      const options = card.options.filter(option => option.unlocked);
      if (options.length < 2) { this._kitSig = ''; this._render(this.model); return true; }
      const current = options.findIndex(option => option.selected);
      const next = options[((current < 0 ? 0 : current) + delta + options.length) % options.length];
      this.select({ upgrade: { type: card.type, id: next.id } });
      this.model = this._buildModel() || this.model;
    }
    this._kitSig = '';
    this._render(this.model);
    return true;
  }

  deploy() {
    const model = this.model;
    if (!model?.valid) return false;
    this.readied = true;
    this._resend = !this._send(model.choice);
    this._render(model);
    return true;
  }

  /**
   * Hand the choice to onDeploy. An explicit `false` (sendConquest's rate limit
   * or a closed socket) keeps it pending, so the next update re-sends it and
   * the server never deploys a stale kit or spawn the screen no longer shows.
   */
  _send(choice) {
    const gadget = choice.gadget === undefined ? {} : { gadget: choice.gadget };
    // `upgrades` lists only picks open at the announced level (the server re-checks the career level).
    const upgrades = choice.upgrades ? { upgrades: { ...choice.upgrades } } : {};
    const loadout = choice.loadout ? { loadout: choice.loadout } : {};
    return this.onDeploy({ spawn: choice.spawn, kit: choice.kit, variant: choice.variant, ...gadget, ...upgrades, ...loadout }) !== false;
  }

  update({ cq, self, players, vehicles, nowMs, mapItems = [], meta = null, contacts = null }) {
    if (!this.open || !cq || !self) return null;
    this._modelArgs = { cq, self, players, vehicles, nowMs };
    // Invasion: every life starts on the front line (the default), not on the rear line picked in an earlier one.
    if (this._reopened) { this._reopened = false; if (cq.invasion) this.selection.spawn = 'hq'; }
    const model = this._buildModel();
    if (!model) return null;
    if (model.spawn !== this.selection.spawn) {
      // The held spawn left the option list (flag lost, squadmate down, hull gone): the server
      // will refuse it, so the screen asks again instead of showing a stale "deploying".
      this.selection.spawn = model.spawn;
      if (this.readied) { this.readied = false; this._resend = false; }
    }
    this.model = model;
    if (this._resend) {
      if (model.valid) this._resend = !this._send(model.choice);
      else { this._resend = false; this.readied = false; }
    }
    this._render(model);
    this.map.draw({ strip: this.beltMode, items: mapItems, size: cq.size, meta, spawns: model.options, selected: model.selectedKey, nowMs, labels: true, bridge: bridgeMapModel(cq), contacts });
    return model;
  }

  /** Phone landscape: the seat bar stuck to the foot of the spawn list must not cover the hull just picked. */
  _revealPick() {
    const picked = this.spawnList.querySelector('.cq-spawn.is-selected');
    const bar = picked?.nextElementSibling?.getBoundingClientRect?.();
    if (!bar?.height) return;
    // Elsewhere the seats stand under the tile (or under the whole grid), so nothing is covered.
    const covered = picked.getBoundingClientRect().bottom - bar.top;
    if (covered > 0) this.spawnList.scrollTop += covered + 2;
  }

  _render(model) {
    this.teamLabel.textContent = `${model.teamName}${model.down ? ' · AWAITING REVIVE' : ''}`;
    const call = model.down ? downedMedicModel(this._modelArgs?.self, this._modelArgs?.players) : null;
    this.medicButton.hidden = !call;
    if (call) {
      if (this.medicButton.textContent !== call.label) this.medicButton.textContent = call.label;
      this.medicButton.dataset.state = call.requested ? 'called' : 'idle';
      this.medicButton.disabled = call.requested;
    }
    this.root.dataset.team = model.team;
    const spawnSig = JSON.stringify([model.selectedKey, this.selection.spawn, model.options.map(o => [o.spawn, o.ok, o.reason, o.label, o.detail, o.seats, o.takeoverNames])]);
    if (spawnSig !== this._spawnSig) {
      this._spawnSig = spawnSig;
      // A rebuild (a flag falls, a seat fills) keeps the reader's place in the list.
      const scrolled = this.spawnList.scrollTop;
      this.spawnList.textContent = '';
      const grids = {};
      for (const [id, title] of SPAWN_GROUPS) {
        const count = model.options.filter(option => spawnGroup(option.kind)[0] === id).length;
        if (!count) continue;
        const group = el('div', 'cq-spawn-group', this.spawnList);
        group.dataset.group = id;
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', title);
        const head = el('h3', 'cq-spawn-head', group);
        el('span', '', head).textContent = title;
        el('em', '', head).textContent = String(count);
        grids[id] = el('div', 'cq-spawn-grid', group);
      }
      for (const option of model.options) {
        const row = el('div', 'cq-spawn-row', grids[spawnGroup(option.kind)[0]]);
        const b = el('button', 'cq-spawn', row);
        b.type = 'button';
        b.dataset.kind = option.kind;
        b.dataset.ok = String(option.ok);
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(option.spawn === model.selectedKey));
        b.classList.toggle('is-selected', option.spawn === model.selectedKey);
        const icon = svgIcon(globalThis.document, option.kind === 'hq' ? 'hq' : option.kind === 'squad' ? 'squad' : option.kind === 'beacon' ? 'beacon' : option.kind === 'vehicle' ? option.type || 'tank' : 'hq', 'cq-spawn-icon');
        if (option.kind === 'flag') el('span', 'cq-spawn-letter', b).textContent = option.letter ?? option.id;
        else if (icon) b.appendChild(icon);
        const text = el('span', 'cq-spawn-text', b);
        el('b', '', text).textContent = option.label;
        el('small', '', text).textContent = option.ok ? option.detail : option.reasonText;
        b.disabled = !option.ok;
        b.addEventListener('click', () => this.select({ spawn: option.spawn }));
        // Free seats and seats a bot holds (TAKE: the bot is put out), in F-key order.
        const takeover = option.takeoverNames || {};
        const seatIds = option.kind === 'vehicle' && option.ok ? option.seatChoices || option.seats || [] : [];
        if (seatIds.length > 1) {
          const seats = el('div', 'cq-spawn-seats', row);
          // Phones show only the picked hull's seats, in one bar headed by this name.
          seats.dataset.vehicle = option.label;
          for (const seatId of seatIds) {
            const chip = el('button', 'cq-spawn-seat', seats);
            chip.type = 'button';
            const bot = takeover[seatId];
            chip.textContent = bot ? `TAKE ${seatLabel(seatId)}` : seatLabel(seatId);
            chip.classList.toggle('is-takeover', !!bot);
            if (bot) chip.title = `Take the ${seatLabel(seatId)} seat from ${bot}`;
            const choice = `${option.spawn}:${seatId}`;
            chip.classList.toggle('is-selected', this.selection.spawn === choice);
            chip.setAttribute('aria-label', bot ? `${option.label} take ${seatLabel(seatId)} seat from ${bot}` : `${option.label} ${seatLabel(seatId)} seat`);
            chip.addEventListener('click', () => this.select({ spawn: choice }));
          }
        }
      }
      this.spawnList.scrollTop = scrolled;
      if (this._shownPick !== model.selectedKey) { this._shownPick = model.selectedKey; this._revealPick(); }
    }
    const upgradeSig = (model.upgrades || []).map(card => [card.type, card.selected, card.spawn, card.options.map(o => o.unlocked)]);
    if (this.beltMode) this.belt.update({ level: model.level ?? 1, invasion: this._modelArgs.cq.invasion, players: this._modelArgs.players, selfId: this._modelArgs.self.id });
    const kitSig = JSON.stringify([this.beltMode && this.belt.signature(), this.tab, this.padHull, model.kit, model.variant, model.gadget, model.kits.map(card => [card.unlocked, card.progress?.xp ?? null]), [...this.newKits], upgradeSig]);
    if (kitSig !== this._kitSig) {
      this._kitSig = kitSig;
      this.kits.textContent = '';
      this._renderTabs(model);
      if (this.tab === 'vehicles') this._renderUpgrades(model);
      else if (this.beltMode) { this.belt.render(this.kits); this.tabs.insertBefore(this.kitInfo, this.saves); }
      else this._renderClasses(model);
    }
    const selected = model.options.find(o => o.spawn === model.selectedKey);
    const where = selected ? selected.label : 'HQ';
    let label, disabled = !model.valid;
    if (!model.valid) label = 'SPAWN UNAVAILABLE';
    else if (this.readied) label = model.waitMs > 0 ? `DEPLOYING IN ${model.countdown}` : 'DEPLOYING…';
    else label = model.waitMs > 0 ? `DEPLOY · ${where} · ${model.countdown}` : `DEPLOY · ${where}`;
    if (this.button.textContent !== label) this.button.textContent = label;
    this.button.disabled = disabled;
    this.button.classList.toggle('is-ready', this.readied);
    const medic = model.medic ? `NEAREST MEDIC ${model.medic.name} · ${model.medic.distance} M` : 'NO MEDIC NEARBY';
    const status = model.refused ? `REFUSED · ${model.refused.text}` : !model.valid ? model.reasonText
      : model.down ? `AWAITING REVIVE · ${medic} · DEPLOYING FORFEITS IT`
      : model.timeoutMs !== null && model.timeoutMs <= DEPLOY_WARN_MS && !this.readied && model.waitMs === 0 ? `AUTO-DEPLOY IN ${Math.ceil(model.timeoutMs / 1000)} S` : '';
    // A class unlocked while this screen is open leads the status (warnings keep the line to themselves).
    const fresh = model.refused || !model.valid ? []
      : model.kits.filter(card => card.unlocked && this.announceKits.has(card.id)).map(card => card.label);
    const pieces = this.beltMode && fresh.length ? newPieces([...this.announceKits]).map(piece => piece.name) : null;
    const news = pieces?.length ? `UNLOCKED · ${pieces.join(' · ')}` : fresh.length ? `${fresh.length > 1 ? 'NEW CLASSES' : 'NEW CLASS'} · ${fresh.join(' · ')}` : '';
    const line = [news, status].filter(Boolean).join(' · ');
    if (this.status.textContent !== line) this.status.textContent = line;
    this.status.dataset.tone = model.refused || !model.valid ? 'warn' : news ? 'new' : 'info';
    this._renderInfo(model);
  }

  /** The tab pair and the career level chip (the level the server announced). */
  _renderTabs(model) {
    for (const [id, tab] of Object.entries(this.tabButtons)) {
      const active = id === this.tab;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    this.tabLevel.textContent = `LV ${model.level ?? 1}`;
    const belt = this.beltMode;
    this.tabButtons.class.firstChild.textContent = belt ? 'YOUR LOADOUT' : 'CLASSES';
    this.kits.setAttribute('aria-label', belt ? 'Loadout' : 'Class');
    this.kits.setAttribute('role', belt ? 'group' : 'radiogroup');
    this.root.dataset.belt = String(belt);
    this.saves?.remove();
    this.saves = belt && this.tab === 'class' ? this.belt.renderSaves(this.tabs) : null;
    this.kits.dataset.tab = this.tab;
    this.root.dataset.tab = this.tab;
  }

  /**
   * VEHICLES tab: one card per hull type with STOCK and its upgrades as chips;
   * locked chips are dashed with a padlock and their level and say when they
   * open on a tap. The hull the picked spawn seats you in is outlined.
   */
  _renderUpgrades(model) {
    const grid = el('div', 'cq-upg-grid', this.kits);
    grid.setAttribute('role', 'list');
    for (const card of model.upgrades || []) {
      const node = el('div', 'cq-upg-hull', grid);
      node.dataset.type = card.type;
      node.setAttribute('role', 'listitem');
      node.classList.toggle('is-spawn', card.spawn);
      node.classList.toggle('is-upgraded', !!card.selected);
      node.classList.toggle('is-focus', card.type === this.padHull);
      const head = el('div', 'cq-upg-head', node);
      const icon = svgIcon(globalThis.document, card.type, 'cq-upg-icon');
      if (icon) head.appendChild(icon);
      el('b', 'cq-upg-name', head).textContent = card.label;
      const chips = el('div', 'cq-upg-options', node);
      chips.setAttribute('role', 'radiogroup');
      chips.setAttribute('aria-label', `${card.label} upgrade`);
      for (const option of card.options) {
        const chip = el('button', 'cq-upg-option', chips);
        chip.type = 'button';
        chip.dataset.upgrade = option.id ?? 'stock';
        chip.classList.toggle('is-selected', option.selected);
        chip.classList.toggle('is-locked', !option.unlocked);
        chip.setAttribute('role', 'radio');
        chip.setAttribute('aria-checked', String(option.selected));
        chip.setAttribute('aria-disabled', String(!option.unlocked));
        chip.title = upgradeInfoText(card, option);
        if (!option.unlocked) {
          const lock = svgIcon(globalThis.document, 'padlock', 'cq-upg-lock');
          if (lock) chip.appendChild(lock);
        }
        const text = el('span', 'cq-upg-text', chip);
        el('span', 'cq-upg-label', text).textContent = option.label;
        if (!option.unlocked) el('small', 'cq-upg-level', text).textContent = option.lockText;
        const focus = { type: card.type, id: option.id };
        chip.addEventListener('pointerenter', () => this.hoverUpgrade(focus));
        chip.addEventListener('pointerleave', () => this.hoverUpgrade(null));
        chip.addEventListener('focus', () => this.hoverUpgrade(focus));
        chip.addEventListener('blur', () => this.hoverUpgrade(null));
        chip.addEventListener('click', () => {
          if (!option.unlocked) return this.lockedUpgrade(card, option);
          this.select({ upgrade: focus });
          this.model = this._buildModel() || this.model;
          if (this.model) this._render(this.model);
          return true;
        });
      }
    }
    this.kits.appendChild(this.kitInfo);
  }

  /** CLASSES tab: the base row, the picked class's loadout slot and info line, then the unlocks. */
  _renderClasses(model) {
    const rows = {};
    let loadout = null;
    for (const [row, title] of [['base', 'CLASSES'], ['unlock', 'UNLOCKS']]) {
      // One loadout slot (the picked class's toggles) under the base row, then the
      // class info line, then the unlocks: picking a class never moves the rows.
      if (row === 'unlock') {
        loadout = el('div', 'cq-kit-loadout', this.kits);
        this.kits.appendChild(this.kitInfo);
      }
      const head = el('h3', `cq-deploy-section cq-deploy-section-${row}`, this.kits);
      head.textContent = title;
      // Fresh unlocks are announced here, in the screen's own flow: a HUD banner would cover the spawns and cards.
      const fresh = model.kits.filter(card => card.row === row && card.unlocked && this.newKits.has(card.id)).map(card => card.label);
      if (fresh.length) el('span', 'cq-deploy-section-new', head).textContent = `${fresh.length > 1 ? 'NEW CLASSES' : 'NEW CLASS'} · ${fresh.join(' · ')}`;
      rows[row] = el('div', `cq-kit-row cq-kit-row-${row}`, this.kits);
      rows[row].dataset.row = row;
    }
    for (const card of model.kits) {
      const node = el('div', 'cq-kit', rows[card.row] || rows.base);
      node.classList.toggle('is-selected', card.selected);
      node.classList.toggle('is-locked', !card.unlocked);
      node.dataset.kit = card.id;
      // Hover and keyboard / gamepad focus explain the class in the info line (touch: the tap does).
      node.addEventListener('pointerenter', () => this.hoverKit(card.id));
      node.addEventListener('pointerleave', () => this.hoverKit(null));
      node.addEventListener('focusin', () => this.hoverKit(card.id));
      node.addEventListener('focusout', () => this.hoverKit(null));
      const pick = el('button', 'cq-kit-pick', node);
      pick.type = 'button';
      pick.setAttribute('role', 'radio');
      pick.setAttribute('aria-checked', String(card.selected));
      pick.setAttribute('aria-disabled', String(!card.unlocked));
      pick.title = card.unlocked ? card.hint : `${card.label} UNLOCKS AT LV ${card.unlockLevel} · ${card.hint}`;
      const icon = svgIcon(globalThis.document, card.id, 'cq-kit-icon');
      if (icon) pick.appendChild(icon);
      const name = el('span', 'cq-kit-name', pick);
      el('b', '', name).textContent = card.label;
      el('small', '', name).textContent = card.unlocked ? card.ability : card.lockText;
      if (card.unlocked && this.newKits.has(card.id)) el('span', 'cq-kit-new', pick).textContent = 'NEW';
      if (!card.unlocked) {
        const lock = svgIcon(globalThis.document, 'padlock', 'cq-kit-lock');
        if (lock) pick.appendChild(lock);
        if (card.progress) {
          const bar = el('span', 'cq-kit-xp', node);
          el('i', 'cq-kit-xp-fill', bar).style.width = `${(card.progress.fraction * 100).toFixed(1)}%`;
          el('small', 'cq-kit-xp-text', node).textContent = `${fmt(card.progress.xp)} / ${fmt(card.progress.need)} XP`;
        }
        pick.addEventListener('click', () => this.lockedPick(card));
        continue;
      }
      pick.addEventListener('click', () => this.select({ kit: card.id }));
    }
    this._renderLoadout(loadout, model);
  }

  /**
   * Toggles of the picked class (primary variants, Engineer gadget, gear line)
   * in the one loadout slot. A gadget row is reserved whenever any open class
   * has one, so the slot keeps its height from class to class.
   */
  _renderLoadout(loadout, model) {
    if (!loadout) return;
    const card = model.kits.find(c => c.selected && c.unlocked);
    loadout.dataset.kit = card?.id ?? '';
    if (!card) return;
    el('span', 'cq-kit-loadout-name', loadout).textContent = card.label;
    const variants = el('div', 'cq-kit-variants', loadout);
    for (const primary of card.primaries) {
      const v = el('button', 'cq-kit-variant', variants);
      v.type = 'button';
      v.textContent = primary.label;
      v.classList.toggle('is-selected', primary.selected);
      v.setAttribute('aria-pressed', String(primary.selected));
      v.addEventListener('click', () => this.select({ kit: card.id, variant: primary.index }));
    }
    if (card.gadgets.length) {
      // Gadget choice (Engineer AT / AA, Support NONE / MORTAR, Recon BCN / MSN), same toggle as the primaries.
      const gadgets = el('div', 'cq-kit-gadgets', loadout);
      gadgets.setAttribute('role', 'radiogroup');
      gadgets.setAttribute('aria-label', `${card.label} gadget`);
      for (const gadget of card.gadgets) {
        const g = el('button', 'cq-kit-gadget', gadgets);
        g.type = 'button';
        g.dataset.gadget = gadget.weapon;
        g.classList.toggle('is-selected', gadget.selected);
        g.setAttribute('role', 'radio');
        g.setAttribute('aria-checked', String(gadget.selected));
        g.title = gadget.hint;
        el('span', 'cq-kit-gadget-role', g).textContent = gadget.role;
        el('span', 'cq-kit-gadget-name', g).textContent = gadget.label;
        const art = gadgetArt(gadget.weapon);
        if (art) {
          const img = el('img', 'cq-kit-gadget-art', g);
          img.src = art; img.alt = ''; img.setAttribute('aria-hidden', 'true');
        }
        g.addEventListener('click', () => this.select({ kit: card.id, gadget: gadget.index }));
      }
    } else if (model.kits.some(c => c.unlocked && c.gadgets.length)) {
      el('div', 'cq-kit-gadgets is-placeholder', loadout).setAttribute('aria-hidden', 'true');
    }
    el('div', 'cq-kit-gear', loadout).textContent = [card.gadgets.length ? null : card.gadget, ...card.grenades].filter(Boolean).join(' · ');
  }

  /**
   * Class info line: a fresh locked-class note, else the hovered / focused
   * class, else the selected one. Every number comes from the kit tables.
   */
  _renderInfo(model) {
    if (this.lockNote && this._nowMs() >= this.lockNoteUntil) this.lockNote = null;
    if (this.tab === 'vehicles') return this._renderUpgradeInfo(model);
    const card = model.kits.find(c => c.id === this.focusKit) ?? model.kits.find(c => c.selected) ?? null;
    let text = '', tone = 'info';
    if (this.beltMode) text = this.belt.infoText();
    else if (this.lockNote) {
      const locked = model.kits.find(c => this.lockNote.startsWith(`${c.label} `));
      const progress = locked?.progress ? ` · ${fmt(locked.progress.xp)} / ${fmt(locked.progress.need)} XP` : '';
      text = `${this.lockNote}${progress}`;
      tone = 'warn';
    } else if (card) {
      text = card.unlocked ? `${card.label} · ${card.ability} — ${card.hint}` : `${card.label} · UNLOCKS AT LV ${card.unlockLevel} — ${card.hint}`;
    }
    if (this.kitInfo.textContent !== text) this.kitInfo.textContent = text;
    this.kitInfo.dataset.tone = tone;
  }

  /**
   * VEHICLES info line: a fresh locked-upgrade note, else the hovered or
   * focused chip, else the pick of the gamepad / keyboard hull, else the hull
   * the picked spawn seats you in, else the first hull carrying an upgrade.
   * Every number comes from the upgrade table.
   */
  _renderUpgradeInfo(model) {
    const cards = model.upgrades || [];
    let text = '', tone = 'info';
    if (this.lockNote) { text = this.lockNote; tone = 'warn'; }
    else {
      const focus = this.focusUpgrade;
      const card = (focus && cards.find(c => c.type === focus.type)) || cards.find(c => c.type === this.padHull) || cards.find(c => c.spawn)
        || cards.find(c => c.selected) || null;
      const option = card && (focus && focus.type === card.type ? card.options.find(o => o.id === focus.id) : card.options.find(o => o.selected));
      text = card ? upgradeInfoText(card, option) : '';
    }
    if (this.kitInfo.textContent !== text) this.kitInfo.textContent = text;
    this.kitInfo.dataset.tone = tone;
  }
}
