/**
 * Invasion HUD layer: the defense-line strip with wave and hostiles, the build-phase READY row,
 * banners (wave, breach, line lost, fall back), the command-post alert, the boss bar and the
 * new-contact callout. Layout: docs/design/invasion/hud-a-reference.png, boss bar from hud-c.
 * Values come from match.conquest.invasion; the pure parts live in ./model.js.
 */
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';
import { isTypingTarget } from '../../keybindings.js';
import { CONTACT_INFO } from './enemies.js';
import { SIDES, frontModel } from './front.js';
import {
  bannersFor, bearing, bossModel, linesModel, postAlert, readyModel, retakeModel, retakenBanner, stragglersModel, waveModel,
} from './model.js';

const READY_KEY = 'KeyP';
const CONTACT_MS = 6500;
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 18-8-5-8 5z" fill="currentColor"/></svg>';
const BOSS_ICON = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="M24 3c2 4 3 6 3 10 7 2 12 8 13 15l3 17h-6l-3-13-3 2v11h-5V33l-2 3-2-3v12h-5V34l-3-2-3 13H5l3-17C9 21 14 15 21 13c0-4 1-6 3-10zm0 16a5 5 0 100 10 5 5 0 000-10z"/></svg>';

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
  el('div', 'inv-lines-title', lines, 'DEFENSE LINES');
  const track = el('div', 'inv-lines-track', lines);
  const diamonds = [1, 2, 3, 4, 5].map(n => {
    const cell = el('div', 'inv-line', track);
    const mark = el('div', 'inv-diamond', cell);
    el('i', 'inv-diamond-fill', el('span', 'inv-diamond-clip', mark));
    el('b', '', mark, String(n));
    const label = el('span', 'inv-line-label', cell);
    return { cell, long: el('em', 'is-long', label), short: el('em', 'is-short', label) };
  });
  const info = el('div', 'inv-lines-info', lines);
  const wave = el('span', 'inv-wave', info);
  const extra = el('span', 'inv-extra', info);
  el('i', 'inv-sep', info);
  const label = el('span', 'inv-count-label', info);
  const value = el('strong', 'inv-count', info);
  // Where the Choir comes from (N, E, S lit for the running push, struck through while a fabricator keeps one shut).
  const front = el('div', 'inv-front', lines);
  front.hidden = true;
  const frontSides = SIDES.map(side => el('i', 'inv-side', front, side.letter));
  const frontTitle = el('b', 'inv-front-title', front);
  const frontText = el('span', 'inv-front-text', front);
  const frontClosed = el('span', 'inv-front-closed', front);

  const ready = el('div', 'inv-ready', top);
  ready.hidden = true;
  const readyButton = el('button', 'inv-ready-btn', ready);
  readyButton.type = 'button';
  el('kbd', '', readyButton, 'P');
  const readyLabel = el('span', '', readyButton, 'READY');
  const readyCount = el('b', 'inv-ready-count', ready);
  const readyWho = el('ul', 'inv-ready-who', ready);

  const boss = el('div', 'inv-boss', top);
  boss.hidden = true;
  const bossIcon = el('span', 'inv-boss-icon', boss);
  bossIcon.innerHTML = BOSS_ICON;
  const bossBody = el('div', 'inv-boss-body', boss);
  const bossName = el('div', 'inv-boss-name', bossBody);
  const bossTitle = el('span', '', bossName);
  const bossKind = el('span', 'inv-boss-kind', bossName);
  const bossRow = el('div', 'inv-boss-row', bossBody);
  const bossBar = el('span', 'inv-boss-bar', bossRow);
  const bossFill = el('i', '', bossBar);
  const bossHp = el('span', 'inv-boss-hp', bossRow);
  const bossParts = el('div', 'inv-boss-parts', bossBody);
  const bossCores = el('div', 'inv-boss-cores', bossBody);
  const bossPhase = el('div', 'inv-boss-phase', bossBody);
  bossPhase.hidden = true;
  const bossPhaseText = el('b', '', bossPhase);
  const bossPhaseFill = el('i', '', el('span', '', bossPhase));

  const banner = el('div', 'inv-banner', top);
  banner.hidden = true;
  banner.setAttribute('role', 'alert');
  el('i', 'inv-stripes', banner);
  const bannerMain = el('div', 'inv-banner-main', banner);
  const bannerTitle = el('div', 'inv-banner-title', bannerMain);
  const bannerDetail = el('div', 'inv-banner-detail', bannerMain);
  const bannerText = el('span', '', bannerDetail);
  const bannerArrow = el('span', 'inv-arrow', bannerDetail);
  bannerArrow.innerHTML = ARROW;
  const bannerDistance = el('span', 'inv-distance', bannerDetail);
  el('i', 'inv-stripes', banner);

  const alert = el('div', 'inv-post', top);
  alert.hidden = true;
  const alertArrow = el('span', 'inv-arrow', alert);
  alertArrow.innerHTML = ARROW;
  const alertBody = el('div', 'inv-post-body', alert);
  const alertTitle = el('div', 'inv-post-title', alertBody);
  const alertDetail = el('div', 'inv-post-detail', alertBody);
  const alertBar = el('span', 'inv-post-bar', alertBody);
  const alertFill = el('i', '', alertBar);

  // End of a wave: how many units are left and an arrow with the distance to each.
  const left = el('div', 'inv-left', top);
  left.hidden = true;
  const leftLabel = el('div', 'inv-left-label', left);
  const leftMarks = [0, 1, 2, 3, 4].map(() => {
    const mark = el('span', 'inv-left-mark', left);
    mark.hidden = true;
    const arrow = el('span', 'inv-arrow', mark);
    arrow.innerHTML = ARROW;
    return { mark, arrow, distance: el('span', 'inv-distance', mark) };
  });

  // The lost post behind the front: whether it can be pushed for, and how far the push has come.
  const retake = el('div', 'inv-post inv-retake', top);
  retake.hidden = true;
  const retakeArrow = el('span', 'inv-arrow', retake);
  retakeArrow.innerHTML = ARROW;
  const retakeBody = el('div', 'inv-post-body', retake);
  const retakeTitle = el('div', 'inv-post-title', retakeBody);
  const retakeDetail = el('div', 'inv-post-detail', retakeBody);
  const retakeFill = el('i', '', el('span', 'inv-post-bar', retakeBody));

  const contact = el('aside', 'inv-contact', root);
  contact.hidden = true;
  el('span', 'inv-contact-eyebrow', contact, 'NEW CONTACT');
  const contactName = el('strong', 'inv-contact-name', contact);
  const contactRole = el('span', 'inv-contact-role', contact);
  const contactTip = el('p', 'inv-contact-tip', contact);
  const contactTime = el('i', 'inv-contact-time', contact);

  return { root, top, lines, diamonds, wave, extra, label, value, info, front, frontSides, frontTitle, frontText, frontClosed,
    ready, readyButton, readyLabel, readyCount, readyWho,
    boss, bossTitle, bossKind, bossFill, bossHp, bossParts, bossCores, bossPhase, bossPhaseText, bossPhaseFill,
    banner, bannerTitle, bannerDetail, bannerText, bannerArrow, bannerDistance,
    alert, alertArrow, alertTitle, alertDetail, alertFill,
    left, leftLabel, leftMarks,
    retake, retakeArrow, retakeTitle, retakeDetail, retakeFill,
    contact, contactName, contactRole, contactTip, contactTime };
}

