// SYSTEM CHECK: one panel for the main menu and the in-match settings. Loaded on the first click.
import { loadCssChunk } from '../boot/asset-url.js';
import { setGraphicsQuality } from '../engine/graphics-quality.js';
import { setDynamicResolution } from '../engine/adaptive-resolution.js';
import { setFpsMode } from '../engine/frame-rate.js';
import { createBenchContext, releaseBenchContext } from '../diagnostics/gpu-bench.js';
import { loadGovernorModule, readMachine } from '../diagnostics/machine.js';
import { matchRecorder } from '../diagnostics/match-recorder.js';
import { addRecording, runSystemCheck } from '../diagnostics/run.js';
import { describeMachine, describeRows, formatReport, judge } from '../diagnostics/verdict.js';
import { fetchBuildLabel } from './menu-chrome.js';
import { el } from './menu-constants.js';

/** The settings dialog reads these two selects only when it is built. */
const syncSelect = (id, value) => { const select = document.getElementById(id); if (select) select.value = value; };
const APPLY = Object.freeze({
  tier: (value) => setGraphicsQuality(value),
  dynamicResolution: (value) => { setDynamicResolution(value); syncSelect('settings-dynamic-resolution', value ? '1' : '0'); },
  fps: (value) => setFpsMode(value),
  performance: (value) => { void loadGovernorModule().then(module => module?.setPerformanceMode(value)); syncSelect('settings-performance-mode', value); },
});
const PRIVACY = 'Nothing is sent. The report stays in this tab until you copy it.';

class SystemCheckPanel {
  constructor() {
    this.report = null;
    this.run = null; // the AbortController of a running check
    this.recording = null; // the ConnectionDiagnostics of a running match recording
    this.match = null;
    this.padHeld = {};
  }

  /**
   * `match` only inside one: { check, getNet, getContext, resume } from the settings dialog.
   * `onApply` runs after a step changed a setting.
   */
  open({ navigation = null, opener = null, match = null, onApply = () => {} } = {}) {
    this._build();
    Object.assign(this, { navigation, opener, match, onApply });
    if (!this.dialog.open) this.dialog.showModal();
    navigation?.open(this, () => this.close());
    // In a match a result from the menu is old news; what counts there is the recording.
    if (this.report && (!match || this.report.match)) this._showResult(); else this._showIdle();
    if (!this.polling) { this.polling = true; this._pollPad(); }
    return this;
  }

  close() {
    this.run?.abort();
    this.navigation?.close(this);
    if (!this.dialog?.open) return;
    this.dialog.close();
    if (this.opener?.isConnected) this.opener.focus();
  }

