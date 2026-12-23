/**
 * Team pings (docs/pings.md): the spot key marks what the crosshair is on, the
 * comm rose key held opens six calls. Team Deathmatch, Search and Destroy and
 * Bastion only; the kinds, limits and the wire rows live in shared/pings.js,
 * and the server decides what was pinged. A mark is a glyph, a caption and a
 * distance in the world, pinned to the screen edge while it is out of view.
 * The rose and the camera math are Conquest's. Styles: styles/team-pings.css.
 */
import { CONQUEST_TOUCH_EVENT } from '../engine/touch-controls.js';
import { isTypingTarget, matchesBinding } from '../keybindings.js';
import { PING_ANSWERS, PING_ROSES, hasPings, pingLabel, readPings } from '../../../shared/pings.js';
import { CommRose } from './conquest/comm-rose.js';
import { PAD_ROSE_HOLD_MS } from './conquest/comms-state.js';
import { svgIcon } from './conquest/icons.js';
import { cameraPosition, clampToEdge, createProjector } from './conquest/projection.js';
import { el } from './hud-support.js';

const ICONS = Object.freeze({ enemy: 'target', place: 'event', site: 'flag', bomb: 'bomb', going: 'flag', help: 'revive', defend: 'defend', repair: 'repair', yes: 'yes', no: 'no' });
/** A mark stands this far over the pinged point (m): over a head, or just off the ground. */
const LIFT = Object.freeze({ enemy: 2.1, help: 2.2 });
const FADE_MS = 1200;
const INSETS = Object.freeze({ top: 110, bottom: 130, left: 56, right: 56 });
const INSETS_TOUCH = Object.freeze({ top: 130, bottom: 170, left: 34, right: 34 });
const INSETS_TOUCH_LANDSCAPE = Object.freeze({ top: 84, bottom: 70, left: 190, right: 190 });
const clock = () => performance.now();

export class TeamPingsHud {
  /** The HUD for `mode`, or null in a mode without pings. */
  static create(parent, options) { return hasPings(options?.mode) ? new TeamPingsHud(parent, options) : null; }

  /**
   * @param {object} options
   * @param {(handler: (message: object) => void) => (() => void)} options.subscribe the client's `pings` frames
   * @param {(call: string|null) => void} options.onPing send a ping: null for the crosshair, else a call
   * @param {(capture: object|null) => void} [options.onCapture] take the aim while the rose is up
   * @param {(line: {id: string, text: string}) => void} [options.onLine] one line for the feed
   * @param {() => void} [options.onSound] the quiet cue of a new ping
   * @param {(id: string) => {x:number,y:number,z:number}|null} [options.positionOf] where a player is drawn
   */
  constructor(parent, { mode, subscribe = null, onPing = () => {}, onCapture = () => {}, onLine = () => {}, onSound = () => {},
    inputEnabled = () => true, selfId = () => null, positionOf = () => null, eventTarget = globalThis.window } = {}) {
    Object.assign(this, { onPing, onCapture, onLine, onSound, inputEnabled, selfId, positionOf, eventTarget });
    const doc = globalThis.document;
    this.link = el('link', '', doc.head);
    this.link.rel = 'stylesheet';
    this.link.href = '/styles/team-pings.css';
    this.root = el('div', 'vb-team-pings', parent);
    doc.body.dataset.pings = mode;
    this.calls = PING_ROSES[mode].map(kind => ({ kind, label: pingLabel(kind), icon: ICONS[kind], enabled: true, note: '' }));
    this.rose = new CommRose(this.root, { onPick: segment => this.onPing(segment.kind), onClose: () => this.onCapture(null) });
    /** seq -> {ping, ends, mark}: the last list the server sent. */
    this.pings = new Map();
    this.alive = false;
    this.padAt = null;
    this.unsubscribe = subscribe?.(message => this.receive(message)) ?? null;
    this._keyDown = event => this._key(event, true);
    this._keyUp = event => this._key(event, false);
    this._blur = () => this.rose.close();
    this._touch = event => {
      if (event?.detail?.action === 'spot') this.ping();
      else if (event?.detail?.action === 'comms' && !this.rose.close()) this.openRose('tap');
    };
    // Capture phase, as in the Conquest HUD: Input prevents the default of every bound key.
    eventTarget?.addEventListener?.('keydown', this._keyDown, true);
    eventTarget?.addEventListener?.('keyup', this._keyUp, true);
    eventTarget?.addEventListener?.('blur', this._blur);
    eventTarget?.addEventListener?.(CONQUEST_TOUCH_EVENT, this._touch);
  }

  get ready() { return this.alive && this.inputEnabled(); }

  _key(event, down) {
    if (!down) {
      if (matchesBinding(event, 'commRose') && this.rose.open && this.rose.mode === 'hold') this.rose.pick();
      return;
    }
    if (event.repeat || event.defaultPrevented || isTypingTarget(event.target)) return;
    if (event.key === 'Escape' && this.rose.close()) return;
    if (matchesBinding(event, 'commRose')) this.openRose('hold');
    else if (matchesBinding(event, 'spot')) this.ping();
  }