/** One chip per boss part: its name over a health bar (`--hp`), dimmed once it is gone. */
function chips(node, rows) {
  while (node.children.length > rows.length) node.lastElementChild.remove();
  while (node.children.length < rows.length) { const chip = el('span', 'inv-part', node); el('b', '', chip); el('i', '', chip); }
  rows.forEach((row, i) => {
    const chip = node.children[i];
    setData(chip, 'alive', String(row.alive));
    setData(chip, 'kind', row.kind);
    setText(chip.firstElementChild, row.label);
    const hp = row.hp.toFixed(2);
    if (chip.dataset.hp !== hp) { chip.dataset.hp = hp; chip.style.setProperty('--hp', hp); }
  });
}

/** One line per weak point that is not always open: its name and ARMORED / CLOSED / EXPOSED. */
function coreLines(node, rows) {
  while (node.children.length > rows.length) node.lastElementChild.remove();
  while (node.children.length < rows.length) el('span', 'inv-core', node);
  rows.forEach((row, i) => {
    setData(node.children[i], 'status', row.status);
    setText(node.children[i], row.text);
  });
}

export function create(ctx) {
  if (typeof document === 'undefined') return {};
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-hud.css';
  document.head.appendChild(link);
  const phone = document.createElement('link');
  phone.rel = 'stylesheet';
  phone.href = '/styles/invasion-phone.css';
  document.head.appendChild(phone);

  const dom = buildDom();
  // On the body, like the Conquest HUD: above the touch look zone, so READY takes taps.
  document.body.appendChild(dom.root);
  const hudRoot = document.getElementById('hud');
  document.body.dataset.invasion = 'true';

  const forward = new ctx.THREE.Vector3();
  const queue = [];
  let banner = null;
  let lastState = null;
  let readyWhoKey = '';
  let readySentAt = -Infinity;
  const seen = new Set();
  const contacts = [];
  let contact = null;
  let primed = false;
  let unitRows = [];

  const phaseKey = key => key.startsWith('wave:') || key.startsWith('clear:');
  const push = (items, now) => {
    for (const item of items) {
      // A new wave or phase makes the previous phase banner stale.
      if (phaseKey(item.key)) {
        if (banner && phaseKey(banner.key) && banner.key !== item.key) banner = null;
        for (let i = queue.length - 1; i >= 0; i--) if (phaseKey(queue[i].key) && queue[i].key !== item.key) queue.splice(i, 1);
      }
      if (banner?.key === item.key) { banner.until = now + item.ms; banner.target = item.target ?? banner.target; continue; }
      const queued = queue.find(q => q.key === item.key);
      if (queued) { Object.assign(queued, item); continue; }
      queue.push({ ...item, queuedAt: now });
    }
    queue.sort((a, b) => b.priority - a.priority);
    if (queue.length > 6) queue.length = 6;
  };
  // Callouts of other modules (fx/boss-intro.js) share the banner queue.
  ctx.announce = item => push([item], performance.now());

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

  function aim(node, camera, self, target) {
    camera.getWorldDirection(forward);
    const deg = bearing(self, forward.x, forward.z, target.x, target.z);
    node.style.transform = `rotate(${deg.toFixed(0)}deg)`;
    return Math.round(Math.hypot(target.x - self.x, target.z - self.z));
  }

  function drawLines(state, nowMs) {
    const rows = linesModel(state);
    rows.forEach(row => {
      const node = dom.diamonds[row.n - 1];
      if (!node) return;
      setData(node.cell, 'state', row.state);
      setData(node.cell, 'front', String(row.front));
      setText(node.long, row.label);
      setText(node.short, row.short);
      const fill = row.fill.toFixed(2);
      if (node.fill !== fill) { node.fill = fill; node.cell.style.setProperty('--fill', fill); }
      const title = `LINE ${row.n} · ${row.name || ''}`;
      if (node.cell.title !== title) node.cell.title = title;
    });
    const wave = waveModel(state, nowMs);
    setData(dom.info, 'phase', wave.phase);
    setData(dom.info, 'urgent', String(wave.urgent));
    setText(dom.wave, wave.wave);
    setText(dom.extra, wave.extra);
    setText(dom.label, wave.label);
    setText(dom.value, wave.value);
  }

  function drawFront(state) {
    const model = frontModel(state);
    show(dom.front, !!model);
    if (!model) return;
    setData(dom.front, 'phase', state.phase);
    model.rows.forEach((row, i) => {
      setData(dom.frontSides[i], 'state', row.state);
      const title = row.state === 'closed' ? `${row.word} CLOSED THROUGH WAVE ${row.through}` : row.state === 'push' ? `PUSH FROM ${row.word}` : row.word;
      if (dom.frontSides[i].title !== title) dom.frontSides[i].title = title;
    });
    setText(dom.frontTitle, model.title);
    setText(dom.frontText, model.text);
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

  function drawBoss(state) {
    const model = bossModel(state);
    show(dom.boss, !!model);
    if (!model) return;
    setText(dom.bossTitle, model.name);
    setText(dom.bossKind, ` · ${model.title}`);
    dom.bossFill.style.width = `${(model.fraction * 100).toFixed(1)}%`;
    setText(dom.bossHp, model.hp);
    chips(dom.bossParts, model.parts);
    coreLines(dom.bossCores, model.cores);
    show(dom.bossPhase, !!model.phase);
    if (!model.phase) return;
    setData(dom.bossPhase, 'open', String(model.phase.open));
    setText(dom.bossPhaseText, model.phase.text);
    dom.bossPhaseFill.style.width = `${(model.phase.left * 100).toFixed(1)}%`;
  }

  function drawBanner(frame, now) {
    if (banner && now >= banner.until) banner = null;
    if (queue.length && (!banner || queue[0].priority > banner.priority)) {
      const next = queue.shift();
      // A banner that waited out its relevance is dropped.
      if (now - next.queuedAt < 12000) {
        banner = { ...next, until: now + next.ms };
        setData(dom.banner, 'tone', banner.tone);
        setData(dom.banner, 'stripes', String(!!banner.stripes));
        setText(dom.bannerTitle, banner.title);
        setText(dom.bannerText, banner.detail || '');
        dom.banner.classList.remove('is-in');
        dom.banner.hidden = false;
        void dom.banner.offsetWidth;
        dom.banner.classList.add('is-in');
      }
    }
    show(dom.banner, !!banner);
    if (!banner) return;
    const self = frame.self, target = banner.target;
    const pointed = !!target && !!self && !!frame.camera;
    show(dom.bannerArrow, pointed);
    show(dom.bannerDistance, pointed);
    show(dom.bannerDetail, pointed || !!banner.detail);
    if (pointed) setText(dom.bannerDistance, `${aim(dom.bannerArrow.firstElementChild, frame.camera, self, target)} M`);
  }

  function drawAlert(frame, state) {
    const model = postAlert(state, ctx.mapMeta);
    const self = frame.self;
    show(dom.alert, !!model && !!self && !!frame.camera);
    if (!model || !self || !frame.camera) return;
    const distance = aim(dom.alertArrow.firstElementChild, frame.camera, self, model);
    const inside = distance <= model.radius;
    show(dom.alertArrow, !inside);
    setData(dom.alert, 'inside', String(inside));
    setText(dom.alertTitle, model.capture > 0.005 ? 'COMMAND POST UNDER ATTACK' : 'HOSTILES AT THE COMMAND POST');
    setText(dom.alertDetail, inside ? `LINE ${model.n} · CLEAR THE RING` : `LINE ${model.n} · ${model.name || ''} · ${distance} M`);
    dom.alertFill.style.width = `${(model.capture * 100).toFixed(0)}%`;
  }

  function drawRetake(frame, state) {
    const self = frame.self;
    const model = self && frame.camera ? retakeModel(state, ctx.mapMeta, frame.serverTime ?? ctx.snapshot?.serverNow ?? null, self) : null;
    show(dom.retake, !!model);
    if (!model) return;
    aim(dom.retakeArrow.firstElementChild, frame.camera, self, model);
    show(dom.retakeArrow, !model.inside);
    setData(dom.retake, 'inside', String(model.inside));
    setData(dom.retake, 'tone', model.tone);
    setText(dom.retakeTitle, model.title);
    setText(dom.retakeDetail, model.detail);
    dom.retakeFill.style.width = `${(model.progress * 100).toFixed(0)}%`;
  }

  function drawStragglers(frame, state) {
    const self = frame.self, model = stragglersModel(state, unitRows, self);
    show(dom.left, !!model);
    if (!model) return;
    setText(dom.leftLabel, model.label);
    dom.leftMarks.forEach((node, i) => {
      const target = model.targets[i], on = !!target && !!self && !!frame.camera;
      show(node.mark, on);
      if (on) setText(node.distance, `${aim(node.arrow.firstElementChild, frame.camera, self, target)} M`);
    });
  }

  function drawContact(now) {
    if (contact && now >= contact.until) contact = null;
    if (!contact && contacts.length) {
      const def = contacts.shift();
      contact = { def, until: now + CONTACT_MS };
      const info = CONTACT_INFO[def.id] ?? { role: '', tip: '' };
      setText(dom.contactName, def.name);
      setText(dom.contactRole, `${info.role}${info.role ? ' · ' : ''}${String(def.armor || '').toUpperCase()} ARMOR`);
      setText(dom.contactTip, info.tip);
      setData(dom.contact, 'armor', String(def.armor || 'light'));
      dom.contact.hidden = false;
      dom.contact.classList.remove('is-in');
      void dom.contact.offsetWidth;
      dom.contact.classList.add('is-in');
    }
    show(dom.contact, !!contact);
    if (contact) dom.contactTime.style.transform = `scaleX(${((contact.until - now) / CONTACT_MS).toFixed(3)})`;
  }

  return {
    update(dt, frame) {
      const off = hidden();
      show(dom.root, !off);
      if (off) return;
      const state = frame.state, now = frame.now;
      drawLines(state, frame.serverTime ?? ctx.snapshot?.serverNow ?? null);
      drawFront(state);
      drawReady(state);
      drawBoss(state);
      drawBanner(frame, now);
      drawAlert(frame, state);
      drawStragglers(frame, state);
      drawRetake(frame, state);
      drawContact(now);
    },
    onEvent(entry) {
      const items = bannersFor(entry, ctx.state, ctx.mapMeta);
      if (items.length) push(items, performance.now());
    },
    onState(state) {
      if (!state) return;
      // A rematch: nothing of the finished match may be compared with or counted as seen.
      if ((lastState?.phase === 'victory' || lastState?.phase === 'defeat') && state.phase === 'build' && state.wave === 0) {
        lastState = null;
        banner = null;
        queue.length = 0;
        seen.clear();
        primed = false;
        contact = null;
        contacts.length = 0;
      }
      const retaken = retakenBanner(lastState, state);
      if (retaken) push([retaken], performance.now());
      lastState = state;
      if (!primed) {
        primed = true;
        // Joining late: the types of earlier waves are old news.
        for (const def of UNIT_DEFS) if (def.unlockWave < state.wave) seen.add(def.id);
      }
      const rows = ctx.snapshot?.units?.rows;
      if (!Array.isArray(rows)) return;
      unitRows = rows;
      for (const row of rows) {
        const def = UNIT_DEFS[row[1]];
        if (!def || seen.has(def.id) || isPosed(def.id, row[12])) continue;
        seen.add(def.id);
        contacts.push(def);
      }
    },
    dispose() {
      dom.root.remove();
      link.remove();
      phone.remove();
      delete document.body.dataset.invasion;
    },
  };
}
