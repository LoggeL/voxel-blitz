/**
 * Invasion HUD layer: the strip with the defense lines, the wave and the hostiles, the boss line, READY and what comes
 * next while the team builds, and one pointer to where a soldier is needed. In an assault nothing else stands here:
 * whatever takes words goes through ../voice.js, one line at a time. `body[data-inv-phase]` tells the other sheets
 * (invasion-quiet.css) when the fight is on. Layout: docs/design/invasion/quiet-hud/quiet-a.jpg.
 * Values come from match.conquest.invasion; the pure parts live in ./model.js.
 */
import { byLoad } from '../../engine/load-level.js';
import { isTypingTarget } from '../../keybindings.js';
import { Voice } from '../voice.js';
import { ARROW, aimArrow } from './aim.js';
import { SIDES, frontModel } from './front.js';
import { bannersFor, bossModel, linesModel, postAlert, readyModel, retakeModel, retakenBanner, stragglersModel, waveModel } from './model.js';

const READY_KEY = 'KeyP';
const SHEETS = ['/styles/invasion-hud.css', '/styles/invasion-quiet.css', '/styles/invasion-phone.css'];

function el(tag, cls, parent, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}
const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };
const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };
const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };

function buildDom() {
  const root = el('section', 'inv-hud');
  root.hidden = true;
  root.setAttribute('aria-label', 'Invasion status');
  const top = el('div', 'inv-top', root);

  const lines = el('div', 'inv-lines', top);
  lines.dataset.scoreboardToggle = '';
  lines.setAttribute('role', 'status');
  const track = el('div', 'inv-lines-track', lines);
  const diamonds = [1, 2, 3, 4, 5].map(n => {
    const cell = el('div', 'inv-line', track);
    const mark = el('div', 'inv-diamond', cell);
    el('i', 'inv-diamond-fill', el('span', 'inv-diamond-clip', mark));
    el('b', '', mark, String(n));
    return { cell };
  });
  const info = el('div', 'inv-lines-info', lines);
  const wave = el('span', 'inv-wave', info);
  const extra = el('span', 'inv-extra', info);
  const value = el('strong', 'inv-count', info);

  const boss = el('div', 'inv-boss', top);
  boss.hidden = true;
  const bossName = el('b', 'inv-boss-name', boss);
  const bossBar = el('span', 'inv-boss-bar', boss);
  bossBar.setAttribute('role', 'meter');
  const bossFill = el('i', '', bossBar);
  const bossWord = el('span', 'inv-boss-word', boss);

  // Between the waves: where the first push comes from, and which entries a fabricator has lost.
  const front = el('div', 'inv-front', top);
  front.hidden = true;
  const frontTitle = el('b', 'inv-front-title', front);
  const frontSides = SIDES.map(side => el('i', 'inv-side', front, side.letter));
  const frontClosed = el('span', 'inv-front-closed', front);
  // The doctrine the team voted for (extras/encore/index.js).
  el('span', 'inv-lines-title', front);

  const ready = el('div', 'inv-ready', top);
  ready.hidden = true;
  const readyButton = el('button', 'inv-ready-btn', ready);
  readyButton.type = 'button';
  el('kbd', '', readyButton, 'P');
  const readyLabel = el('span', '', readyButton, 'READY');
  const readyCount = el('b', 'inv-ready-count', ready);
  const readyWho = el('ul', 'inv-ready-who', ready);

  // Where a soldier is needed: arrows, words, and how far it has gone.
  const point = el('div', 'inv-post', top);
  point.hidden = true;
  const pointMarks = [0, 1, 2].map(() => {
    const mark = el('span', 'inv-post-mark', point), arrow = el('span', 'inv-arrow', mark);
    arrow.innerHTML = ARROW;
    return { mark, arrow, distance: el('span', 'inv-distance', mark) };
  });
  const pointTitle = el('b', 'inv-post-title', point);
  const pointDetail = el('span', 'inv-post-detail', point);
  const pointBar = el('span', 'inv-post-bar', point);
  const pointFill = el('i', '', pointBar);

  return { root, top, lines, diamonds, wave, extra, value, info, front, frontSides, frontTitle, frontClosed,
    ready, readyButton, readyLabel, readyCount, readyWho, boss, bossName, bossBar, bossFill, bossWord,
    point, pointMarks, pointTitle, pointDetail, pointBar, pointFill };
}

