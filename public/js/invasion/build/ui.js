// DOM of the build mode: the bottom hotbar (supply, structures, support calls), the verdict chip,
// the repair / sell card, refusal toasts and the touch buttons. It renders a view model and
// reports presses; index.js owns all state.
import { BUILD_CATALOG, BUILD_KINDS } from '../../../../shared/invasion/build.js';
import { SUPPORT_CALLS } from '../../../../shared/invasion/rules.js';
import { CALLS_PER_PAGE, LINE_CALLS, callPages } from '../../../../shared/invasion/extras/calls.js';
import { iconFor } from './icons.js';

const SHORT_NAMES = {
  sandbags: 'BAGS', steelwall: 'STEEL', wire: 'WIRE', traps: 'TRAPS', mgturret: 'MG', atturret: 'AT GUN', ammo: 'AMMO',
  tesla: 'TESLA', flame: 'FLAME', mortar: 'MORTAR', railgun: 'RAILGUN', springplate: 'SPRING', thresher: 'THRESH', wreckarm: 'ARM', trebuchet: 'JUNK',
  airstrike: 'STRIKE', lance: 'LANCE', resupply: 'DROP', sentry: 'SENTRY', napalm: 'NAPALM', emp: 'EMP',
  bell: 'BELL', freight: 'FREIGHT', decoys: 'DECOYS', hornets: 'HORNETS',
};
const STAGES = ['INTACT', 'CRACKED', 'RUINED', 'COLLAPSED'];
const num = value => Math.round(value).toLocaleString('en-US');

function make(tag, className, parent, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const setHidden = (node, hidden) => { if (node.hidden !== hidden) node.hidden = hidden; };
const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };

/**
 * handlers: { kind(id), call(id), page(), toggle(), rotate(), row(step), repair(), sell(down), fit(slot), rebuild(), close() }.
 */
