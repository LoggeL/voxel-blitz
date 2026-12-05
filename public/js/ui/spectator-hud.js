import { bindingLabel, hintDevice } from '../keybindings.js';
import { el } from './hud-support.js';

/** Presentation-only spectator and respawn overlay. */
export class SpectatorHud {
  constructor() {
    this.dom = {};
    this.onCycle = null;
    this.suppressed = false;
    this._state = {};
  }

  /**
   * Conquest replaces this overlay with its deploy screen (ConquestHud): while
   * suppressed the overlay stays hidden whatever the spectator camera reports.
   */
  setSuppressed(suppressed) {
    const next = !!suppressed;
    if (next === this.suppressed) return;
    this.suppressed = next;
    this.setState(this._state);
  }

  build(hud) {
    this.dom.root?.remove();
    const root = el('section', 'vb-spectator hidden', hud, 'spectator-overlay');
    root.setAttribute('aria-live', 'polite');

    const respawn = el('div', 'vb-spectator-respawn', root, 'spectator-respawn');
    const label = el('div', 'vb-spectator-label', root, 'spectator-label');
    label.textContent = 'SPECTATING';
    const target = el('div', 'vb-spectator-target', root, 'spectator-target');
    const hint = el('div', 'vb-spectator-hint', root, 'spectator-hint');

    const controls = el('div', 'vb-spectator-controls', root);
    const previous = el('button', 'vb-spectator-cycle', controls, 'spectator-previous');
    previous.type = 'button';
    previous.setAttribute('aria-label', 'Spectate previous player');
    const next = el('button', 'vb-spectator-cycle', controls, 'spectator-next');
    next.type = 'button';
    next.setAttribute('aria-label', 'Spectate next player');
    previous.addEventListener('click', () => this.onCycle?.(-1));
    next.addEventListener('click', () => this.onCycle?.(1));

    this.dom = { root, respawn, label, target, hint, controls, previous, next };
    this._syncCycleLabels(hintDevice());
    return root;
  }

  /** Bound keys on keyboard; touch taps the buttons and pads have no cycle binding. */
  _syncCycleLabels(device) {
    const keys = device === 'keyboard';
    this.dom.previous.textContent = `‹ ${keys ? bindingLabel('spectatePrevious') : 'PREV'}`;
    this.dom.next.textContent = `${keys ? bindingLabel('spectateNext') : 'NEXT'} ›`;
  }

  setup({ onCycle } = {}) {
    this.onCycle = typeof onCycle === 'function' ? onCycle : null;
  }

  setState(state = {}) {
    this._state = state;
    const dom = this.dom;
    if (!dom.root) return;
    const active = state.active === true && !this.suppressed && state.suppressed !== true;
    dom.root.dataset.suppressed = String(this.suppressed);
    dom.root.classList.toggle('hidden', !active);
    dom.root.classList.toggle('is-killcam', !!state.killCam);
    // Bastion solo return: the target and hint lines would only say nobody is left (mode-hud.css).
    dom.root.classList.toggle('is-solo-return', !!state.soloReturn);
    dom.respawn.textContent = String(state.respawnText || 'RESPAWNING');
    if (dom.label) dom.label.textContent = state.killCam ? 'KILL CAM' : 'SPECTATING';
    dom.target.textContent = state.hasTarget ? String(state.targetName || 'OPERATOR') : 'NO LIVING PLAYERS';
    const device = hintDevice();
    // Touch keeps it short: the buttons below already read PREV and NEXT.
    const others = !state.canCycle ? ''
      : device === 'keyboard' ? ` · ${bindingLabel('spectatePrevious')} / ${bindingLabel('spectateNext')} TO SPECTATE OTHERS`
        : device === 'touch' ? ' · PREV\u00a0/\u00a0NEXT FOR OTHERS' : '';
    const orbit = { keyboard: 'MOUSE TO ORBIT', touch: 'DRAG TO LOOK', pad: 'RIGHT STICK TO ORBIT' }[device];
    dom.hint.textContent = state.killCam
      ? `YOUR KILLER${others}`
      : state.hasTarget
        ? `${state.teamOnly ? 'FOLLOWING LIVING TEAMMATE' : 'FOLLOWING LIVING PLAYER'} · ${orbit}`
        : (state.teamOnly ? 'NO LIVING TEAMMATES' : 'WAITING FOR A LIVING PLAYER');
    this._syncCycleLabels(device);
    dom.controls.style.display = state.canCycle ? 'flex' : 'none';
  }

  reset() {
    this.setState({ active: false });
  }

  dispose() {
    this.dom.root?.remove();
    this.dom = {};
    this.onCycle = null;
    this.suppressed = false;
    this._state = {};
  }
}
