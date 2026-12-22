// The coaching checklist DOM. On desktop only the step that is due shows; in the touch layout it is a pill with
// that step which opens the whole list on tap (public/styles/invasion-tutorial.css).
import { bindingLabel } from '../../keybindings.js';
import { STEPS } from './steps.js';

const FLASH_MS = 1400;
const TOAST_MS = 4500;

export class TutorialView {
  /** onDismiss(): the close button was pressed. */
  constructor(doc, parent, { onDismiss = () => {} } = {}) {
    this.doc = doc;
    this.key = '';
    this.flash = new Map();   // step id -> time the tick highlight ends
    this.toastUntil = 0;
    const el = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    };
    this.el = el;

    this.root = el('section', 'vbi-tut');
    this.root.setAttribute('aria-label', 'Invasion field manual');
    this.root.hidden = true;
    const head = el('div', 'vbi-tut-head');
    this.toggle = el('button', 'vbi-tut-toggle');
    this.toggle.type = 'button';
    this.toggle.setAttribute('aria-expanded', 'false');
    this.count = el('span', 'vbi-tut-count');
    this.now = el('span', 'vbi-tut-now');
    this.toggle.append(el('span', 'vbi-tut-title', 'FIELD MANUAL'), this.count, this.now);
    this.toggle.addEventListener('click', () => this.setExpanded(!this.expanded));
    this.close = el('button', 'vbi-tut-close', '×');
    this.close.type = 'button';
    this.close.setAttribute('aria-label', 'Dismiss tips');
    this.close.addEventListener('click', () => onDismiss());
    head.append(this.toggle, this.close);

    const bar = el('div', 'vbi-tut-bar');
    this.fill = el('i');
    bar.append(this.fill);

    this.list = el('ol', 'vbi-tut-list');
    this.items = new Map();
    for (const step of STEPS) {
      const item = el('li', 'vbi-tut-step');
      item.dataset.step = step.id;
      const text = el('div', 'vbi-tut-text');
      const how = el('span', 'vbi-tut-how');
      text.append(el('b', null, step.title), how);
      item.append(el('i', 'vbi-tut-mark'), text);
      this.list.append(item);
      this.items.set(step.id, { item, how, step });
    }
    const foot = el('div', 'vbi-tut-foot');
    foot.append(el('kbd', null, 'O'), el('span', null, 'hide tips'));
    this.root.append(head, bar, this.list, foot);

    this.toast = el('div', 'vbi-tut-toast');
    this.toast.setAttribute('role', 'status');
    this.toast.hidden = true;
    parent.append(this.root, this.toast);
    this.expanded = false;
  }

  setExpanded(value) {
    this.expanded = !!value;
    this.root.classList.toggle('is-expanded', this.expanded);
    this.toggle.setAttribute('aria-expanded', String(this.expanded));
  }

  ticked(id, now) { this.flash.set(id, now + FLASH_MS); }

  showToast(text, now) {
    this.toast.textContent = text;
    this.toastUntil = now + TOAST_MS;
  }

  hideToast() {
    this.toastUntil = 0;
    this.toast.hidden = true;
  }

  _how(node, parts) {
    node.textContent = '';
    for (const part of parts) node.append(typeof part === 'string' ? this.doc.createTextNode(part) : this.el('kbd', null, part.bind ? bindingLabel(part.bind) : part.key));
  }

  /** m: { visible, done: Set, current: id | null, device, alert: string | null } */
  render(now, m) {
    const toastOn = now < this.toastUntil;
    if (this.toast.hidden === toastOn) this.toast.hidden = !toastOn;
    if (this.root.hidden === !!m.visible) this.root.hidden = !m.visible;
    if (!m.visible) return;
    for (const [id, until] of this.flash) if (now >= until) this.flash.delete(id);
    const device = this.items.values().next().value.step.how[m.device] ? m.device : 'keyboard';
    // The bound caps are part of the key: a rebind mid-match redraws the hint.
    const caps = [bindingLabel('buy'), bindingLabel('reload')].join();
    const key = [[...m.done].join(), m.current, device, caps, m.alert ?? '', [...this.flash.keys()].join()].join('|');
    if (key === this.key) return;
    this.key = key;
    let done = 0;
    for (const [id, { item, how, step }] of this.items) {
      const state = m.done.has(id) ? 'done' : id === m.current ? 'current' : 'todo';
      if (state === 'done') done++;
      item.dataset.state = state;
      item.classList.toggle('is-just', this.flash.has(id));
      item.classList.toggle('is-alert', state === 'current' && id === 'fallback' && !!m.alert);
      if (state === 'current') {
        if (id === 'fallback' && m.alert) how.textContent = m.alert;
        else this._how(how, step.how[device]);
      } else how.textContent = '';
    }
    const total = this.items.size;
    this.count.textContent = `${done}/${total}`;
    this.fill.style.width = `${Math.round(done / total * 100)}%`;
    const current = m.current ? this.items.get(m.current) : null;
    this.now.textContent = current ? current.step.title : 'All done. Hold the line.';
    this.root.classList.toggle('is-complete', done === total);
  }

  dispose() {
    this.root.remove();
    this.toast.remove();
  }
}