export function createUi(handlers, touch) {
  const root = make('div', 'invb');
  root.hidden = true;
  root.dataset.touch = touch ? '1' : '0';

  // Every button works on pointerdown: the touch look zone must never see the press.
  const press = (node, fn) => {
    node.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
      fn();
    });
    for (const type of ['touchstart', 'touchend', 'mousedown', 'click']) node.addEventListener(type, event => event.stopPropagation());
  };
  const slot = (parent, id, name, icon) => {
    const node = make('button', 'invb-slot', parent);
    node.type = 'button';
    node.tabIndex = -1;
    node.dataset.id = id;
    node.setAttribute('aria-label', name);
    const key = make('kbd', 'invb-key', node);
    const art = make('span', 'invb-icon', node);
    art.innerHTML = iconFor(icon);
    const label = make('span', 'invb-name', node, SHORT_NAMES[id] ?? name);
    const price = make('span', 'invb-cost', node);
    price.innerHTML = iconFor('supply');
    const cost = make('b', '', price);
    const cool = make('span', 'invb-cool', node);
    cool.hidden = true;
    return { node, key, label, cost, price, cool };
  };

  const toast = make('div', 'invb-toast', root);
  toast.hidden = true;
  toast.setAttribute('role', 'status');
  const verdict = make('div', 'invb-verdict', root);
  verdict.hidden = true;

  const card = make('div', 'invb-card', root);
  card.hidden = true;
  const cardHead = make('div', 'invb-card-head', card);
  const cardName = make('b', '', cardHead);
  const cardStage = make('i', '', cardHead);
  const cardBar = make('div', 'invb-card-bar', card);
  const cardFill = make('span', '', cardBar);
  const cardHp = make('div', 'invb-card-hp', card);
  const cardActions = make('div', 'invb-card-actions', card);
  const repair = make('button', 'invb-card-act invb-repair', cardActions);
  repair.type = 'button';
  repair.tabIndex = -1;
  const repairKey = make('kbd', '', repair);
  const repairText = make('span', '', repair);
  const sell = make('button', 'invb-card-act invb-sell', cardActions);
  sell.type = 'button';
  sell.tabIndex = -1;
  const sellFill = make('em', '', sell);
  const sellKey = make('kbd', '', sell);
  const sellText = make('span', '', sell);
  // The two field modules of a gun (shared/invasion/tower-mods.js).
  const modBox = make('div', 'invb-mods', card);
  modBox.hidden = true;
  make('i', '', modBox, 'FIELD MODULE');
  const mods = [1, 2].map(slot => {
    const node = make('button', 'invb-card-act invb-mod', modBox);
    node.type = 'button';
    node.tabIndex = -1;
    const key = make('kbd', '', node), words = make('span', '', node);
    const name = make('b', '', words), text = make('small', '', words), cost = make('em', '', node);
    press(node, () => handlers.fit(slot));
    return { node, key, name, text, cost };
  });
  press(repair, () => handlers.repair());
  press(sell, () => handlers.sell(true));
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) sell.addEventListener(type, () => handlers.sell(false));

  const bar = make('div', 'invb-bar', root);
  // The radio card keeps clear of this box (radio/card.js); the root itself is full screen.
  bar.dataset.invHotbar = '';
  const head = make('div', 'invb-head', bar);
  head.innerHTML = iconFor('supply');
  make('span', '', head, 'SUPPLY');
  const supply = make('b', '', head);

  const rebuild = make('button', 'invb-rebuild', bar);
  rebuild.type = 'button';
  rebuild.tabIndex = -1;
  rebuild.hidden = true;
  const rebuildKey = make('kbd', '', rebuild), rebuildText = make('span', '', rebuild), rebuildCost = make('b', '', rebuild);
  press(rebuild, () => handlers.rebuild());

  const idleRow = make('div', 'invb-slots invb-calls', bar);
  const buildSlot = slot(idleRow, 'build', 'BUILD', 'build');
  buildSlot.price.innerHTML = '';
  make('b', '', buildSlot.price, `${BUILD_KINDS.length} TYPES`);
  press(buildSlot.node, () => handlers.toggle());
  make('i', 'invb-divider', idleRow);
  const calls = Object.entries(SUPPORT_CALLS).map(([id, rule]) => {
    const s = slot(idleRow, id, rule.name, id);
    press(s.node, () => handlers.call(id));
    return { id, ...s };
  });
  // Places the last page does not use stay empty, so nothing moves when the page turns.
  const pages = callPages(calls);
  const blanks = pages.flatMap((list, page) => Array.from({ length: CALLS_PER_PAGE - list.length }, () => ({ page, node: make('i', 'invb-blank', idleRow) })));
  const turner = make('button', 'invb-page', idleRow);
  turner.type = 'button';
  turner.tabIndex = -1;
  turner.setAttribute('aria-label', 'Turn the page of support calls');
  const turnerKey = make('kbd', 'invb-key', turner);
  const pips = make('span', 'invb-pips', turner);
  const pip = pages.map(() => make('i', '', pips));
  const turnerPage = make('b', '', turner), turnerName = make('span', 'invb-page-name', turner);
  press(turner, () => handlers.page());

  const buildRow = make('div', 'invb-slots invb-kinds', bar);
  buildRow.hidden = true;
  const kinds = BUILD_KINDS.map(id => {
    const s = slot(buildRow, id, BUILD_CATALOG[id].name, id);
    press(s.node, () => handlers.kind(id));
    return { id, ...s };
  });

  const hints = make('div', 'invb-hints', bar);
  hints.hidden = true;

  // Touch: what the keyboard does with R, Q/E and B. Placing and confirming ride the FIRE button.
  const pad = make('div', 'invb-touch', root);
  pad.hidden = true;
  const padButton = (label, fn, className = '') => {
    const node = make('button', `invb-touch-btn ${className}`, pad, label);
    node.type = 'button';
    node.tabIndex = -1;
    press(node, fn);
    return node;
  };
  const padRotate = padButton('ROTATE', () => handlers.rotate());
  const padLess = padButton('−', () => handlers.row(-1), 'is-step');
  const padRow = make('span', 'invb-touch-row', pad);
  const padMore = padButton('+', () => handlers.row(1), 'is-step');
  padButton('CLOSE', () => handlers.close(), 'is-close');

  document.body.appendChild(root);
  let toastUntil = 0, hintKey = '';

  function renderHints(items) {
    const key = JSON.stringify(items);
    if (key === hintKey) return;
    hintKey = key;
    hints.textContent = '';
    for (const [k, label] of items) {
      const item = make('span', 'invb-hint', hints);
      make('kbd', '', item, k);
      make('span', '', item, label);
    }
  }

  return {
    root,
    toast(text, now, tone = 'bad') {
      setText(toast, text);
      toast.dataset.tone = tone;
      toast.hidden = false;
      // Restart the entry animation when the same refusal repeats.
      toast.style.animation = 'none';
      void toast.offsetWidth;
      toast.style.animation = '';
      toastUntil = now + 2200;
    },
    hide() {
      if (root.hidden) return;
      setHidden(root, true);
      document.body.classList.remove('invb-building', 'invb-targeting');
    },
    /**
     * vm: { mode, supply, kind, row, costs: {[kind]: price} | null (under a doctrine), calls: {[id]: {cost, waitMs, cooldownMs}}, page, pageName, otherReady, target, keys,
     *       verdict: {text, ok} | null, card: {name, stage, hp, maxHp, cost, refund, sell, reach, mending, slow, standard,
     *              mods: [{name, text, cost, state}] | null} | null,
     *       order: {cost, count, key} | null (repair and rebuild the whole line) }
     */
    render(vm, now) {
      setHidden(root, false);
      const building = vm.mode === 'build', targeting = vm.mode === 'target';
      document.body.classList.toggle('invb-building', building);
      document.body.classList.toggle('invb-targeting', targeting);
      setData(root, 'mode', vm.mode);
      setText(supply, num(vm.supply));
      const o = vm.order;
      setHidden(rebuild, !o || targeting);
      if (o) {
        setText(rebuildKey, o.key);
        setText(rebuildText, o.count === 1 ? 'REBUILD 1 PIECE' : `REBUILD ALL ${o.count}`);
        setText(rebuildCost, `−${num(o.cost)}`);
        setData(rebuild, 'state', vm.supply >= o.cost ? 'ready' : 'partial');
        setData(rebuild, 'live', touch || building ? '1' : '0');
      }
      setHidden(idleRow, building);
      setHidden(buildRow, !building);
      if (building) {
        kinds.forEach((s, i) => {
          const def = BUILD_CATALOG[s.id], cost = vm.costs?.[s.id] ?? def.cost;
          setText(s.key, vm.keys.slots[i] ?? '');
          setText(s.cost, num(cost));
          setData(s.node, 'deal', cost < def.cost ? 'cheap' : cost > def.cost ? 'dear' : '');
          if (def.cap) setText(s.label, `${SHORT_NAMES[s.id] ?? def.name} ${vm.caps?.[s.id] ?? 0}/${def.cap}`);
          setData(s.node, 'selected', s.id === vm.kind ? '1' : '0');
          setData(s.node, 'poor', vm.supply < cost || (def.cap && vm.caps?.[s.id] >= def.cap) ? '1' : '0');
          if (touch && s.id === vm.kind && s.node.dataset.seen !== '1') s.node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          setData(s.node, 'seen', s.id === vm.kind ? '1' : '0');
        });
      } else {
        setText(buildSlot.key, vm.keys.build);
        setData(idleRow, 'page', String(vm.page));
        for (const blank of blanks) setHidden(blank.node, blank.page !== vm.page);
        setText(turnerKey, vm.keys.page);
        setText(turnerPage, `${vm.page + 1}/${pages.length}`);
        setText(turnerName, vm.pageName);
        pip.forEach((node, i) => { setData(node, 'on', i === vm.page ? '1' : '0'); setData(node, 'ready', i !== vm.page && vm.otherReady ? '1' : '0'); });
        calls.forEach((s, i) => {
          const here = Math.floor(i / CALLS_PER_PAGE) === vm.page;
          setHidden(s.node, !here);
          if (!here) return;
          const call = vm.calls[s.id];
          setText(s.key, vm.keys.calls[i % CALLS_PER_PAGE] ?? '');
          setText(s.cost, num(call.cost));
          setData(s.node, 'selected', targeting && vm.target === s.id ? '1' : '0');
          setData(s.node, 'poor', vm.supply < call.cost ? '1' : '0');
          const cooling = call.waitMs > 0;
          setHidden(s.cool, !cooling);
          setData(s.node, 'cooling', cooling ? '1' : '0');
          if (cooling) {
            setText(s.cool, `${Math.ceil(call.waitMs / 1000)}`);
            s.cool.style.setProperty('--invb-left', `${Math.min(1, call.waitMs / call.cooldownMs).toFixed(3)}`);
          }
        });
      }

      setHidden(hints, touch || !vm.hints?.length);
      if (!touch && vm.hints?.length) renderHints(vm.hints);

      setHidden(verdict, !vm.verdict);
      if (vm.verdict) {
        setText(verdict, vm.verdict.text);
        setData(verdict, 'ok', vm.verdict.ok ? '1' : '0');
      }

      const c = vm.card;
      setHidden(card, !c);
      if (c) {
        setText(cardName, c.name);
        setText(cardStage, STAGES[c.stage] ?? '');
        setData(card, 'stage', String(c.stage));
        setText(cardHp, `${num(c.hp)} / ${num(c.maxHp)}`);
        cardFill.style.width = `${Math.max(0, Math.min(100, c.hp / c.maxHp * 100)).toFixed(1)}%`;
        setText(repairKey, vm.keys.repair);
        setText(repairText, c.building ? 'UNDER CONSTRUCTION' : c.mending === 1 ? 'REPAIRING, STAY CLOSE' : c.mending === 2 ? 'UNDER FIRE, REPAIR HALTED' : !c.reach ? (c.slow ? 'GET CLOSER TO REPAIR' : 'TOO FAR AWAY') : c.cost > 0 ? `${c.slow ? 'REPAIR SLOWLY' : 'REPAIR'}  ${num(c.cost)}` : 'FULL HEALTH');
        setData(repair, 'state', c.mending ? (c.mending === 1 ? 'busy' : 'halted') : c.building || !c.reach || c.cost <= 0 ? 'off' : vm.supply < c.cost ? 'poor' : 'ready');
        setText(sellKey, vm.keys.sell);
        setText(sellText, c.standard ? `${touch ? 'HOLD ' : ''}CLEAR AWAY` : `${touch ? 'HOLD ' : ''}SELL  +${num(c.refund)}`);
        setData(sell, 'state', c.reach ? 'ready' : 'off');
        sellFill.style.width = `${(c.sell * 100).toFixed(1)}%`;
        setHidden(modBox, !c.mods);
        c.mods?.forEach((m, i) => {
          const b = mods[i];
          setText(b.key, m.state === 'fitted' ? '' : vm.keys.mods[i]);
          setText(b.name, m.name);
          setText(b.text, m.text);
          setText(b.cost, m.state === 'fitted' ? 'FITTED' : `−${num(m.cost)}`);
          setData(b.node, 'state', m.state);
        });
      }

      setHidden(pad, !touch || vm.mode === 'idle');
      if (touch && vm.mode !== 'idle') {
        const rows = building;
        setHidden(padRotate, !(building || LINE_CALLS.has(vm.target)));
        setHidden(padLess, !rows);
        setHidden(padRow, !rows);
        setHidden(padMore, !rows);
        setText(padRow, `×${vm.row}`);
      }

      if (!toast.hidden && now >= toastUntil) toast.hidden = true;
    },
    dispose() {
      document.body.classList.remove('invb-building', 'invb-targeting');
      root.remove();
    },
  };
}