  /** D-pad right as in Conquest: a tap pings, a hold opens the rose. `blocked` while the button opens the armory. */
  padInput({ pressed = null, held = null, blocked = false } = {}) {
    if (!pressed || !held || blocked || (!this.ready && !this.rose.open)) { this.padAt = null; return; }
    if (pressed.buy) this.padAt = clock();
    if (this.padAt === null) return;
    if (held.buy) {
      if (!this.rose.open && clock() - this.padAt >= PAD_ROSE_HOLD_MS) this.openRose('hold');
      return;
    }
    this.padAt = null;
    if (this.rose.open) this.rose.pick();
    else this.ping();
  }

  ping() {
    if (!this.ready || this.rose.open) return false;
    this.onPing(null);
    return true;
  }

  openRose(mode) {
    if (!this.ready || this.rose.open) return false;
    this.rose.show({ segments: this.calls }, { mode });
    this.onCapture({
      move: (dx, dy) => this.rose.steer(dx, dy),
      stick: (x, y) => this.rose.stick(x, y),
      press: button => (button === 0 ? this.rose.pick() : this.rose.close()),
    });
    return true;
  }

  /** The team's whole list. What was not in the one before is new: one cue, and a line for the feed. */
  receive(message, now = clock()) {
    const before = this.pings, me = String(this.selfId() ?? '');
    this.pings = new Map();
    let fresh = false;
    for (const ping of readPings(message)) {
      const known = before.get(ping.seq);
      before.delete(ping.seq);
      this.pings.set(ping.seq, { ping, ends: now + ping.left, mark: known?.mark ?? null });
      if (known) continue;
      fresh = true;
      // The own mark is its own answer; a call for help and YES / NO leave none on the own screen.
      if (ping.by !== me || !this._marked(ping)) this.onLine({ id: ping.by, text: pingLabel(ping.kind, ping.note) });
    }
    for (const { mark } of before.values()) mark?.root.remove();
    if (fresh) this.onSound();
  }

  /** Whether a ping gets a mark on this screen. */
  _marked(ping) { return !PING_ANSWERS.includes(ping.kind) && !(ping.kind === 'help' && ping.by === String(this.selfId() ?? '')); }

  /** Once per frame, after the camera moved. `hidden` during a replay and on the result screen. */
  update({ camera, alive = false, hidden = false, touch = false, now = clock(), width = globalThis.innerWidth, height = globalThis.innerHeight } = {}) {
    this.alive = alive && !hidden;
    if (!this.ready) this.rose.close();
    if (this.root.hidden !== hidden) this.root.hidden = hidden;
    if (hidden || !this.pings.size) return;
    const projector = createProjector(camera, width, height), eye = cameraPosition(camera);
    if (!projector || !eye) return;
    const insets = !touch ? INSETS : width > height ? INSETS_TOUCH_LANDSCAPE : INSETS_TOUCH;
    for (const entry of this.pings.values()) {
      const { ping, ends } = entry, left = ends - now;
      if (!this._marked(ping)) continue;
      if (left <= 0) {
        entry.mark?.root.remove();
        entry.mark = null;
        continue;
      }
      const mark = entry.mark ??= this._mark(ping);
      // A call for help stays over the caller, whom the team sees anyway.
      const at = (ping.kind === 'help' ? this.positionOf(ping.by) : null) ?? ping.at;
      const spot = clampToEdge(projector.project(at.x, at.y + (LIFT[ping.kind] ?? 0.35), at.z), width, height, insets);
      const distance = `${Math.round(Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z))} M`;
      if (mark.distance.textContent !== distance) mark.distance.textContent = distance;
      const edge = String(spot.edge);
      if (mark.root.dataset.edge !== edge) mark.root.dataset.edge = edge;
      mark.root.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;
      mark.root.style.opacity = Math.min(1, left / FADE_MS).toFixed(2);
    }
  }

  _mark(ping) {
    const root = el('div', 'tp-mark', this.root);
    root.dataset.kind = ping.kind;
    const body = el('div', 'tp-body', root);
    const text = el('span', 'tp-text', body);
    el('b', '', text).textContent = pingLabel(ping.kind, ping.note);
    const distance = el('span', 'tp-distance', text);
    const icon = svgIcon(globalThis.document, ICONS[ping.kind], 'tp-glyph');
    if (icon) body.appendChild(icon);
    return { root, distance };
  }

  dispose() {
    this.unsubscribe?.();
    this.rose.close();
    this.eventTarget?.removeEventListener?.('keydown', this._keyDown, true);
    this.eventTarget?.removeEventListener?.('keyup', this._keyUp, true);
    this.eventTarget?.removeEventListener?.('blur', this._blur);
    this.eventTarget?.removeEventListener?.(CONQUEST_TOUCH_EVENT, this._touch);
    this.root.remove();
    this.link.remove();
    delete globalThis.document.body.dataset.pings;
  }
}
