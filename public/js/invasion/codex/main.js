// Iron Choir codex page (public/invasion-codex.html): roster, turntable, dossier.
// The text and numbers work without WebGL; the 3D stage is loaded on top and may fail on its own.
import { unitIcon } from '../unit-names.js';
import { UNIT_DEFS, ARMOR_FACTOR, ARMOR_ORDER, INVASION_RULES, copyFor, markedZones, zoneEffect, bossNote, fmt, percent } from './data.js';

const $ = (selector) => document.querySelector(selector);
function el(tag, className, parent, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
}

const YAW_START = Math.PI - 0.62;
const SPIN = 0.32;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const view = {
  id: null, def: null, yaw: YAW_START, mode: 'idle', spin: !reducedMotion.matches, zones: true, figure: false,
  dragUntil: 0, callouts: [],
};

const roster = $('#codex-roster');
const cards = new Map();
const thumbs = new Map();

function numberOf(def) {
  return String(UNIT_DEFS.indexOf(def) + 1).padStart(2, '0');
}

function buildRoster() {
  for (const def of UNIT_DEFS) {
    const card = el('button', 'cx-card', roster);
    card.type = 'button';
    card.dataset.id = def.id;
    card.dataset.armor = def.armor;
    card.setAttribute('aria-label', `${def.name}, ${copyFor(def).role}, ${def.armor} armor, ${def.static ? 'emplacement' : `from wave ${def.unlockWave}`}`);
    const canvas = el('canvas', 'cx-thumb', card);
    canvas.setAttribute('aria-hidden', 'true');
    el('span', 'cx-card-index', card, numberOf(def));
    el('span', 'cx-card-wave', card, def.static ? '--' : `W${String(def.unlockWave).padStart(2, '0')}`);
    el('span', 'cx-card-name', card, def.name);
    // Beside the thumbnail, so long names keep the full width of the card.
    const cardIcon = unitIcon(def.id, '16px');
    if (cardIcon) {
      Object.assign(cardIcon.style, { position: 'absolute', top: '20px', right: '5px', margin: '0', opacity: '.75', pointerEvents: 'none' });
      card.append(cardIcon);
    }
    el('span', 'cx-chip', card, def.armor).dataset.armor = def.armor;
    card.addEventListener('click', () => select(def.id, true));
    cards.set(def.id, card);
    thumbs.set(def.id, { canvas, ctx: canvas.getContext('2d'), w: 0, h: 0, visible: true, phase: UNIT_DEFS.indexOf(def) * 0.37 });
  }
  $('#codex-count').textContent = String(UNIT_DEFS.length);
}

function renderDossier(def) {
  const copy = copyFor(def);
  $('#codex-index').textContent = `${numberOf(def)} / ${UNIT_DEFS.length}`;
  $('#codex-name').textContent = def.name;
  const nameIcon = unitIcon(def.id, '1em');
  if (nameIcon) {
    nameIcon.style.verticalAlign = '-.08em';
    $('#codex-name').prepend(nameIcon);
  }
  $('#codex-role').textContent = copy.role;
  $('#codex-blurb').textContent = copy.blurb;
  const note = bossNote(def);
  const badge = $('#codex-badge');
  badge.hidden = !note;
  badge.textContent = note;

  $('#codex-hp').textContent = fmt(def.hp);
  const factor = ARMOR_FACTOR[def.armor] ?? 1;
  const chip = $('#codex-armor');
  chip.textContent = def.armor;
  chip.dataset.armor = def.armor;
  $('#codex-factor').textContent = percent(factor);
  const bar = $('#codex-bar');
  bar.replaceChildren();
  for (let i = 0; i < 10; i++) el('i', i < Math.round(factor * 10) ? 'on' : '', bar);
  $('#codex-armor-note').textContent = factor < 1
    ? 'Explosives, anti-tank fire and weak points ignore armor.'
    : 'Takes full damage from every weapon.';
  const scale = $('#codex-armor-scale');
  scale.replaceChildren();
  for (const key of ARMOR_ORDER) {
    const step = el('span', key === def.armor ? 'on' : '', scale);
    el('b', '', step, key);
    el('small', '', step, percent(ARMOR_FACTOR[key]));
  }

  $('#codex-wave').textContent = def.static ? '--' : String(def.unlockWave).padStart(2, '0');
  const waves = $('#codex-waves');
  waves.replaceChildren();
  for (let n = 1; n <= INVASION_RULES.waves; n++) {
    el('i', n === def.unlockWave ? 'first' : n > def.unlockWave ? 'on' : '', waves).title = `Wave ${n}`;
  }

  const facts = $('#codex-facts');
  facts.replaceChildren();
  const fact = (label, value) => {
    const cell = el('div', '', facts);
    el('dt', '', cell, label);
    el('dd', '', cell, value);
  };
  fact('Speed', `${fmt(def.speed)} m/s`);
  fact('Height', `${fmt(def.height)} m`);
  fact('Movement', def.flyHeight > 0 ? `Flies at ${fmt(def.flyHeight)} m` : 'Ground');
  fact('Supply on kill', `+${fmt(def.supply)}`);

  const list = $('#codex-weak');
  list.replaceChildren();
  const groups = markedZones(def);
  if (!groups.length) el('li', 'cx-weak-none', list, 'No weak point. Any hit counts the same.');
  for (const group of groups) {
    const item = el('li', '', list);
    item.dataset.kind = group.kind;
    el('i', '', item);
    el('b', '', item, group.zones.length > 1 ? `${group.label} ×${group.zones.length}` : group.label);
    el('strong', '', item, zoneEffect(group));
    if (group.hp) el('small', '', item, `breaks off after ${fmt(group.hp)} damage`);
  }
  $('#codex-tip').textContent = copy.tip;

  const layer = $('#codex-callouts');
  layer.replaceChildren();
  view.callouts = groups.map((group) => {
    const label = el('div', 'cx-callout', layer);
    label.dataset.kind = group.kind;
    el('b', '', label, group.label);
    el('span', '', label, zoneEffect(group));
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', '4.5');
    for (const node of [line, dot]) {
      node.dataset.kind = group.kind;
      $('#codex-lines').append(node);
    }
    return { group, label, line, dot, side: 0 };
  });
}

