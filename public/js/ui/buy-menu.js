import { buildTttShop, syncTttShop } from './ttt-shop.js';
import { matchesBinding } from '../keybindings.js';
import { buildBastionArmory, syncBastionArmory, bastionPurchaseId } from './bastion-armory.js';
import { WEAPONS } from '../../../shared/combatmath.js';
import { CHAOS_UPGRADES, chaosLevel, chaosPurchaseId } from '../../../shared/chaos.js';
import { MODE_RULES, WEAPON_PRICES, buyWindowOpen } from '../../../shared/modes.js';
import {
  el,
  WEAPON_NAMES,
  THROWABLE_NAMES,
  WEAPON_CLASSES,
  WEAPON_SHORT_CLASSES,
  WEAPON_BUY_ORDER,
  GRENADE_HUD_ICONS,
  weaponImagePath,
  weaponCardStats,
  formatClock,
} from './hud-support.js';
import { GRENADE_TYPE_IDS } from '../../../shared/grenade-rules.js';
import { buildArmoryInspector, buildDamageMeter, paintArmoryInspector } from './snd-armory.js';

/**
 * Touch: how long the confirm button reports a sent order. Re-tapping that row meanwhile
 * cannot order it again, so the server's answer is in before it could charge twice.
 */
const ORDER_HOLD_MS = 900;

/**
 * Owns the S&D armory dialog and all of its mutable state. The host exposes
 * read-only primitive queries only: mode(), isAlive(), settingsOpen(), and
 * isLobbyOpen(). Closing settings is injected separately from those queries.
 */
export class BuyMenuController {
  constructor(host = {}, dismissSettings = null, navigation = null) {
    this.host = host;
    this.navigation = navigation;
    this.dismissSettings = typeof dismissSettings === 'function' ? dismissSettings : () => {};

    this._buyMenuCallbacks = null;
    this._buyMenuOpen = false;
    this._buyMenuState = {
      phase: 'idle',
      credits: 0,
      owned: [],
    };
    this.buyDom = {};
    this._buyPreviousFocus = null;
    this._onBuyKeyDown = null;
    this._isClosingBuyMenu = false;
    this._ownsRoot = false;
    this._deferredTimers = new Set();
    this._paintedState = null;
    // S&D: the weapon the inspector shows.
    this._inspected = null;
    // S&D touch: a row tap arms the confirm button for exactly one order.
    this._armed = false;
    this._sentTimer = null;
    // Bastion: an armory card hands a blueprint to the build controller.
    this._onSelectStructure = null;
    this._bastionRequest = 0;
  }

  ensureBuyMenu() {
    const mode = this._shopMode();
    if (this.buyDom.root && this.buyDom.mode === mode) return this.buyDom.root;

    let root = document.getElementById('buy-menu');
    if (!root) {
      root = el('div', 'hidden', document.body, 'buy-menu');
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'buy-title');
      root.setAttribute('aria-hidden', 'true');
      this._ownsRoot = true;
    }

    root.innerHTML = '';
    // Every shop reuses this root; drop the previous builder's key handler.
    root.onkeydown = null;
    // S&D lays out a tile grid with an inspector on desktop and one screen of
    // select-then-confirm rows beside it on touch (style.css).
    root.classList.toggle('vb-snd-shop', mode === 'snd');
    if (mode === 'ttt') {
      root.style.display = 'none';
      this.buyDom = buildTttShop(root, item => { if (this._isAdmitted()) this._buyMenuCallbacks?.onBuy?.(`ttt:${item}`); }, () => this.toggleBuyMenu(false));
      this._paintedState = null;
      return root;
    }
    if (mode === 'bastion') {
      root.style.display = 'none';
      this.buyDom = buildBastionArmory(root, (action,item) => this.purchaseBastion(action,item),
        () => this.toggleBuyMenu(false),
        (kind) => { this.toggleBuyMenu(false); this._onSelectStructure?.(kind); });
      this._paintedState = null;
      this.syncBuyMenuUI();
      return root;
    }
    this._paintedState = null;
    root.classList.toggle('vb-chaos-shop', mode === 'chaos');
    root.style.display = 'none';

    const panel = el('div', 'vb-buy-panel', root);
    const header = el('div', 'vb-buy-header', panel);

