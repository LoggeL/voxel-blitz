/**
 * The litany on the HUD: a slim chip right under the panel with the defense lines (hud/index.js), after
 * docs/design/invasion/carnival-a-reference.jpg. While the team prepares, and for the first seconds of the wave, the rule
 * stands under the name; then only the name stays. What it says comes from the state; index.js decides when.
 */
const STYLESHEET = '/styles/invasion-x-litany.css';
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.2a1.9 1.9 0 0 1 1.9 1.9v.5c2.8.8 4.5 3.2 4.5 6.4v3.3c0 1.3.6 2.3 1.9 3.2v1.3H3.7v-1.3c1.3-.9 1.9-1.9 1.9-3.2V11c0-3.2 1.7-5.6 4.5-6.4v-.5A1.9 1.9 0 0 1 12 2.2Z"/><path d="M9.4 20.3h5.2a2.6 2.6 0 0 1-5.2 0Z"/></svg>';

export class LitanyChip {
  constructor(doc = globalThis.document) {
    this.doc = doc?.body && doc?.createElement ? doc : null;
    this.root = null;
    this.key = '';
    if (!this.doc) return;
    this.link = this.doc.createElement('link');
    this.link.rel = 'stylesheet';
    this.link.href = STYLESHEET;
    (this.doc.head ?? this.doc.body).appendChild(this.link);
    const make = (tag, className, parent) => { const node = this.doc.createElement(tag); node.className = className; parent?.appendChild(node); return node; };
    const root = this.root = make('div', 'inv-litany', null);
    root.hidden = true;
    root.setAttribute('role', 'status');
    const row = make('div', 'inv-litany-row', root);
    make('span', 'inv-litany-icon', row).innerHTML = BELL;
    this.label = make('span', 'inv-litany-label', row);
    this.name = make('b', 'inv-litany-name', row);
    this.extra = make('span', 'inv-litany-extra', row);
    this.word = make('i', '', this.extra);
    this.value = make('span', '', this.extra);
    this.rule = make('div', 'inv-litany-rule', root);
  }

  /** Under the lines panel as soon as the HUD stands. */
  _place() {
    if (this.root.parentNode) return true;
    const lines = this.doc.querySelector?.('.inv-hud .inv-lines');
    if (!lines?.parentNode) return false;
    lines.parentNode.insertBefore(this.root, lines.nextSibling);
    return true;
  }

  /** `view` = { tone: 'next' | 'on' | 'done', label, name, rule, word, extra } or null; `word` goes before `extra` where there is room. */
  render(view) {
    const root = this.root;
    if (!root) return;
    const key = view ? `${view.tone}|${view.label}|${view.name}|${view.rule}|${view.word}|${view.extra}|${view.hot ? 1 : 0}` : '';
    if (key === this.key) return;
    if (view && !this._place()) return;
    this.key = key;
    root.hidden = !view;
    if (!view) return;
    root.dataset.tone = view.tone;
    root.dataset.hot = view.hot ? 'true' : 'false';
    this.label.textContent = view.label;
    this.name.textContent = view.name;
    this.word.textContent = view.extra && view.word ? `${view.word} ` : '';
    this.value.textContent = view.extra ?? '';
    this.extra.hidden = !view.extra;
    this.rule.textContent = view.rule ?? '';
    this.rule.hidden = !view.rule;
  }

  dispose() {
    this.root?.remove();
    this.link?.remove();
    this.root = null;
  }
}