export function create(ctx) {
  if (typeof document === 'undefined') return {};
  const links = SHEETS.map(href => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
    return link;
  });

  const dom = buildDom();
  // On the body, like the Conquest HUD: above the touch look zone, so READY takes taps.
  document.body.appendChild(dom.root);
  const hudRoot = document.getElementById('hud');
  document.body.dataset.invasion = 'true';

  const voice = ctx.voice = new Voice();
  // Callouts of the other modules (extras/) take their turn in the same line.
  ctx.announce = item => voice.say(item, performance.now());
  let lastState = null;
  let readyWhoKey = '';
  let readySentAt = -Infinity;
  let unitRows = [];
  // Words and bars are drawn a few times a second, a new phase at once.
  let point = null, drawnPhase = null, drawnAt = 0;

  const ready = () => {
    const state = ctx.state;
    if (state?.phase !== 'build' || ctx.match?.phase === 'post') return false;
    if (state.ready?.map(String).includes(String(ctx.selfId))) return false;
    const now = performance.now();
    if (now - readySentAt < 600) return false;
    if (!ctx.act('inv:ready')) return false;
    readySentAt = now;
    return true;
  };
  dom.readyButton.addEventListener('click', event => { event.preventDefault(); ready(); dom.readyButton.blur(); });
  // A touch on the button must not also aim or fire.
  dom.ready.addEventListener('pointerdown', event => event.stopPropagation());
  ctx.onKey(event => {
    if (event.code !== READY_KEY || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (dom.root.hidden || dom.ready.hidden || isTypingTarget(event.target) || ctx.hud?.settingsOpen) return;
    ready();
  });

  function hidden() {
    const state = ctx.state, app = ctx.app;
    if (!state || ctx.match?.phase === 'post' || ctx.hud?.settingsOpen || hudRoot?.classList.contains('hidden')) return true;
    const cq = app.conquestHud;
    if (cq && (cq.deploy?.open || cq.bigMap?.open)) return true;
    return !!app.killcam?.active;
  }

  function drawLines(state, nowMs) {
    const rows = linesModel(state);
    rows.forEach(row => {
      const node = dom.diamonds[row.n - 1];
      if (!node) return;
      setData(node.cell, 'state', row.state);
      setData(node.cell, 'front', String(row.front));
      const fill = row.fill.toFixed(2);
      if (node.fill !== fill) { node.fill = fill; node.cell.style.setProperty('--fill', fill); }
      const title = [`LINE ${row.n}`, row.name, row.label].filter(Boolean).join(' · ');
      if (node.cell.title !== title) node.cell.title = title;
    });
    const wave = waveModel(state, nowMs);
    setData(dom.info, 'phase', wave.phase);
    setData(dom.info, 'urgent', String(wave.urgent));
    setText(dom.wave, wave.wave);
    setText(dom.extra, wave.extra);
    setText(dom.value, wave.value);
    if (dom.value.title !== wave.label) dom.value.title = wave.label;
  }

  /** In an assault the callout of the push and the compass of the minimap say it. */
  function drawFront(state) {
    const model = state.phase === 'build' ? frontModel(state) : null;
    show(dom.front, !!model);
    if (!model) return;
    model.rows.forEach((row, i) => setData(dom.frontSides[i], 'state', row.state));
    setText(dom.frontTitle, model.text ? `${model.title} ${model.text}` : model.title);
    setText(dom.frontClosed, model.closed);
  }

  function drawReady(state) {
    const model = readyModel(state, ctx.players, ctx.selfId);
    show(dom.ready, !!model);
    if (!model) return;
    setData(dom.ready, 'mine', String(model.mine));
    setText(dom.readyLabel, model.mine ? 'READY ✓' : 'READY');
    dom.readyButton.disabled = model.mine;
    setText(dom.readyCount, `${model.count} / ${model.needed}`);
    const listed = model.humans.length > 1 ? model.humans.slice(0, 8) : [];
    const key = JSON.stringify(listed);
    if (key !== readyWhoKey) {
      readyWhoKey = key;
      dom.readyWho.textContent = '';
      for (const p of listed) el('li', '', dom.readyWho, p.name).dataset.ready = String(p.ready);
    }
  }

  /** Name, health, and the one word that matters now: what it is doing, else how its core can be reached. */
  function drawBoss(state) {
    const model = bossModel(state);
    show(dom.boss, !!model);
    if (!model) return;
    setText(dom.bossName, model.name);
    const width = `${(model.fraction * 100).toFixed(1)}%`;
    if (dom.bossFill.style.width !== width) { dom.bossFill.style.width = width; dom.bossBar.title = `${model.title} · ${model.hp}`; }
    const core = model.phase ? null : model.cores.find(c => c.status === 'exposed') ?? model.cores[0];
    setText(dom.bossWord, model.phase?.text ?? core?.text ?? '');
    setData(dom.bossWord, 'open', String(model.phase ? model.phase.open : core?.status === 'exposed'));
    const left = model.phase ? model.phase.left.toFixed(2) : '0';
    if (dom.bossWord.left !== left) { dom.bossWord.left = left; dom.bossWord.style.setProperty('--left', left); }
  }

  /** One thing at a time: the post that is being taken, the post to win back, the last units of the wave. */
  function pointOf(frame, state) {
    const self = frame.self;
    if (!self || !frame.camera) return null;
    const alert = postAlert(state, ctx.mapMeta);
    if (alert) {
      const inside = Math.hypot(alert.x - self.x, alert.z - self.z) <= alert.radius;
      return { tone: 'danger', title: `LINE ${alert.n} UNDER ATTACK`, detail: inside ? 'CLEAR THE RING' : '', targets: inside ? [] : [alert], progress: alert.capture };
    }
    const retake = retakeModel(state, ctx.mapMeta, frame.serverTime ?? ctx.snapshot?.serverNow ?? null, self);
    if (retake) return { tone: retake.tone, title: retake.title, detail: retake.detail, targets: retake.inside ? [] : [retake], progress: retake.progress };
    const last = stragglersModel(state, unitRows, self);
    return last && { tone: 'danger', title: last.label, detail: '', targets: last.targets, progress: null };
  }

  function drawPoint(model) {
    show(dom.point, !!model);
    if (!model) return;
    setData(dom.point, 'tone', model.tone);
    setText(dom.pointTitle, model.title);
    setText(dom.pointDetail, model.detail);
    show(dom.pointBar, model.progress !== null);
    const width = model.progress === null ? '0%' : `${(model.progress * 100).toFixed(0)}%`;
    if (dom.pointFill.style.width !== width) dom.pointFill.style.width = width;
  }

  /** The arrows of that one thing turn with the view, so they follow every frame. */
  function aimPoint(frame) {
    if (!point) return;
    dom.pointMarks.forEach((node, i) => {
      const target = point.targets[i];
      show(node.mark, !!target);
      if (target && frame.self && frame.camera) setText(node.distance, `${aimArrow(node.arrow, frame.camera, frame.self, target)} m`);
    });
  }

  return {
    update(dt, frame) {
      const off = hidden();
      show(dom.root, !off);
      if (off) { drawnPhase = null; return; }
      const state = frame.state, now = performance.now();
      if (state.phase === drawnPhase && now - drawnAt < byLoad(100, 120, 160, 200)) { aimPoint(frame); return; }
      drawnPhase = state.phase; drawnAt = now;
      drawLines(state, frame.serverTime ?? ctx.snapshot?.serverNow ?? null);
      drawFront(state);
      drawReady(state);
      drawBoss(state);
      drawPoint(point = pointOf(frame, state));
      aimPoint(frame);
    },
    onEvent(entry) {
      for (const item of bannersFor(entry, ctx.state, ctx.mapMeta)) voice.say(item, performance.now());
    },
    onState(state) {
      if (!state) return;
      setData(document.body, 'invPhase', state.phase);
      // A rematch: nothing of the finished match may be compared with.
      if ((lastState?.phase === 'victory' || lastState?.phase === 'defeat') && state.phase === 'build' && state.wave === 0) {
        lastState = null;
        voice.clear();
      }
      const retaken = retakenBanner(lastState, state);
      if (retaken) voice.say(retaken, performance.now());
      lastState = state;
      const rows = ctx.snapshot?.units?.rows;
      if (Array.isArray(rows)) unitRows = rows;
    },
    dispose() {
      dom.root.remove();
      for (const link of links) link.remove();
      delete document.body.dataset.invasion;
      delete document.body.dataset.invPhase;
    },
  };
}
