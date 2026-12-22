// After-action report on the Invasion win / lose screen, between the result headline and the debrief
// (design: docs/design/invasion/results-c-reference.png). It draws `match.conquest.invasion.report`,
// which the server sends on the result screen only, into the shared match result panel.
import { unitIcon } from '../unit-names.js';
import { reportModel } from './model.js';

export function create() {
  const doc = globalThis.document;
  if (!doc?.createElement || !doc.head) return {};
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-report.css';
  doc.head.appendChild(link);
  let root = null, model = null, key = '';

  const node = (tag, cls, parent, text) => {
    const out = doc.createElement(tag);
    if (cls) out.className = cls;
    if (text != null) out.textContent = text;
    parent?.appendChild(out);
    return out;
  };

  function render() {
    const section = node('section', 'vb-inv-report');
    section.setAttribute('aria-label', 'After-action report');
    node('h3', 'vb-inv-report-title', section, 'AFTER-ACTION REPORT');

    const waves = node('div', 'vb-inv-report-waves', section);
    node('span', 'vb-inv-report-label', waves, 'WAVES SURVIVED');
    const pips = node('span', 'vb-inv-report-pips', waves);
    pips.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < model.waves; i++) node('i', i < model.survived ? 'is-done' : '', pips);
    // The encore (extras/encore) goes on behind the twelve.
    if (model.extra) node('em', 'vb-inv-report-encore', pips, `+${model.extra} ENCORE`);
    node('strong', 'vb-inv-report-waves-value', waves, model.wavesText);

    const stats = node('dl', 'vb-inv-report-stats', section);
    for (const stat of model.stats) {
      const cell = node('div', '', stats);
      cell.dataset.stat = stat.id;
      node('dt', '', cell, stat.label);
      node('dd', '', cell, stat.value);
    }

    if (model.units.length) {
      const list = node('ul', 'vb-inv-report-units', section);
      for (const unit of model.units) {
        const card = node('li', unit.titan ? 'is-titan' : '', list);
        card.dataset.unit = unit.id;
        const icon = unitIcon(unit.id, 'var(--inv-report-icon)', doc);
        if (icon) node('span', 'vb-inv-report-icon', card).appendChild(icon);
        node('span', 'vb-inv-report-unit-name', card, unit.name);
        node('strong', '', card, unit.count);
      }
    } else node('p', 'vb-inv-report-none', section, 'NO HOSTILES DESTROYED');

    if (model.best) {
      const best = node('div', 'vb-inv-report-best', section);
      node('span', 'vb-inv-report-label', best, model.best.bot ? 'BEST SOLDIER' : 'BEST PLAYER');
      node('strong', '', best, model.best.name);
      for (const text of [model.best.kills, model.best.titans, model.best.built]) if (text) node('span', 'vb-inv-report-best-stat', best, text);
    }
    for (const row of model.style) {
      const line = node('div', 'vb-inv-report-best vb-inv-report-style', section);
      line.dataset.style = row.id;
      node('span', 'vb-inv-report-label', line, row.label);
      node('strong', '', line, row.value);
      node('span', 'vb-inv-report-best-stat', line, row.name);
    }
    return section;
  }

  function drop() {
    root?.remove();
    root = model = null;
    key = '';
  }

  return {
    onState(state, match) {
      const report = match?.phase === 'post' ? state?.report ?? null : null;
      if (!report) { if (model) drop(); return; }
      const next = JSON.stringify(report);
      if (next === key) return;
      drop();
      key = next;
      model = reportModel(report);
    },
    update() {
      // The HUD builds the result screen itself and may rebuild it: attach to whichever panel is live.
      if (!model || root?.isConnected) return;
      const hero = doc.querySelector('#match-result-screen .vb-match-result-hero');
      if (!hero) return;
      root ??= render();
      hero.after(root);
    },
    dispose() {
      drop();
      link.remove();
    },
  };
}
