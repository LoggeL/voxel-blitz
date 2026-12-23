/**
 * First-match tips for Conquest and Breakthrough: one plain line at the moment it is useful
 * (catalog.js holds the tips, tracker.js picks). Reads the Conquest HUD's own state, sends
 * nothing. The tips key hides and recalls them like the Invasion field manual, the same switch
 * is CONQUEST TIPS in the display settings; after MATCHES matches it turns itself off.
 */
import { CONQUEST_RULES, VEHICLE_TOPOLOGY, decodeConquestPlayer } from '../../../../../shared/conquest-contract.js';
import { kitDeployable, kitGadget } from '../../../../../shared/conquest-kits.js';
import { bindingLabel, hintDevice } from '../../../keybindings.js';
import { TIPS_HIDDEN, TIPS_KEY, browserStorage, doneIds, isTipsKey, linkStylesheet, readProgress, renderHint, tipsKeyFree, writeProgress } from '../../coaching.js';
import { displaySettings, setDisplaySetting } from '../../display-settings.js';
import { el } from '../../hud-support.js';
import { VEHICLE_LABELS, flagChipModels, isAircraftType, seatOccupant, zoneAt } from '../../conquest-hud-state.js';
import { cameraAngles, cameraPosition, forwardFromAngles } from '../projection.js';
import { tipDoneBy } from './catalog.js';
import { TipTracker } from './tracker.js';

export const TIPS_STORAGE_KEY = 'vb-conquest-tips-v1';
/** The tips retire after this many matches; one counts once the player has lived in it for a minute. */
export const MATCHES = 3;
const MATCH_ALIVE_MS = 60_000;
const READ_EVERY_MS = 200;
const TOAST_MS = 4500;
const FLAG_RANGE = 160, VEHICLE_RANGE = 40, MATE_RANGE = 30, ENEMY_RANGE = 120, ENEMY_CONE = Math.cos(0.12);
const PLACED = new Set(['mortar', 'fpv']);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const living = row => !!row && row.state !== 'dead' && row.hp > 0;
const nearest = (list, self, range) => {
  let best = null, at = range;
  for (const item of list) { const d = flat(item, self); if (d <= at) { best = item; at = d; } }
  return best;
};

/** What the tips ask about, from the Conquest HUD's last snapshot. `visible([x,y,z])`: nothing solid or smoky between the eye and the point. */
export function readSituation(hud, { camera = null, visible = () => false, ready = true } = {}) {
  const { cq, self } = hud, args = hud._lastArgs;
  const s = { ready: false, alive: false, deploying: false };
  if (!cq || cq.invasion || !self || !args || args.match?.phase !== 'live') return s;
  const team = hud.selfTeam, players = args.players ?? [], vehicles = args.vehicles ?? [];
  const info = decodeConquestPlayer(self), seat = hud.seated;
  s.alive = living(self);
  s.deploying = !s.alive && hud.deploy.open;
  s.ready = ready && !hud.bigMap.open && !hud.rose.open && !args.fpv;
  s.breakthrough = !!cq.breakthrough;
  const max = cq.maxTickets > 0 ? cq.maxTickets : CONQUEST_RULES.tickets;
  s.lowTickets = cq.tickets?.[team] <= max * CONQUEST_RULES.ticketLowFractions[0];
  s.squadSpawn = s.deploying && String(hud.deploy.selection?.spawn).startsWith('squad:');
  s.mates = s.deploying ? (hud.deploy.model?.options ?? []).filter(option => option.kind === 'squad' && option.ok).length : 0;
  // Down, a Medic may still come: no word about spawning yet.
  if (info?.down) s.mates = 0;
  if (!s.alive) return s;
  s.kit = info?.kit ?? null;
  const choice = hud.deploy.selection?.gadget ?? 0;
  s.gadget = s.kit ? kitDeployable(s.kit, choice) ?? kitGadget(s.kit, choice) : null;
  s.weapon = self.weapon;
  s.seated = !!seat;
  s.airborne = !!seat && isAircraftType(seat.row.type) && seat.row.grounded === false;
  // The flag: the one underfoot, else the nearest that can be taken now.
  const chips = flagChipModels(cq, team), chip = id => chips.find(c => c.id === id);
  const here = zoneAt(cq, self);
  s.capturing = !!here && !s.airborne && chip(here.id)?.moving === 'own';
  const open = id => { const c = chip(id); return !!c && c.owner !== 'own' && c.role !== 'locked' && c.role !== 'captured'; };
  s.flag = here ? (open(here.id) ? here : null) : nearest(cq.flags.filter(f => open(f.id)), self, FLAG_RANGE);
  const hull = nearest(vehicles.filter(v => v?.team === team && v.hp > 0 && !PLACED.has(v.type) && VEHICLE_LABELS[v.type]
    && (VEHICLE_TOPOLOGY[v.type] ?? []).some(place => seatOccupant(v, place.id) == null)), self, VEHICLE_RANGE);
  s.vehicle = hull ? { id: hull.id, name: VEHICLE_LABELS[hull.type] } : null;
  const mate = nearest(players.filter(p => p && String(p.id) !== String(self.id) && p.team === team && decodeConquestPlayer(p)?.down), self, MATE_RANGE);
  s.downed = mate ? { id: mate.id, name: String(mate.name || 'A mate').toUpperCase() } : null;
  s.enemy = camera && !seat ? enemyAhead(players, team, camera, visible) : null;
  return s;
}