    const titlesBox = el('div', 'vb-buy-titles', header);
    const title = el('h2', 'vb-title', titlesBox, 'buy-title');
    title.textContent = mode === 'chaos' ? 'CHAOS LAB' : 'ARMORY';
    // Narrow touch headers keep the first word only.
    if (mode !== 'chaos') el('span', 'vb-buy-title-long', title).textContent = ' REQUISITION';
    const sub = el('div', 'vb-sub', titlesBox);
    sub.textContent = mode === 'chaos' ? 'Find hidden cash or earn credits from kills. Upgrades survive death.' : 'Search & Destroy · Buy before the round goes live';

    const metaBox = el('div', 'vb-buy-meta-row', header);

    const credMeta = el('div', 'vb-buy-meta-item', metaBox);
    el('span', 'vb-label', credMeta).textContent = 'CREDITS BALANCE';
    const credVal = el('span', 'vb-buy-credits-val', credMeta, 'buy-credits-val');
    credVal.textContent = '$ 800';

    // Time left to buy, from the authoritative prep deadline: the dialog covers the match clock.
    let countdown = null, timeBar = null;
    if (mode === 'snd') {
      const timeMeta = el('div', 'vb-buy-meta-item vb-buy-time', metaBox);
      el('span', 'vb-label', timeMeta).textContent = 'TIME LEFT';
      countdown = el('span', 'vb-buy-countdown', timeMeta, 'buy-countdown');
      countdown.textContent = '--';
      timeBar = el('i', '', el('div', 'vb-buy-timebar', header), 'buy-timebar');
    }

    const phaseMeta = el('div', 'vb-buy-meta-item vb-buy-status', metaBox);
    el('span', 'vb-label', phaseMeta).textContent = 'STATUS';
    const phaseVal = el('span', 'vb-buy-phase-val', phaseMeta, 'buy-phase-val');
    phaseVal.textContent = 'PREP PHASE';

    const closeBtn = el('button', 'vb-buy-close-btn', metaBox, 'buy-close-btn');
    closeBtn.type = 'button';
    el('span', 'vb-buy-close-x', closeBtn).textContent = '✕';
    el('span', 'vb-buy-close-text', closeBtn).textContent = ' CLOSE';
    el('span', 'vb-buy-close-key', closeBtn).textContent = ' [ESC]';
    closeBtn.setAttribute('aria-label', mode === 'chaos' ? 'Close Chaos Lab' : 'Close Armory Requisition');

    const main = mode === 'snd' ? el('div', 'vb-buy-main', panel) : panel;
    const grid = el('div', 'vb-buy-grid', main, 'buy-grid');
    const cards = {};
    const art = [];

