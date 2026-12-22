// The extra `encore` on the client: the panel for the doctrine vote and for GO HOME or ENCORE (model.js), under the
// top panel and only between waves; the effects of GLASS CANNONS and SCORCHED EARTH; the record line of the final screen.
//
// Keys: left, down, right for the cards, up for the plain game (model.js voteKeys: not for those who walk with them). Touch: tap. Controller: R3 walks along the cards,
// held it votes (in build mode R3 sells, so build mode has to be closed).
import { DOCTRINES, DOCTRINE_IDS, SCORCH, encoreOf } from '../../../../../shared/invasion/extras/encore.js';
import { isTypingTarget, readKeybindings, subscribeKeybindings } from '../../../keybindings.js';
import { recordModel, voteModel } from './model.js';

const PAD_HOLD_MS = 600;
/** Records set since the page was loaded; the profile itself is only read again in the menu. */
const session = {};

export function create(ctx) {
  const doc = globalThis.document;
  if (!doc?.createElement || !doc.head) return {};
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-x-encore.css';
  doc.head.appendChild(link);

  const el = (tag, cls, parent, text) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    parent?.appendChild(node);
    return node;
  };
  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };

  // --- the panel ------------------------------------------------------------
  const root = el('section', 'inv-x-encore');
  root.hidden = true;
  root.setAttribute('aria-label', 'Team vote');
  const head = el('div', 'inv-x-encore-head', root);
  const title = el('b', 'inv-x-encore-title', head), sub = el('span', 'inv-x-encore-sub', head);
  const tally = el('span', 'inv-x-encore-tally', head), clock = el('strong', 'inv-x-encore-clock', head);
  const list = el('div', 'inv-x-encore-cards', root);
  const pad = el('div', 'inv-x-encore-pad', root, 'R3 NEXT \u00b7 HOLD R3 TO VOTE');
  pad.hidden = true;
  const cardOf = () => {
    const node = el('button', 'inv-x-encore-card');
    node.type = 'button';
    const name = el('span', 'inv-x-encore-name', node), key = el('kbd', '', name), label = el('b', '', name);
    const up = el('span', 'inv-x-encore-up', node), down = el('span', 'inv-x-encore-down', node), who = el('span', 'inv-x-encore-who', node);
    return { node, key, label, up, down, who, option: null };
  };
  let cards = [], model = null, shownId = null, opened = false, folded = false, focus = -1, padSince = null, padDone = false, ticked = 0, pickedAt = -Infinity;
  let bindings = readKeybindings();
  const forget = subscribeKeybindings(next => { bindings = next; });

  /** The panel hangs in the column of the top panel, under the READY row. */
  function attach() {
    if (root.isConnected) return true;
    const top = doc.querySelector('.inv-hud .inv-top');
    if (!top) return false;
    top.insertBefore(root, top.querySelector('.inv-boss'));
    return true;
  }

  const answers = () => (model ? [...model.cards, ...(model.none ? [model.none] : [])] : []);
  const live = () => !!model && !root.hidden && root.closest('.inv-hud')?.hidden !== true;

  function choose(option) {
    if (!live() || !answers().some(card => card.option === option)) return false;
    // A tap on the folded panel opens it again: the vote stands until another one is given.
    if (model.mine?.option === option) { opened = false; return true; }
    const now = performance.now();
    if (now - pickedAt < 250 || !ctx.act(`inv:x:encore:vote:${option}`)) return false;
    pickedAt = now;
    opened = false;
    ctx.sound?.('encoreStamp', null, { gain: 0.5, cat: 'alert' });
    return true;
  }

  // A touch on the panel must not also aim or fire.
  root.addEventListener('pointerdown', event => event.stopPropagation());
  head.addEventListener('click', () => { if (folded || opened) opened = !opened; });
  ctx.onKey(event => {
    if (!live() || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (isTypingTarget(event.target) || ctx.hud?.settingsOpen) return;
    const card = answers().find(row => row.code === event.code);
    if (card && choose(card.option)) event.preventDefault();
  });

  function stepPad(now) {
    const buttons = ctx.input?.padButtons, rows = answers();
    const free = !!buttons && !ctx.input.isBuildMode?.() && !ctx.input.wantAdsHeld;
    if (pad.hidden === !!buttons) pad.hidden = !buttons;
    if (!free) { padSince = null; return; }
    if (buttons.pressed?.zoom) { padSince = now; padDone = false; }
    if (padSince === null) return;
    if (buttons.held?.zoom) {
      if (padDone || focus < 0 || now - padSince < PAD_HOLD_MS) return;
      padDone = true;
      choose(rows[focus]?.option);
    } else {
      padSince = null;
      if (!padDone) { focus = (focus + 1) % rows.length; opened = true; }
    }
  }

  function draw(now) {
    const rows = answers();
    if (model.id !== shownId) {
      shownId = model.id;
      opened = false;
      focus = -1;
      ticked = 0;
      list.replaceChildren();
      cards = rows.map(row => {
        const card = cardOf();
        card.option = row.option;
        card.node.addEventListener('click', event => { event.preventDefault(); choose(card.option); card.node.blur(); });
        list.appendChild(card.node);
        return card;
      });
      setData(root, 'kind', model.kind);
      root.classList.remove('is-in');
      void root.offsetWidth;
      root.classList.add('is-in');
    }
    // It folds after one's own vote, and on a phone while building: ROTATE and CLOSE stand where the cards do.
    folded = !opened && (!!model.mine || (ctx.input?.isBuildMode?.() === true && doc.documentElement.classList.contains('vb-touch-mode')));
    setData(root, 'folded', String(folded));
    setData(root, 'urgent', String(model.urgent));
    setText(title, folded && model.mine ? `YOUR VOTE: ${model.mine.name}` : model.title);
    setText(sub, folded ? '' : model.sub);
    setText(tally, model.of > 1 || model.given ? `${model.given} OF ${model.of}` : '');
    setText(clock, model.seconds === null ? '' : `0:${String(Math.min(59, model.seconds)).padStart(2, '0')}`);
    rows.forEach((row, i) => {
      const card = cards[i];
      setText(card.key, row.key);
      setText(card.label, row.name);
      setText(card.up, row.up);
      setText(card.down, row.down);
      setText(card.who, row.who.length > 3 ? `${row.who.slice(0, 2).join(', ')} +${row.who.length - 2}` : row.who.join(', '));
      setData(card.node, 'option', row.option);
      setData(card.node, 'mine', String(row.mine));
      setData(card.node, 'focus', String(i === focus));
      setData(card.node, 'plain', String(row === model.none));
      if (card.mine !== row.mine) { card.mine = row.mine; card.node.setAttribute('aria-pressed', String(row.mine)); }
    });
    // The last seconds are counted for whoever has not spoken yet.
    if (model.urgent && !model.mine && model.seconds > 0 && ticked !== model.seconds) {
      ticked = model.seconds;
      ctx.sound?.('encoreTick', null, { args: [model.seconds], gain: 0.3, cat: 'alert' });
    }
    stepPad(now);
  }

  // --- the doctrine beside what comes next -----------------------------------
  function markDoctrine(state) {
    const heading = doc.querySelector('.inv-hud .inv-lines-title');
    if (heading) setData(heading, 'doctrine', DOCTRINES[encoreOf(state)?.doctrine]?.name ?? '');
  }

  // --- records -----------------------------------------------------------------
  let before = null, record = null, strip = null;
  const profileBest = () => { try { return ctx.app?.conquestHud?.deploy?.career?.()?.invasion?.best ?? null; } catch { return null; } };
  /** The best waves as they were before this match, by record key. */
  function remember() {
    before = { ...profileBest() };
    for (const [key, wave] of Object.entries(session)) before[key] = Math.max(before[key] | 0, wave);
  }
  function drawRecord() {
    if (!record) { strip?.remove(); strip = null; return; }
    const hero = doc.querySelector('#match-result-screen .vb-match-result-hero');
    if (!hero) return;
    if (!strip) {
      strip = el('p', 'vb-inv-x-record');
      setData(strip, 'fresh', String(record.fresh));
      el('b', '', strip, record.title);
      el('span', '', strip, record.detail);
    }
    if (hero.nextElementSibling !== strip) hero.after(strip);
  }

  const play = (name, options = {}) => ctx.sound?.(name, null, { gain: 0.6, cat: 'alert', priority: 4, ...options });

  return {
    onState(state, match) {
      if (!state) { model = null; return; }
      if (match?.phase === 'post') {
        if (!record && state.report) {
          record = recordModel(state, before ?? profileBest());
          if (record) session[record.key] = Math.max(session[record.key] | 0, record.wave);
        }
      } else if (!before || record) {
        // A new match, also a rematch in the same room.
        record = null;
        remember();
      } else if (state.phase === 'build' && !state.wave && !Object.keys(before).length) remember();
      markDoctrine(state);
    },

    update(dt, frame) {
      drawRecord();
      model = frame.state?.phase === 'build' && frame.match?.phase !== 'post'
        ? voteModel(frame.state, { selfId: ctx.selfId, players: ctx.players, nowMs: frame.serverTime ?? ctx.snapshot?.serverNow ?? null, bindings }) : null;
      const show = !!model && attach();
      if (root.hidden === show) root.hidden = !show;
      if (show) draw(frame.now);
      else shownId = null;
    },

    onEvent(entry) {
      switch (entry[0]) {
        case 'x_encore_vote': play(entry[1] ? 'encoreAsk' : 'encoreCards'); break;
        case 'x_encore_doctrine': {
          const doctrine = DOCTRINES[DOCTRINE_IDS[entry[1]]];
          ctx.announce?.({ key: 'encore:doctrine', tone: 'own', title: doctrine?.name ?? 'BY THE BOOK', detail: doctrine?.up ?? 'NO DOCTRINE. THE GAME AS IT IS', ms: 5200, priority: 4 });
          play('encoreDoctrine');
          break;
        }
        case 'x_encore_go':
          ctx.announce?.({ key: 'encore:go', tone: 'enemy', title: 'ENCORE', detail: `WAVE ${entry[1]} IS TUNING UP`, ms: 5200, priority: 6 });
          play('encoreGo', { gain: 0.7 });
          break;
        case 'x_encore_home': play('encoreHome', { delay: 1.6 }); break;
        case 'x_encore_held': play('encoreApplause', { delay: 2.2 }); break;
        case 'x_encore_glass': {
          const [, x, y, z] = entry;
          ctx.fx?.shards(x, y + 0.6, z, 26, 0.12);
          ctx.fx?.sparks(x, y + 0.6, z, 22, { color: 0xbfeaff, speed: 11, size: 1.1, life: 0.6 });
          ctx.fx?.shakeAt?.(x, y, z, 5);
          ctx.sound?.('encoreGlass', [x, y, z], { gain: 0.8, ref: 9, max: 140 });
          break;
        }
        case 'x_encore_scorch': {
          const [, x, y, z, ms] = entry;
          ctx.fx?.telegraph(x, y, z, SCORCH.spread + SCORCH.radius, ms, 'shell', 'encore:scorch');
          ctx.announce?.({ key: 'encore:scorch', tone: 'warn', title: 'THE POST IS MINED', detail: 'GET WEST OF IT', target: { x, z }, ms: Math.max(3000, ms), priority: 7 });
          ctx.sound?.('encoreFuse', [x, y + 1, z], { args: [ms / 1000], gain: 0.8, ref: 16, max: 160 });
          break;
        }
        default: break;
      }
    },

    dispose() {
      forget();
      root.remove();
      strip?.remove();
      link.remove();
    },
  };
}