function select(id, fromUser = false) {
  const def = UNIT_DEFS.find((entry) => entry.id === id) ?? UNIT_DEFS[0];
  if (view.id === def.id) return;
  view.id = def.id;
  view.def = def;
  view.yaw = YAW_START;
  $('#codex-lines').replaceChildren();
  renderDossier(def);
  for (const [key, card] of cards) {
    const current = key === def.id;
    card.classList.toggle('is-selected', current);
    card.setAttribute('aria-pressed', String(current));
    if (current && fromUser) card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  history.replaceState(null, '', `${location.pathname}${location.search}#${def.id}`);
}

function step(delta) {
  const index = UNIT_DEFS.indexOf(view.def);
  select(UNIT_DEFS[(index + delta + UNIT_DEFS.length) % UNIT_DEFS.length].id, true);
}

function bindControls() {
  $('#codex-prev').addEventListener('click', () => step(-1));
  $('#codex-next').addEventListener('click', () => step(1));
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.addEventListener('click', () => {
      view.mode = button.dataset.mode;
      for (const other of document.querySelectorAll('[data-mode]')) other.setAttribute('aria-pressed', String(other === button));
    });
  }
  for (const button of document.querySelectorAll('[data-toggle]')) {
    const key = button.dataset.toggle;
    button.setAttribute('aria-pressed', String(view[key]));
    button.addEventListener('click', () => {
      view[key] = !view[key];
      button.setAttribute('aria-pressed', String(view[key]));
    });
  }
  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'ArrowLeft') step(-1);
    else return;
    event.preventDefault();
  });
  window.addEventListener('hashchange', () => {
    const id = location.hash.slice(1);
    if (cards.has(id)) select(id);
  });
  const canvas = $('#codex-view');
  let drag = null;
  canvas.addEventListener('pointerdown', (event) => {
    drag = { id: event.pointerId, x: event.clientX };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    view.yaw += (event.clientX - drag.x) * 0.011;
    drag.x = event.clientX;
  });
  const end = (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    view.dragUntil = performance.now() + 2200;
    canvas.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  view.isDragging = () => drag !== null;
}