    const itemOrder = mode === 'chaos' ? Object.keys(CHAOS_UPGRADES) : WEAPON_BUY_ORDER;
    itemOrder.forEach((wid, index) => {
      const def = WEAPONS[wid] || {};
      const price = WEAPON_PRICES[wid] || 0;
      // 1..9 then 0 for the tenth entry, matching the digit shortcuts below.
      const keyNumber = (index + 1) % 10;

      const card = el('div', 'vb-buy-card', grid, `buy-card-${wid}`);
      card.dataset.wid = wid;

      const cardTop = el('div', 'vb-buy-card-top', card);
      const keyBadge = el('span', 'vb-buy-key-badge', cardTop);
      // Digits reach the first ten cards only; later cards are bought by click or Tab + Enter.
      // The S&D desktop tiles draw the digit as a key cap and hide the brackets.
      if (index < 10) {
        el('span', 'vb-buy-key-bracket', keyBadge).textContent = '[';
        el('span', '', keyBadge).textContent = String(keyNumber);
        el('span', 'vb-buy-key-bracket', keyBadge).textContent = ']';
      } else {
        keyBadge.textContent = 'CLICK';
        keyBadge.classList.add('is-click');
      }

      const priceBadge = el('span', 'vb-buy-price-badge', cardTop, `buy-price-${wid}`);
      priceBadge.textContent = price > 0 ? `$${price.toLocaleString()}` : 'FREE';

      const cardBody = el('div', 'vb-buy-card-body', card);
      const nameEl = el('div', 'vb-buy-wname', cardBody);
      nameEl.textContent = WEAPON_NAMES[wid] || THROWABLE_NAMES[wid] || def.name || wid.toUpperCase();

      const classEl = el('div', 'vb-buy-wclass', cardBody);
      classEl.textContent = (mode === 'snd' && WEAPON_SHORT_CLASSES[wid]) || WEAPON_CLASSES[wid] || 'TACTICAL WEAPON';

      const statsEl = el('div', 'vb-buy-wstats', cardBody, mode === 'snd' ? `buy-stats-${wid}` : undefined);
      statsEl.textContent = weaponCardStats(def);

      let ownedTag = null;
      if (mode === 'snd') {
        // Lazy until a prep phase opens (setBuyMenuState): other modes build this
        // armory too and never show it.
        const image = el('img', 'vb-buy-art vb-weapon-art', cardBody);
        image.loading = 'lazy';
        image.src = weaponImagePath(wid);
        image.dataset.weaponId = wid;
        image.alt = '';
        image.draggable = false;
        art.push(image);
        buildDamageMeter(cardBody, def);
        ownedTag = el('span', 'vb-buy-owned-tag', card);
      }

      const stages = [];
      if (mode === 'chaos') {
        classEl.textContent = GRENADE_TYPE_IDS.includes(wid) ? 'GRENADE EXPERIMENTS' : 'WEAPON EXPERIMENTS';
        classEl.remove();
        statsEl.remove();
        const isWeapon = Boolean(WEAPONS[wid]);
        const image = el('img', `vb-chaos-weapon-image${isWeapon ? ' vb-weapon-art' : ' vb-chaos-grenade-image'}`, cardBody);
        image.src = isWeapon ? weaponImagePath(wid) : GRENADE_HUD_ICONS[wid] || '';
        if (isWeapon) image.dataset.weaponId = wid;
        image.alt = '';
        image.draggable = false;
        cardBody.insertBefore(image, nameEl);
        const ladder = el('ol', 'vb-chaos-ladder', cardBody);
        CHAOS_UPGRADES[wid].forEach((upgrade) => {
          const stage = el('li', 'vb-chaos-stage', ladder);
          const heading = el('strong', '', stage);
          heading.textContent = `${upgrade.name} · $${upgrade.price}`;
          el('span', '', stage).textContent = upgrade.description;
          stages.push(stage);
        });
      }

      const cardBottom = el('div', 'vb-buy-card-bottom', card);
      const buyBtn = el('button', 'vb-btn vb-buy-btn', cardBottom, `buy-btn-${wid}`);
      buyBtn.type = 'button';
      buyBtn.textContent = `BUY $${price.toLocaleString()}`;
      buyBtn.dataset.wid = wid;

      buyBtn.addEventListener('click', (event) => {
        event.preventDefault();
        // A thumb on a scrolling list must not spend money: touch rows only select.
        if (mode === 'snd' && this._isTouch()) this._chooseWeapon(wid);
        else this.triggerPurchase(wid);
      });

      if (mode === 'snd') {
        buyBtn.setAttribute('aria-describedby', `buy-stats-${wid}`);
        // Hover and focus preview on desktop only; on touch the confirm button buys what
        // was tapped, so nothing else may move the inspector.
        const preview = () => { if (!this._isTouch()) this._inspectWeapon(wid); };
        card.addEventListener('pointerenter', preview);
        card.addEventListener('focusin', preview);
      }

      cards[wid] = {
        card,
        priceBadge,
        buyBtn,
        price,
        stages,
        ownedTag,
      };
    });
    const inspector = mode === 'snd' ? buildArmoryInspector(main) : null;
    inspector?.confirm.addEventListener('click', (event) => {
      event.preventDefault();
      this._confirmChoice();
    });

    const footer = el('div', 'vb-buy-footer', panel);
    const hint = el('span', 'vb-buy-footer-hint', footer);
    hint.textContent = '[1-9, 0] FIRST 10 ITEMS · CLICK OR TAB + ENTER FOR ALL · [ESC] CLOSE';

    this.buyDom = {
      root,
      mode,
      itemOrder,
      panel,
      credVal,
      phaseVal,
      countdown,
      timeBar,
      closeBtn,
      cards,
      inspector,
      art: mode === 'snd' ? art : null,
    };

    closeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      this.toggleBuyMenu(false);
    });

    if (!this._onBuyKeyDown) {
      this._onBuyKeyDown = (event) => {
        if (!this._buyMenuOpen) return;

        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.toggleBuyMenu(false);
          return;
        }
        // TTT and Bastion trap Tab and handle keys through their own root handler.
        if (this.buyDom.mode !== 'snd' && this.buyDom.mode !== 'chaos') return;

        // The shared Input controller owns the buy-key toggle, including custom digits/Tab.
        if (matchesBinding(event, 'buy')) return;
        if (event.key === 'Tab') {
          const buttons = [...this.buyDom.root.querySelectorAll('button:not(:disabled),select:not(:disabled)')];
          if (buttons.length) {
            event.preventDefault();
            event.stopPropagation();
            const current = buttons.indexOf(document.activeElement);
            buttons[(current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
          }
          return;
        }
        if (event.repeat) return;

        let digitIndex = -1;
        if (event.code >= 'Digit1' && event.code <= 'Digit9') {
          digitIndex = parseInt(event.code.replace('Digit', ''), 10) - 1;
        } else if (event.code === 'Digit0') {
          digitIndex = 9; // 0 trails 9 as the tenth weapon shortcut
        } else if (event.code >= 'Numpad1' && event.code <= 'Numpad9') {
          digitIndex = parseInt(event.code.replace('Numpad', ''), 10) - 1;
        } else if (event.code === 'Numpad0') {
          digitIndex = 9;
        }

        if (digitIndex >= 0 && digitIndex < this.buyDom.itemOrder.length) {
          event.preventDefault();
          event.stopPropagation();
          // A key must not leave the touch confirm button armed for another weapon.
          this._armed = false;
          // Show what the key asked for, so a refused purchase explains itself.
          this._inspectWeapon(this.buyDom.itemOrder[digitIndex]);
          this.triggerPurchase(this.buyDom.itemOrder[digitIndex]);
        }
      };
      document.addEventListener('keydown', this._onBuyKeyDown, true);
    }

    this.syncBuyMenuUI();
    return root;
  }

  setupBuyMenu({ onBuy, onClose, onSelectStructure } = {}) {
    this._buyMenuCallbacks = { onBuy, onClose };
    if (typeof onSelectStructure === 'function') this._onSelectStructure = onSelectStructure;
    this.ensureBuyMenu();
  }

  /** Host callback for the FORTIFICATIONS cards; survives later setupBuyMenu calls. */
  setStructureCallback(onSelectStructure) {
    this._onSelectStructure = typeof onSelectStructure === 'function' ? onSelectStructure : null;
  }

  /** Marks the blueprint the build controller holds so its card reads as selected. */
  setSelectedStructure(kind) {
    if (!this.buyDom.root || this.buyDom.mode !== 'bastion' || this.buyDom.selectedKind === (kind || null)) return;
    this.buyDom.selectedKind = kind || null;
    this._paintedState = null;
    if (this._buyMenuOpen) this.syncBuyMenuUI();
  }

  /**
   * Bastion purchase through the shared grammar. `build` carries the placement
   * cell and facing; the dialog need not be open (the build controller places
   * with it closed). Admission (phase, alive, no overlay) is checked here.
   */
  purchaseBastion(action, item = null, cell = null, facing = 0) {
    if (this.host.mode?.() !== 'bastion' || !this._isAdmitted()) return false;
    const state = this._buyMenuState;
    if (!state.bastion) return false;
    this._bastionRequest = Math.max(this._bastionRequest || 0, state.bastionSelf?.request || 0) + 1;
    const id = bastionPurchaseId(state.bastion, this._bastionRequest, action, item, cell, facing);
    return this._buyMenuCallbacks?.onBuy?.(id) !== false;
  }

  setBuyMenuState({ ttt, open, phase, credits, owned, chaosUpgrades, bastion, bastionSelf, prepRemainingMs } = {}) {
    if (prepRemainingMs !== undefined) this._buyMenuState.prepRemainingMs = prepRemainingMs;
    if (ttt !== undefined) this._buyMenuState.ttt = ttt;
    if (bastion !== undefined) this._buyMenuState.bastion = bastion;
    if (bastionSelf !== undefined) this._buyMenuState.bastionSelf = bastionSelf;
    if (phase !== undefined) this._buyMenuState.phase = phase;
    if (credits !== undefined) this._buyMenuState.credits = Number(credits) || 0;
    if (owned !== undefined) {
      this._buyMenuState.owned = Array.isArray(owned) ? owned.slice() : [];
    }

    if (chaosUpgrades !== undefined) this._buyMenuState.chaosUpgrades = { ...chaosUpgrades };
    if (this.buyDom.root && this.buyDom.mode !== this._shopMode()) {
      this.closeBuyMenuDirect();
      this.ensureBuyMenu();
    }
    // Fetch the tile art as the S&D buy window starts, not when B is first pressed.
    if (this.buyDom.art && this._buyMenuState.phase === 'prep' && (this.host.mode?.() ?? 'snd') === 'snd') {
      for (const image of this.buyDom.art) image.loading = 'eager';
      this.buyDom.art = null;
    }

    const admitted = this._isAdmitted();
    if (open !== undefined) {
      if (open && admitted && !this._buyMenuOpen && !this._isClosingBuyMenu) {
        this.toggleBuyMenu(true);
      } else if ((!open || !admitted) && this._buyMenuOpen) {
        this.toggleBuyMenu(false);
      }
    } else if (this._buyMenuOpen && !admitted) {
      this.toggleBuyMenu(false);
    }

    if (this._buyMenuOpen) this.syncBuyMenuUI();
  }

  toggleBuyMenu(force) {
    this.ensureBuyMenu();
    const shouldOpen = force !== undefined ? !!force : !this._buyMenuOpen;

    if (shouldOpen) {
      if (this._isClosingBuyMenu || !this._isAdmitted()) return false;

      this.dismissSettings();
      this._buyMenuOpen = true;
      this.navigation?.open(this, () => this.toggleBuyMenu(false));
      const root = this.buyDom.root;
      if (root) {
        root.classList.remove('hidden');
        root.style.display = 'flex';
        root.setAttribute('aria-hidden', 'false');
      }

      this._buyPreviousFocus = document.activeElement;
      // The inspector starts on what you carry: your most expensive weapon.
      const owned = this._buyMenuState.owned || [];
      const carried = (this.buyDom.itemOrder || [])
        .filter((wid) => owned.includes(wid))
        .sort((a, b) => (WEAPON_PRICES[b] || 0) - (WEAPON_PRICES[a] || 0))[0];
      this._inspected = carried || 'rifle';
      this._armed = false;
      this._releaseOrder();
      this._paintedState = null;
      this.syncBuyMenuUI();

      this._defer(() => {
        try {
          if (this._buyMenuOpen && this.buyDom.closeBtn) {
            this.buyDom.closeBtn.focus();
          }
        } catch (_) {}
      });

      return true;
    }

    if (this._isClosingBuyMenu) return false;
    const wasOpen = this._buyMenuOpen;
    this.closeBuyMenuDirect();
    if (wasOpen && typeof this._buyMenuCallbacks?.onClose === 'function') {
      this._isClosingBuyMenu = true;
      try {
        this._buyMenuCallbacks.onClose();
      } finally {
        this._isClosingBuyMenu = false;
      }
    }
    return false;
  }

  closeBuyMenuDirect() {
    this._buyMenuOpen = false;
    this.navigation?.close(this);
    const root = this.buyDom.root;
    if (root) {
      root.classList.add('hidden');
      root.style.display = 'none';
      root.setAttribute('aria-hidden', 'true');
    }

    const previousFocus = this._buyPreviousFocus;
    this._buyPreviousFocus = null;
    if (
      previousFocus
      && !root?.contains(previousFocus)
      && typeof previousFocus.focus === 'function'
    ) {
      try { previousFocus.focus(); } catch (_) {}
    }
  }

  isBuyMenuOpen() {
    return !!this._buyMenuOpen;
  }

  /** Sends one purchase request; false when nothing was sent. */
  triggerPurchase(wid) {
    if (!wid) return false;
    const cardData = this.buyDom.cards && this.buyDom.cards[wid];
    if (!cardData) return false;

    if (!this._isAdmitted() || !this._buyMenuOpen) return false;
    if (this._isChaosMode()) {
      const level = chaosLevel(this._buyMenuState, wid);
      const upgrade = CHAOS_UPGRADES[wid]?.[level];
      if (!upgrade || this._buyMenuState.credits < upgrade.price) return false;
      return this._buyMenuCallbacks?.onBuy?.(chaosPurchaseId(wid, level)) !== false;
    }

    if (this._buyMenuState.credits < cardData.price) return false;

    if (typeof this._buyMenuCallbacks?.onBuy !== 'function') return false;
    return this._buyMenuCallbacks.onBuy(wid) !== false;
  }

  syncBuyMenuUI() {
    const dom = this.buyDom;
    if (!dom.root) return;

    // The countdown ticks on its own, outside the economy repaint below.
    if (this._buyMenuOpen) this._syncCountdown();

    // Store incoming state while closed, and repaint an open dialog only when
    // the fields it actually presents change. Successive snapshots often
    // contain the same authoritative economy.
    const state = this._buyMenuState;
    const painted = JSON.stringify([dom.mode, this._isAdmitted(), this._isAlive(), this._isTouch(),
      state.phase, state.credits, state.owned, state.ttt, state.chaosUpgrades, state.bastion, state.bastionSelf]);
    if (painted === this._paintedState) return;
    this._paintedState = painted;
    if (dom.mode === 'ttt') { syncTttShop(dom,state); return; }
    if (dom.mode === 'bastion') { syncBastionArmory(dom,state); return; }

    if (this._isChaosMode()) {
      this._syncChaosUI();
      return;
    }

    const credits = this._buyMenuState.credits;
    const owned = this._buyMenuState.owned || [];
    const phase = this._buyMenuState.phase;
    const isPrep = phase === 'prep';
    const isAlive = this._isAlive();
    const touch = this._isTouch();
    this._paintInspector();

    if (dom.credVal) {
      dom.credVal.textContent = `$ ${Number(credits).toLocaleString()}`;
    }

    if (dom.phaseVal) {
      dom.phaseVal.textContent = isPrep ? 'PREP (BUY OPEN)' : 'CLOSED (LOCKED)';
      dom.phaseVal.classList.toggle('is-open', isPrep);
      dom.phaseVal.classList.toggle('is-closed', !isPrep);
    }

    if (!dom.cards) return;
    for (const wid of WEAPON_BUY_ORDER) {
      const item = dom.cards[wid];
      if (!item) continue;

      const isOwned = owned.includes(wid);
      const canAfford = credits >= item.price;
      const { buyBtn, card } = item;
      const weaponName = WEAPON_NAMES[wid] || wid.toUpperCase();

      card.classList.toggle('is-owned', isOwned);
      card.classList.toggle('is-unaffordable', !isOwned && !canAfford);
      card.classList.toggle('can-buy', !isOwned && canAfford && isPrep && isAlive);
      card.classList.toggle('is-locked', !isPrep || !isAlive);
      if (item.ownedTag) item.ownedTag.textContent = isOwned ? 'OWNED' : '';

      if (!isAlive) {
        buyBtn.textContent = 'ELIMINATED';
        buyBtn.disabled = true;
        buyBtn.setAttribute('aria-disabled', 'true');
        buyBtn.title = `Armory locked · Player eliminated (${weaponName})`;
      } else if (!isPrep) {
        buyBtn.textContent = item.price > 0
          ? `LOCKED · $${item.price.toLocaleString()}`
          : 'LOCKED · FREE';
        buyBtn.disabled = true;
        buyBtn.setAttribute('aria-disabled', 'true');
        buyBtn.title = `Armory locked · ${weaponName} available during prep phase`;
      } else if (!canAfford) {
        buyBtn.textContent = `NEED $${item.price.toLocaleString()}`;
        buyBtn.disabled = true;
        buyBtn.setAttribute('aria-disabled', 'true');
        buyBtn.title = `Insufficient funds: need $${item.price.toLocaleString()} for ${weaponName} (balance $${credits.toLocaleString()})`;
      } else if (isOwned) {
        // The pickaxe has no ammunition: buying it again only equips it, at full price.
        const melee = WEAPONS[wid].mode === 'melee';
        const verb = melee ? 'EQUIP' : 'REFILL';
        buyBtn.textContent = item.price > 0
          ? `${verb} $${item.price.toLocaleString()}`
          : `${verb} FREE`;
        buyBtn.disabled = false;
        buyBtn.setAttribute('aria-disabled', 'false');
        buyBtn.title = melee ? `Equip ${weaponName} again ($${item.price.toLocaleString()})`
          : item.price > 0
            ? `Refill ammunition for ${weaponName} ($${item.price.toLocaleString()})`
            : `Refill free ammunition for ${weaponName}`;
      } else {
        buyBtn.textContent = item.price > 0
          ? `BUY $${item.price.toLocaleString()}`
          : 'CLAIM FREE';
        buyBtn.disabled = false;
        buyBtn.setAttribute('aria-disabled', 'false');
        buyBtn.title = item.price > 0
          ? `Purchase ${weaponName} for $${item.price.toLocaleString()}`
          : `Claim free ${weaponName}`;
      }

      if (!touch) {
        buyBtn.removeAttribute('aria-label');
        buyBtn.removeAttribute('aria-pressed');
        continue;
      }
      // Touch rows select (the confirm button acts), so they stay tappable and show only
      // what the row costs; colour carries affordability.
      const cost = item.price > 0 ? `$${item.price.toLocaleString()}` : 'FREE';
      buyBtn.textContent = isOwned ? 'OWNED' : cost;
      buyBtn.disabled = false;
      buyBtn.setAttribute('aria-disabled', 'false');
      buyBtn.setAttribute('aria-label', `${weaponName}, ${isOwned ? `owned, ${cost}` : cost}`);
      buyBtn.title = `Show ${weaponName}`;
    }
  }

  _inspectWeapon(wid) {
    if (!this.buyDom.inspector || !this.buyDom.cards?.[wid]) return;
    this._inspected = wid;
    this._paintInspector();
  }

  /** Touch row tap: select and arm, never buy. */
  _chooseWeapon(wid) {
    if (wid !== this._inspected) this._releaseOrder();
    this._armed = true;
    this._inspectWeapon(wid);
  }

  /**
   * Touch confirm tap: one row tap, one order. The button then stays inert until a row
   * is tapped again, because the server charges a repeat purchase even on a full weapon.
   */
  _confirmChoice() {
    if (!this._isTouch() || !this._armed || this._sentTimer !== null) return;
    if (!this.triggerPurchase(this._inspected)) return;
    this._armed = false;
    this._sentTimer = this._defer(() => {
      this._sentTimer = null;
      this._paintInspector();
    }, ORDER_HOLD_MS);
    this._paintInspector();
  }

  _releaseOrder() {
    if (this._sentTimer === null) return;
    clearTimeout(this._sentTimer);
    this._deferredTimers.delete(this._sentTimer);
    this._sentTimer = null;
  }

  _paintInspector() {
    const { inspector, cards, itemOrder } = this.buyDom;
    if (!inspector) return;
    const wid = cards[this._inspected] ? this._inspected : 'rifle';
    const touch = this._isTouch();
    // Touch highlights only a tapped row: until then the inspector shows what you carry.
    for (const [id, item] of Object.entries(cards)) {
      const chosen = id === wid && (!touch || this._armed);
      item.card.classList.toggle('is-inspected', chosen);
      if (touch) item.buyBtn.setAttribute('aria-pressed', String(chosen));
    }
    const index = itemOrder.indexOf(wid);
    paintArmoryInspector(inspector, wid, WEAPONS[wid], {
      credits: this._buyMenuState.credits,
      owned: this._buyMenuState.owned || [],
      alive: this._isAlive(),
      open: this._buyMenuState.phase === 'prep',
      key: index >= 0 && index < 10 ? (index + 1) % 10 : null,
      touch,
      armed: this._armed,
      sent: this._sentTimer !== null,
    });
  }

  _syncCountdown() {
    const { countdown, timeBar } = this.buyDom;
    if (!countdown) return;
    const remaining = this._buyMenuState.phase === 'prep' ? this._buyMenuState.prepRemainingMs : null;
    const known = Number.isFinite(remaining);
    // Same formatting as the match clock, so the two never disagree.
    const text = known ? formatClock(remaining / 1000) : '--';
    if (countdown.textContent !== text) countdown.textContent = text;
    const urgent = known && remaining <= 3000;
    countdown.classList.toggle('is-urgent', urgent);
    timeBar.classList.toggle('is-urgent', urgent);
    const left = known ? Math.min(1, Math.max(0, remaining / MODE_RULES.snd.prepMs)) : 0;
    const transform = `scaleX(${left.toFixed(3)})`;
    if (timeBar.style.transform !== transform) timeBar.style.transform = transform;
  }

  _syncChaosUI() {
    const { credVal, phaseVal, cards } = this.buyDom;
    const credits = this._buyMenuState.credits;
    const admitted = this._isAdmitted();
    credVal.textContent = `$ ${credits.toLocaleString()}`;
    phaseVal.textContent = admitted ? 'EXPERIMENTS OPEN' : 'LAB LOCKED';
    phaseVal.classList.toggle('is-open', admitted);
    phaseVal.classList.toggle('is-closed', !admitted);
    for (const [id, item] of Object.entries(cards)) {
      const level = chaosLevel(this._buyMenuState, id);
      const next = CHAOS_UPGRADES[id][level];
      const canAfford = !!next && credits >= next.price;
      item.priceBadge.textContent = `${level} / 3 INSTALLED`;
      item.card.classList.toggle('is-owned', !next);
      item.card.classList.toggle('is-unaffordable', !!next && !canAfford);
      item.card.classList.toggle('can-buy', admitted && canAfford);
      item.card.classList.toggle('is-locked', !admitted);
      item.stages.forEach((stage, index) => {
        stage.classList.toggle('is-installed', index < level);
        stage.classList.toggle('is-next', index === level);
      });
      item.buyBtn.disabled = !admitted || !canAfford;
      item.buyBtn.setAttribute('aria-disabled', String(item.buyBtn.disabled));
      item.buyBtn.textContent = !next ? 'MAXIMUM STUPIDITY' : !admitted ? 'LAB LOCKED' : canAfford ? `UPGRADE ${level + 1} · $${next.price}` : `NEED $${next.price - credits} MORE`;
      item.buyBtn.title = next ? `${next.name}: ${next.description}` : 'All three upgrades installed';
    }
  }

  dispose() {
    for (const timer of this._deferredTimers) clearTimeout(timer);
    this._deferredTimers.clear();

    if (this._onBuyKeyDown && typeof document !== 'undefined') {
      document.removeEventListener('keydown', this._onBuyKeyDown, true);
    }
    this._onBuyKeyDown = null;

    this.closeBuyMenuDirect();
    const root = this.buyDom.root;
    if (root) {
      root.onkeydown = null;
      if (this._ownsRoot) root.remove();
      else root.innerHTML = '';
    }

    this._buyMenuCallbacks = null;
    this._onSelectStructure = null;
    this.buyDom = {};
    this._paintedState = null;
    this._buyMenuState = { phase: 'idle', credits: 0, owned: [] };
    this._isClosingBuyMenu = false;
    this._buyMenuOpen = false;
    this._buyPreviousFocus = null;
    this._inspected = null;
    this._armed = false;
    this._sentTimer = null;
    this._ownsRoot = false;
  }

  _isAdmitted() {
    return buyWindowOpen(this.host.mode?.() ?? 'snd', this._buyMenuState.phase, this._buyMenuState.ttt?.role)
      && this._isAlive()
      && !this.host.settingsOpen?.()
      && !this.host.isLobbyOpen?.();
  }

  _shopMode() { return this.host.mode?.() === 'ttt' ? 'ttt' : this.host.mode?.() === 'bastion' ? 'bastion' : this._isChaosMode() ? 'chaos' : 'snd'; }

  _isChaosMode() {
    return this.host.mode?.() === 'chaos';
  }

  // The touch controls put this class on <html> while mounted; style.css lays out by it.
  _isTouch() {
    return !!document.documentElement?.classList?.contains('vb-touch-mode');
  }

  _isAlive() {
    return this.host.isAlive?.() ?? true;
  }

  _defer(callback, delayMs = 0) {
    const timer = setTimeout(() => {
      this._deferredTimers.delete(timer);
      callback();
    }, delayMs);
    this._deferredTimers.add(timer);
    return timer;
  }
}