  _build() {
    if (this.dialog) return;
    void loadCssChunk('check');
    const dialog = this.dialog = el('dialog', 'vb-check', document.body, 'system-check');
    dialog.setAttribute('aria-labelledby', 'system-check-title');
    const body = this.body = el('div', 'vb-check-body', dialog);
    el('span', 'vb-check-kicker', body).textContent = 'SYSTEM CHECK';
    this.title = el('h2', '', body, 'system-check-title');
    this.text = el('p', 'vb-check-text', body);
    this.text.setAttribute('role', 'status');
    this.progress = el('progress', '', body);
    this.progress.max = 1;
    this.progress.setAttribute('aria-label', 'System check progress');
    this.steps = el('ol', 'vb-check-steps', body);
    this.rows = el('dl', 'vb-check-rows', body);
    this.machine = el('p', 'vb-check-note', body);
    this.copyText = el('textarea', '', body);
    this.copyText.readOnly = true;
    this.copyText.rows = 7;
    this.copyText.setAttribute('aria-label', 'System check report');
    const foot = el('div', 'vb-check-foot', dialog);
    this.actions = el('div', 'vb-check-actions', foot);
    this.note = el('p', 'vb-check-note', foot);
    this.note.setAttribute('aria-live', 'polite');
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); this.close(); });
    // The match and the menu behind listen for the same keys.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden || !this.run) return;
      this.run.abort();
      this._showIdle('The check stopped because this tab went to the background. Keep it in front for the 30 seconds.');
    });
  }

  /** `buttons`: [label, handler, primary]. The first one gets the focus. */
  _show(state, { title, text, buttons, note = PRIVACY }) {
    this.dialog.dataset.state = state;
    this.title.textContent = title;
    this.text.textContent = text;
    this.note.textContent = note;
    this.actions.replaceChildren();
    for (const [label, handler, primary] of buttons) {
      const button = el('button', `vb-check-btn${primary ? ' is-primary' : ''}`, this.actions);
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', handler);
    }
    this.actions.firstElementChild?.focus({ preventScroll: true });
    this.body.scrollTop = 0;
  }

  _showIdle(notice = '') {
    this.report = null;
    const recording = !!this.recording?.running;
    const start = [this.match ? 'CHECK NOW' : 'START CHECK', () => void this.start(), !this.match];
    const close = ['CLOSE', () => this.close(), false];
    this._show('idle', {
      title: recording ? 'RECORDING YOUR MATCH' : 'WHAT SLOWS YOUR GAME DOWN?',
      text: recording ? 'Play on. The result is here as soon as the 60 seconds are over.'
        : notice || (this.match
          ? 'Record 60 seconds of this match while it runs badly: start, play on, then open this panel again. Or check connection, server and the match so far right now. The benchmark of your computer runs from the main menu.'
          : 'Measures your computer, your connection and the game server, and tells you what to change. Takes 30 seconds; keep this tab in front.'),
      buttons: recording ? [['BACK TO THE MATCH', () => this._resume(), true], close]
        : this.match ? [['RECORD THE MATCH', () => void this.record(), true], start, close] : [start, close],
    });
  }

  async start() {
    if (this.run) return;
    const run = this.run = new AbortController();
    this.progress.value = 0;
    this._show('running', { title: 'MEASURING', text: '', buttons: [['STOP', () => { run.abort(); this._showIdle(); }, false]] });
    const report = await runSystemCheck({ signal: run.signal, build: await fetchBuildLabel(), inMatch: !!this.match, known: this.lastRun, onProgress: (share, label) => {
      if (run.signal.aborted) return;
      this.progress.value = share;
      if (this.text.textContent !== label) this.text.textContent = label;
    } });
    if (this.run === run) this.run = null;
    if (!report || run.signal.aborted) return;
    this.report = report;
    if (this.dialog.open) this._showResult();
  }

  /** The bad moment itself: the 60 s connection check of the match plus its frame times. */
  async record() {
    const { check, getNet, getContext } = this.match;
    const base = this.lastRun ?? { build: await fetchBuildLabel(), at: new Date().toISOString(), machine: await this._readMachine() };
    if (!check.start(getNet(), getContext(), document.hidden)) {
      this.note.textContent = 'The match is not connected right now.';
      return;
    }
    this.recording = check;
    matchRecorder.begin({ settleMs: 0 });
    const update = check.onChange;
    check.onChange = () => {
      update();
      if (check.running) return;
      check.onChange = update;
      this.report = addRecording(base, check.report, matchRecorder.summary());
      this.recording = null;
      if (this.dialog.open && !this.run) this._showResult();
    };
    this._resume();
  }

  async _readMachine() {
    const gl = createBenchContext();
    try { return await readMachine(gl); } finally { releaseBenchContext(gl); }
  }

  _resume() {
    const resume = this.match?.resume;
    this.close();
    resume?.();
  }

  _showResult() {
    const { report } = this;
    if (!report.match?.recorded) this.lastRun = report;
    const verdict = judge(report);
    this.copyText.hidden = true;
    this.steps.replaceChildren();
    for (const step of verdict.steps) {
      const item = el('li', '', this.steps);
      el('span', '', item).textContent = step.text;
      if (!step.action) continue;
      const apply = el('button', 'vb-check-btn', item);
      apply.type = 'button';
      apply.textContent = step.action.label;
      apply.addEventListener('click', () => {
        APPLY[step.action.id](step.action.value);
        apply.textContent = 'DONE';
        apply.disabled = true;
        this.onApply();
      });
    }
    this.rows.replaceChildren();
    for (const { label, text, word, rating } of describeRows(report, verdict.ratings)) {
      const row = el('div', '', this.rows);
      el('dt', '', row).textContent = label;
      el('dd', '', row).textContent = text;
      const badge = el('dd', 'vb-check-word', row);
      badge.textContent = word;
      if (rating !== null) badge.dataset.rating = rating;
    }
    this.machine.textContent = describeMachine(report.machine);
    this._show('result', { title: verdict.title, text: verdict.text, buttons: [
      ['COPY REPORT', () => void this.copy(formatReport(report, verdict)), true],
      ['RUN AGAIN', () => (this.match ? this._showIdle() : void this.start()), false],
      ['CLOSE', () => this.close(), false]] });
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.note.textContent = 'Copied. Paste it into your chat.';
    } catch {
      // No clipboard on plain http or without permission: the old way, and the text stays selectable.
      this.copyText.hidden = false;
      this.copyText.value = text;
      this.copyText.focus();
      this.copyText.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { /* the player copies by hand */ }
      this.note.textContent = copied ? 'Copied. Paste it into your chat.' : 'Copy the selected text by hand and paste it into your chat.';
    }
  }

  /** Controller: D-pad or left stick moves between the buttons, A presses, B closes. */
  _pollPad() {
    if (!this.dialog.open) { this.polling = false; return; }
    requestAnimationFrame(() => this._pollPad());
    const pad = Array.from(navigator.getGamepads?.() || []).find(entry => entry?.connected);
    if (!pad) return;
    const down = (index) => !!pad.buttons[index]?.pressed;
    const [x = 0, y = 0] = pad.axes;
    const now = { a: down(0), b: down(1), next: down(13) || down(15) || y > 0.6 || x > 0.6, back: down(12) || down(14) || y < -0.6 || x < -0.6 };
    const pressed = (key) => now[key] && !this.padHeld[key];
    const buttons = [...this.dialog.querySelectorAll('button:not(:disabled)')];
    if (pressed('b')) this.close();
    else if (pressed('a')) document.activeElement?.click?.();
    else if (pressed('next') || pressed('back')) {
      const at = buttons.indexOf(document.activeElement);
      buttons[(at + (pressed('next') ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    }
    this.padHeld = now;
  }
}

const panel = new SystemCheckPanel();
export const openSystemCheck = (options) => panel.open(options);
/** Name of the in-match entry. */
export const systemCheckLabel = () => (panel.recording?.running ? 'CHECK IS RECORDING' : panel.report?.match?.recorded ? 'CHECK RESULT READY' : 'SYSTEM CHECK');