/** Labels sit in fixed slots at the sides of the viewport; only the leader lines follow the turntable. */
function placeCallouts(stage, lift, width, height) {
  const svg = $('#codex-lines');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const shown = view.zones && lift !== null;
  svg.style.display = $('#codex-callouts').style.display = shown ? '' : 'none';
  if (!shown) return;
  const narrow = width < 560;
  const slotTop = narrow ? height * 0.3 : height * 0.34;
  const slotGap = narrow ? 50 : 74;
  view.callouts.forEach((callout, index) => {
    // Of a group (both knees, four rotors) the zone nearest to the camera is pointed at.
    let best = null;
    for (const zone of callout.group.zones) {
      const centre = [(zone.min[0] + zone.max[0]) / 2, (zone.min[1] + zone.max[1]) / 2, (zone.min[2] + zone.max[2]) / 2];
      const p = stage.project(centre, view.yaw, lift);
      if (!best || p.depth < best.depth) best = p;
    }
    const right = index % 2 === 0;
    const row = Math.floor(index / 2);
    const box = callout.label;
    const w = box.offsetWidth, h = box.offsetHeight;
    const margin = narrow ? 8 : 18;
    const left = right ? width - w - margin : margin;
    const top = Math.min(height - h - 62, slotTop + row * slotGap + (right ? 0 : slotGap * 0.6));
    box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    const ax = best.x * width, ay = best.y * height;
    const sx = right ? left : left + w, sy = top + h / 2;
    const elbow = sx + (right ? -16 : 16);
    callout.line.setAttribute('points', `${sx},${sy} ${elbow},${sy} ${ax.toFixed(1)},${ay.toFixed(1)}`);
    callout.dot.setAttribute('cx', ax.toFixed(1));
    callout.dot.setAttribute('cy', ay.toFixed(1));
    const behind = best.depth > 0.05;
    callout.line.classList.toggle('is-behind', behind);
    callout.dot.classList.toggle('is-behind', behind);
    box.classList.toggle('is-behind', behind);
  });
}

async function startStage() {
  const message = $('#codex-message');
  let stage;
  try {
    const { Stage } = await import('./stage.js');
    stage = new Stage();
  } catch (error) {
    console.error('[codex] 3D stage unavailable', error);
    message.textContent = '3D models are unavailable right now. The dossier below is complete.';
    message.hidden = false;
    window.__captureReady = true;
    return;
  }
  const canvas = $('#codex-view');
  const ctx = canvas.getContext('2d');
  const size = { w: 0, h: 0, cssW: 0, cssH: 0 };
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const rect = entry.contentRect;
      const w = Math.round(rect.width * dpr()), h = Math.round(rect.height * dpr());
      if (entry.target === canvas) {
        size.w = canvas.width = w; size.h = canvas.height = h; size.cssW = rect.width; size.cssH = rect.height;
      } else {
        const thumb = thumbs.get(entry.target.parentElement.dataset.id);
        thumb.w = thumb.canvas.width = w; thumb.h = thumb.canvas.height = h;
      }
    }
  });
  resize.observe(canvas);
  const seen = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const thumb = thumbs.get(entry.target.parentElement.dataset.id);
      thumb.visible = entry.isIntersecting;
    }
  });
  for (const thumb of thumbs.values()) { resize.observe(thumb.canvas); seen.observe(thumb.canvas); }

  // The selected model first, then one more per frame, so the page is usable at once.
  const queue = [...UNIT_DEFS];
  let last = performance.now(), thumbAt = 0, frames = 0;
  const tick = (now) => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    if (queue.length) {
      const index = Math.max(0, queue.indexOf(view.def));
      stage.build(queue.splice(index, 1)[0]);
    }
    if (view.spin && !view.isDragging() && now > view.dragUntil) view.yaw += SPIN * dt;
    const t = now / 1000;
    if (now - thumbAt > 40) {
      const thumbDt = Math.min(0.1, (now - thumbAt) / 1000);
      thumbAt = now;
      for (const [id, thumb] of thumbs) {
        if (!thumb.visible || !stage.units.has(id)) continue;
        const yaw = YAW_START + (reducedMotion.matches ? 0 : t * 0.42 + thumb.phase);
        stage.draw(id, thumb.ctx, thumb.w, thumb.h, { t, dt: thumbDt, yaw, mode: 'idle' });
      }
    }
    const entry = stage.units.get(view.id);
    let lift = null;
    if (entry && !entry.failed) {
      lift = stage.draw(view.id, ctx, size.w, size.h, { t, dt, yaw: view.yaw, mode: view.mode, main: true, zones: view.zones, figure: view.figure });
      message.hidden = true;
    } else if (entry?.failed) {
      ctx.clearRect(0, 0, size.w, size.h);
      message.textContent = `The ${view.def.name} model is being rebuilt. Try again in a moment.`;
      message.hidden = false;
    }
    placeCallouts(stage, lift, size.cssW, size.cssH);
    if (!queue.length && ++frames === 12) {
      window.__codexInfo = { units: stage.units.size, failed: [...stage.units].filter(([, e]) => e.failed).map(([id]) => id) };
      window.__captureReady = true;
    }
  };
  requestAnimationFrame(tick);
}

buildRoster();
bindControls();
const requested = location.hash.slice(1) || new URLSearchParams(location.search).get('unit') || '';
select(cards.has(requested) ? requested : 'stilt');
startStage();