/** An enemy the player can see near the middle of the screen, not spotted yet: never one behind cover or smoke. */
function enemyAhead(players, team, camera, visible) {
  const eye = cameraPosition(camera), angles = cameraAngles(camera);
  if (!eye || !angles) return null;
  const ahead = forwardFromAngles(angles.yaw, angles.pitch);
  for (const p of players) {
    if (!living(p) || !p.team || p.team === team || decodeConquestPlayer(p)?.spotted) continue;
    const at = [p.x, p.y + 1.2, p.z], dx = at[0] - eye.x, dy = at[1] - eye.y, dz = at[2] - eye.z;
    const d = Math.hypot(dx, dy, dz);
    if (!(d > 1 && d <= ENEMY_RANGE) || dx * ahead[0] + dy * ahead[1] + dz * ahead[2] < d * ENEMY_CONE) continue;
    if (visible(at)) return { id: p.id };
  }
  return null;
}

export class ConquestTips {
  /** hud: the ConquestHud. Null outside Conquest. */
  static create(parent, options = {}) {
    return options.mode === 'conquest' && globalThis.document?.createElement ? new ConquestTips(parent, options) : null;
  }

  constructor(parent, { hud, visible, inputEnabled = () => true, selfId = () => null, eventTarget = globalThis.window, storage = browserStorage(),
    clock = () => performance.now() } = {}) {
    Object.assign(this, { hud, visible, inputEnabled, selfId, eventTarget, storage, clock });
    const raw = readProgress(storage, TIPS_STORAGE_KEY);
    this.progress = { done: doneIds(raw?.done), matches: Math.max(0, raw?.matches | 0), off: raw?.off === true };
    this.aliveMs = 0;
    this.counted = false;
    this.readAt = -Infinity;
    this.at = null;
    this.situation = { ready: false, alive: false, deploying: false };
    this.toast = null;
    this.sig = '';
    this.tipsShown = 0;
    this._track();
    this._retire();

    this.link = linkStylesheet('/styles/conquest-tips.css');
    this.parent = parent;
    this.root = el('div', 'vb-cq-tips', parent);
    this.root.hidden = true;
    this.line = el('p', 'cqt-line', this.root);
    this.line.setAttribute('role', 'status');
    this.text = el('span', 'cqt-text', this.line);
    this.foot = el('span', 'cqt-foot', this.line);
    renderHint(this.foot, [{ key: TIPS_KEY }, ' hides tips']);
    this.close = el('button', 'cqt-close', this.root);
    this.close.type = 'button';
    this.close.textContent = '\u00d7';
    this.close.setAttribute('aria-label', 'Hide tips');
    this.close.addEventListener('click', () => this.switch(false));
    this._onKey = event => {
      if (!isTipsKey(event) || !this.live || !(this.inputEnabled() || this.hud.deploy.open)) return;
      this.switch(!displaySettings().conquestTips);
    };
    eventTarget?.addEventListener?.('keydown', this._onKey);
  }

  /** A Conquest match is on (never Invasion, which has its own manual). */
  get live() { return !!this.hud.active && !!this.hud.cq && !this.hud.cq.invasion; }

  _track() {
    this.tracker = new TipTracker({ done: this.progress.done, onDone: () => { this.progress.done = [...this.tracker.done]; this._save(); } });
  }

  _save() { writeProgress(this.storage, TIPS_STORAGE_KEY, this.progress); }

