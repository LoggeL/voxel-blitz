// DOM of the build mode: the bottom hotbar (supply, structures, support calls), the Strategic
// Top-Down Build View command controls (Option C: top segmented perspective switch + right-edge
// camera & flatten/level action rail), the verdict chip, the repair / sell card, refusal toasts
// and the touch buttons. It renders a view model and reports presses; index.js owns all state.
import { BUILD_CATALOG, BUILD_KINDS } from '../../../../shared/invasion/build.js';
import { SUPPORT_CALLS } from '../../../../shared/invasion/rules.js';
import { LINE_CALLS } from '../../../../shared/invasion/extras/calls.js';
import { TOWER_MODS } from '../../../../shared/invasion/tower-mods.js';
import { iconFor } from './icons.js';
import { BUILD_NOTES } from './notes.js';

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
 * handlers: { kind(id), call(id), toggle(), rotate(), row(step), height(step), level(), repair(),
 *             sell(down), fit(slot), rebuild(), close(), perspective(mode), tool(mode),
 *             zoom(steps), camRotate(dir), recenter(), unpin() }.
 */
export function createUi(handlers, touch) {
  const root = make('div', 'invb');
  root.hidden = true;
  root.dataset.touch = touch ? '1' : '0';

  // Every button works on pointerdown: the touch look zone and strategic canvas must never see the press.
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

  // --- Strategic Top-Down controls (Option C: top perspective switch + right-edge action rail) ---
  const stratTop = make('div', 'invb-strat invb-strat-top', root);
  stratTop.hidden = true;
  const viewSwitch = make('div', 'invb-seg', stratTop);
  viewSwitch.setAttribute('role', 'group');
  viewSwitch.setAttribute('aria-label', 'Build camera view');
  const topDownBtn = make('button', 'invb-seg-btn', viewSwitch);
  topDownBtn.type = 'button';
  topDownBtn.tabIndex = -1;
  topDownBtn.dataset.view = 'topdown';
  make('i', 'invb-dot', topDownBtn);
  make('span', '', topDownBtn, 'TOP-DOWN');
  const firstPersonBtn = make('button', 'invb-seg-btn', viewSwitch);
  firstPersonBtn.type = 'button';
  firstPersonBtn.tabIndex = -1;
  firstPersonBtn.dataset.view = 'firstperson';
  make('span', '', firstPersonBtn, touch ? '1ST PERSON' : 'FIRST-PERSON');
  const viewKey = make('kbd', '', firstPersonBtn, touch ? '' : 'C');
  press(topDownBtn, () => handlers.perspective?.('topdown'));
  press(firstPersonBtn, () => handlers.perspective?.('firstperson'));

  const exitBtn = make('button', 'invb-strat-exit', stratTop);
  exitBtn.type = 'button';
  exitBtn.tabIndex = -1;
  make('span', '', exitBtn, 'EXIT');
  const exitKey = make('kbd', '', exitBtn);
  press(exitBtn, () => handlers.close());

  // Right-edge floating action rail (camera zoom/rotate/recenter + prominent LEVEL/FLATTEN pill).
  const stratRail = make('div', 'invb-strat invb-strat-rail', root);
  stratRail.hidden = true;
  const camCluster = make('div', 'invb-cam-cluster', stratRail);
  const railBtn = (parent, className, label, title, fn, html = null) => {
    const node = make('button', className, parent);
    node.type = 'button';
    node.tabIndex = -1;
    node.title = title;
    node.setAttribute('aria-label', title);
    if (html) node.innerHTML = html;
    else node.textContent = label;
    press(node, fn);
    return node;
  };
  railBtn(camCluster, 'invb-cam-btn', '+', 'Zoom in', () => handlers.zoom?.(-1.5));
  railBtn(camCluster, 'invb-cam-btn', '−', 'Zoom out', () => handlers.zoom?.(1.5));
  railBtn(camCluster, 'invb-cam-btn is-icon', '', 'Rotate camera left', () => handlers.camRotate?.(1), iconFor('rotateLeft'));
  railBtn(camCluster, 'invb-cam-btn is-icon', '', 'Rotate camera right', () => handlers.camRotate?.(-1), iconFor('rotateRight'));
  railBtn(camCluster, 'invb-cam-btn is-icon', '', 'Recenter camera', () => handlers.recenter?.(), iconFor('recenter'));

  const levelPill = make('button', 'invb-level-pill', stratRail);
  levelPill.type = 'button';
  levelPill.tabIndex = -1;
  levelPill.setAttribute('aria-label', 'Toggle level ground tool');
  const levelIcon = make('span', 'invb-level-icon', levelPill);
  levelIcon.innerHTML = iconFor('level');
  make('span', 'invb-level-label', levelPill, 'LEVEL');
  const levelKey = make('kbd', '', levelPill);
  press(levelPill, () => handlers.level());

  const toast = make('div', 'invb-toast', root);
  toast.hidden = true;
  toast.setAttribute('role', 'status');
  const verdict = make('div', 'invb-verdict', root);
  verdict.hidden = true;
  // Out of build mode: the gun in view takes a module. Tapping it is as good as the key.
  const offer = make('button', 'invb-offer', root);
  offer.type = 'button';
  offer.tabIndex = -1;
  offer.hidden = true;
  const offerKey = make('kbd', '', offer), offerText = make('span', '', offer);
  press(offer, () => handlers.toggle());

  const card = make('div', 'invb-card', root);
  card.hidden = true;
  const cardHead = make('div', 'invb-card-head', card);
  const cardName = make('b', '', cardHead);
  const cardStage = make('i', '', cardHead);
  const cardClose = make('button', 'invb-card-close', cardHead, '×');
  cardClose.type = 'button';
  cardClose.tabIndex = -1;
  cardClose.hidden = true;
  cardClose.setAttribute('aria-label', 'Close structure card');
  press(cardClose, () => handlers.unpin?.());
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
  make('i', '', modBox, 'UPGRADE · PICK ONE');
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
  const stratBadge = make('em', 'invb-strat-badge', head);
  stratBadge.hidden = true;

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

  // What the piece in hand is for (docs/design/invasion/explain/, draft A).
  const about = make('div', 'invb-about', bar);
  about.hidden = true;
  const aboutName = make('b', '', about), aboutText = make('span', '', about), aboutGood = make('i', '', about), aboutMods = make('small', '', about);

  const buildRow = make('div', 'invb-slots invb-kinds', bar);
  buildRow.hidden = true;
  const kinds = BUILD_KINDS.map(id => {
    const s = slot(buildRow, id, BUILD_CATALOG[id].name, id);
    press(s.node, () => handlers.kind(id));
    return { id, ...s };
  });

  const hints = make('div', 'invb-hints', bar);
  hints.hidden = true;

  // Touch: what the keyboard does with R, Q/E, PgUp/PgDn, F and B.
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
  const padHeight = [padButton('▼', () => handlers.height(-1), 'is-step'), padButton('▲', () => handlers.height(1), 'is-step')];
  const padLevel = padButton('LEVEL', () => handlers.level());
  const padClose = padButton('CLOSE', () => handlers.close(), 'is-close');

  document.body.appendChild(root);
  let toastUntil = 0, hintKey = '', lastBarH = 0;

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
      document.body.classList.remove('invb-building', 'invb-targeting', 'invb-strategic');
    },
    /**
     * vm: { mode, strategic, canStrategic, tool, supply, kind, row, costs, belt, calls, caps, target, keys,
     *       verdict, card, hints, order, offer }
     */
    render(vm, now) {
      setHidden(root, false);
      const building = vm.mode === 'build', targeting = vm.mode === 'target';
      const strat = building && !!vm.strategic;
      const leveling = strat && vm.tool === 'level';
      document.body.classList.toggle('invb-building', building);
      document.body.classList.toggle('invb-targeting', targeting);
      setData(root, 'mode', vm.mode);
      setData(root, 'strategic', strat ? '1' : '0');
      setData(root, 'tool', leveling ? 'level' : 'build');
      setText(supply, num(vm.supply));

      // Strategic top switch & right-edge action rail.
      setHidden(stratTop, !(building && vm.canStrategic));
      if (building && vm.canStrategic) {
        setData(topDownBtn, 'active', strat ? '1' : '0');
        setData(firstPersonBtn, 'active', strat ? '0' : '1');
        setText(viewKey, vm.keys.view ?? '');
        setText(exitKey, vm.keys.build ?? '');
      }
      setHidden(stratRail, !strat);
      if (strat) {
        setData(levelPill, 'active', leveling ? '1' : '0');
        setText(levelKey, vm.keys.level ?? '');
      }
      setHidden(stratBadge, !strat);
      if (strat) {
        setText(stratBadge, leveling ? 'LEVEL TERRAIN · FREE' : 'STRATEGIC TOP-DOWN');
        setData(stratBadge, 'tone', leveling ? 'level' : 'build');
      }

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
      setHidden(about, !building);
      setHidden(offer, !vm.offer);
      if (vm.offer) {
        setText(offerKey, vm.offer.key);
        setText(offerText, `UPGRADE ${vm.offer.name}`);
      }
      if (building) {
        if (leveling) {
          setText(aboutName, 'LEVEL GROUND');
          setText(aboutText, touch ? 'Tap damaged craters or rubble to restore flat buildable ground' : 'Click or drag across craters and rubble to restore level ground');
          setText(aboutGood, 'FREE · FRONT ZONE');
          setHidden(aboutMods, true);
        } else {
          const note = BUILD_NOTES[vm.kind], mods = TOWER_MODS[vm.kind];
          setText(aboutName, BUILD_CATALOG[vm.kind].name);
          setText(aboutText, note?.does ?? '');
          setText(aboutGood, note?.good.length ? `FOR ${note.good.join(' + ')}` : '');
          setText(aboutMods, mods ? `UPGRADE LATER: ${mods.map(m => m.name).join(' OR ')}` : '');
          setHidden(aboutMods, !mods);
        }
        kinds.forEach((s, i) => {
          const def = BUILD_CATALOG[s.id], cost = vm.costs?.[s.id] ?? def.cost;
          setText(s.key, vm.keys.slots[i] ?? '');
          setText(s.cost, num(cost));
          setData(s.node, 'deal', cost < def.cost ? 'cheap' : cost > def.cost ? 'dear' : '');
          if (def.cap) setText(s.label, `${SHORT_NAMES[s.id] ?? def.name} ${vm.caps?.[s.id] ?? 0}/${def.cap}`);
          setData(s.node, 'selected', !leveling && s.id === vm.kind ? '1' : '0');
          setData(s.node, 'poor', vm.supply < cost || (def.cap && vm.caps?.[s.id] >= def.cap) ? '1' : '0');
          if (touch && !leveling && s.id === vm.kind && s.node.dataset.seen !== '1') s.node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          setData(s.node, 'seen', !leveling && s.id === vm.kind ? '1' : '0');
        });
      } else {
        setText(buildSlot.key, vm.keys.build);
        calls.forEach(s => {
          // Only the calls of the loadout, in its order.
          const at = vm.belt.indexOf(s.id);
          setHidden(s.node, at < 0);
          if (at < 0) return;
          const call = vm.calls[s.id];
          if (s.node.style.order !== String(at + 1)) s.node.style.order = String(at + 1);
          setText(s.key, vm.keys.calls[at] ?? '');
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
      if (strat && vm.verdict) verdict.dataset.invHotbar = '';
      else delete verdict.dataset.invHotbar;
      if (vm.verdict) {
        setText(verdict, vm.verdict.text);
        setData(verdict, 'ok', vm.verdict.ok ? '1' : '0');
      }

      const c = vm.card;
      setHidden(card, !c);
      if (c) {
        setText(cardName, c.name);
        setText(cardStage, STAGES[c.stage] ?? '');
        setHidden(cardClose, !c.pinned);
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

      setHidden(pad, !touch || vm.mode === 'idle' || (strat && leveling));
      if (touch && vm.mode !== 'idle') {
        const rows = building && !leveling;
        setHidden(padRotate, !(rows || LINE_CALLS.has(vm.target)));
        setHidden(padLess, !rows);
        setHidden(padRow, !rows);
        setHidden(padMore, !rows);
        for (const node of padHeight) setHidden(node, !rows);
        // In strategic view, LEVEL lives on the right action rail and EXIT lives in the top bar.
        setHidden(padLevel, strat || !building);
        setHidden(padClose, strat);
        setText(padRow, `×${vm.row}`);
      }

      if (strat) {
        const bh = Math.round(bar.offsetHeight || 0);
        if (bh > 0 && bh !== lastBarH) {
          lastBarH = bh;
          root.style.setProperty('--invb-bar-h', `${bh}px`);
        }
      }
      if (!toast.hidden && now >= toastUntil) toast.hidden = true;
    },
    dispose() {
      document.body.classList.remove('invb-building', 'invb-targeting', 'invb-strategic');
      root.remove();
    },
  };
}