  /** Enough matches played: off, until the player turns the tips on again. */
  _retire() {
    if (this.progress.off || this.progress.matches < MATCHES || !displaySettings().conquestTips) return;
    this.progress.off = true;
    this._save();
    setDisplaySetting('conquestTips', false);
  }

  /** The player's own switch. */
  switch(on) {
    setDisplaySetting('conquestTips', on);
    this._sync();
    this.toast = { until: this.clock() + TOAST_MS, text: on ? 'Tips are on.'
      : hintDevice() === 'keyboard' && tipsKeyFree() ? TIPS_HIDDEN : 'Tips hidden. CONQUEST TIPS in the display settings brings them back.' };
  }

  /** Follow the setting: turned on again, the tips start over. */
  _sync() {
    const off = !displaySettings().conquestTips;
    if (off === this.progress.off) return;
    this.progress = off ? { ...this.progress, off } : { done: [], matches: 0, off };
    this.counted = false;
    this.aliveMs = 0;
    this._track();
    this._save();
  }

  handleEvent(ev) {
    const id = String(this.selfId());
    const own = other => other != null && String(other) === id;
    if ((ev?.kind === 'hit' && ev.attacker !== ev.victim && (own(ev.victim) || own(ev.attacker)))
      || (ev?.kind === 'vehicle_hit' && (own(ev.attacker) || String(ev.vehicleId) === String(this.hud.seated?.row.id)))) this.tracker.fight(this.clock());
    const tip = tipDoneBy(ev, id);
    if (tip && this.live) this.tracker.finish(tip);
  }

  /** Once per frame; `hidden`: a replay or another surface owns the screen. */
  update({ camera = null, hidden = false } = {}) {
    const now = this.clock(), dt = this.at === null ? 0 : Math.min(500, now - this.at);
    this.at = now;
    const phase = this.hud._lastArgs?.match?.phase;
    // A rematch on the same connection is the next match.
    if (phase === 'post' && this.counted) { this.counted = false; this.aliveMs = 0; this._retire(); }
    this._sync();
    if (!this.progress.off || this.toast) {
      if (now - this.readAt >= READ_EVERY_MS) {
        this.readAt = now;
        this.situation = this.live ? readSituation(this.hud, { camera, visible: this.visible, ready: !hidden && (this.inputEnabled() || !!this.hud.deploy.open) })
          : { ready: false, alive: false, deploying: false };
      }
    }
    if (this.situation.alive && !this.progress.off && !this.counted) {
      this.aliveMs += dt;
      if (this.aliveMs >= MATCH_ALIVE_MS) { this.counted = true; this.progress.matches += 1; this._save(); }
    }
    if (this.toast && now >= this.toast.until) this.toast = null;
    const tip = this.progress.off ? null : this.tracker.update(now, this.situation);
    this._render(this.toast && this.live && !hidden ? this.toast : tip, tip);
  }

  _render(shown, tip) {
    if (this.root.hidden !== !shown) {
      this.root.hidden = !shown;
      if (shown) globalThis.document.body.dataset.cqTip = '1';
      else delete globalThis.document.body.dataset.cqTip;
    }
    if (!shown) { this.sig = ''; return; }
    // The deploy screen fills the window: the line stands in its header there.
    const place = this.situation.deploying ? this.hud.deploy.killer.parentNode : this.parent;
    if (this.root.parentNode !== place) place.appendChild(this.root);
    const device = hintDevice(), toast = shown === this.toast;
    // A rebind mid-tip redraws the caps.
    const caps = ['interact', 'spot', 'slot3', 'grenadeType', 'grenade'].map(action => bindingLabel(action)).join();
    const sig = toast ? shown.text : `${shown.id}|${device}|${caps}`;
    if (sig === this.sig) return;
    if (!toast && !this.sig.startsWith(`${shown.id}|`)) this.tipsShown += 1;
    this.sig = sig;
    renderHint(this.text, toast ? [shown.text] : shown.tip.text(shown.subject, device));
    this.root.dataset.tip = toast ? '' : tip.id;
    this.foot.hidden = !!toast || device !== 'keyboard' || this.tipsShown > 2 || !tipsKeyFree();
    this.close.hidden = !!toast || device === 'pad';
  }

  dispose() {
    this.eventTarget?.removeEventListener?.('keydown', this._onKey);
    delete globalThis.document.body.dataset.cqTip;
    this.root.remove();
    this.link.remove();
  }
}
