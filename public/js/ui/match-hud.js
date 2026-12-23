import { bindingLabel, subscribeKeybindings } from '../keybindings.js';
import { updateBastionHud } from './bastion-hud.js';
import { GUN_GAME_WEAPON_ORDER, MODE_RULES, buyWindowOpen } from '../../../shared/modes.js';
import {
  MAP_LABELS,
  clamp01,
  el,
  formatClock,
  vitalsDock,
} from './hud-support.js';
import { MODE_TITLES, gunLevel, matchLeader, rankPlayers } from './mode-presentation.js';
import { MatchResultOverlay } from './match-result-overlay.js';
import { PlayerStatusStrip } from './player-status-strip.js';

const EMPTY_READ_MODEL = Object.freeze({ dead: false });
const noop = () => {};
const QUIET_MS = 100;

function clearBag(bag) {
  for (const key of Object.keys(bag)) delete bag[key];
}

// Read the rendered primitive value: snapshots and player rows may be mutated
// in place, and other HUD controllers can change these same elements.
function setText(node, value) {
  const text = String(value ?? '');
  if (node && node.textContent !== text) node.textContent = text;
}

function setStyle(node, key, value) {
  if (node && node.style[key] !== value) node.style[key] = value;
}

function setData(node, key, value) {
  if (node && node.dataset[key] !== value) node.dataset[key] = value;
}

function setClass(node, value) {
  if (node && node.className !== value) node.className = value;
}

function toggleClass(node, name, on) {
  if (node && node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

/** Owns the authoritative match header, objective, and economy presentation. */
export class MatchHud {
  constructor({
    onBuyMenuState = noop,
    onPlayers = noop,
    readModel = EMPTY_READ_MODEL,
    resultOverlay = null,
  } = {}) {
    this.onBuyMenuState = onBuyMenuState;
    this.onPlayers = onPlayers;
    this.readModel = readModel;
    this.result = resultOverlay || new MatchResultOverlay();
    /** (match, serverNow) => the scene of the match still plays: the result waits. */
    this.sceneHold = null;
    this.playerStatus = new PlayerStatusStrip();

    this.dom = {};
    this._latestMatch = null;
    this._latestSelfRow = null;
    this._latestPlayers = [];
    this._allPlayers = [];
    this._latestServerNow = null;
    // Bastion presentation context: lane names from the map meta, one transient
    // banner at a time (4 s) and the build controller's read model.
    this._bastion = { laneNames: {}, banner: null, build: null };
    this._buildKey = '';
  }

  /** Lane display names come from `mapMeta.bastion.lanes`; the HUD imports no layout. */
  setMapMeta(meta) {
    const lanes = Array.isArray(meta?.bastion?.lanes) ? meta.bastion.lanes : [];
    this._bastion.laneNames = Object.fromEntries(lanes.map(lane => [lane.id, lane.name]));
  }

  /** Queue a transient bastion banner; a newer one replaces the current one. */
  pushBastionBanner(text, holdMs = 4000) {
    if (!text) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._bastion.banner = { text: String(text), until: now + holdMs };
    this._repaintBastion();
  }

  /** Build controller read model; repaints the prompt when it changes. */
  setBuildState(state) {
    const next = state && typeof state === 'object' ? { ...state } : null;
    const key = JSON.stringify(next);
    if (key === this._buildKey) return;
    this._buildKey = key;
    this._bastion.build = next;
    this._repaintBastion();
  }

  _repaintBastion() {
    const match = this._latestMatch;
    if (!this.dom.header || match?.mode !== 'bastion') return;
    const sNow = Number.isFinite(this._latestServerNow) ? this._latestServerNow : Date.now();
    updateBastionHud(this.dom, match, this._latestSelfRow, sNow, this._bastion);
  }

  build(hud) {
    this._removeDom();
    clearBag(this.dom);
    const m = this.dom;

    const matchHeader = el('div', 'vb-match-header', hud, 'match-header');
    m.header = matchHeader;
    // Touch: tapping the header opens the scoreboard (GameplayHud.touchTap).
    matchHeader.dataset.scoreboardToggle = '';

    const alphaBlock = el('div', 'vb-match-team vb-team-alpha', matchHeader, 'match-team-alpha');
    const alphaLeft = el('div', 'vb-team-details', alphaBlock);
    const alphaName = el('div', 'vb-team-name', alphaLeft);
    alphaName.textContent = 'ALPHA';
    const alphaRole = el('div', 'vb-team-role', alphaLeft, 'match-alpha-role');
    alphaRole.textContent = '';
    const alphaScore = el('div', 'vb-team-score', alphaBlock, 'match-alpha-score');
    alphaScore.textContent = '0';
    m.alphaName = alphaName;
    m.alphaBlock = alphaBlock;
    m.alphaRole = alphaRole;
    m.alphaScore = alphaScore;

    const centerBlock = el('div', 'vb-match-center', matchHeader, 'match-center');
    const metaBar = el('div', 'vb-match-meta-bar', centerBlock);
    const modeBadge = el('span', 'vb-match-mode-chip', metaBar, 'match-mode-chip');
    modeBadge.textContent = 'SEARCH & DESTROY';
    const mapBadge = el('span', 'vb-match-map-chip', metaBar, 'match-map-chip');
    mapBadge.textContent = 'CITADEL';

    const clockBox = el('div', 'vb-match-clock-box', centerBlock);
    const clock = el('div', 'vb-match-clock', clockBox, 'match-clock');
    clock.textContent = '0:00';
    const phaseLabel = el('div', 'vb-match-phase-label', clockBox, 'match-phase-label');
    phaseLabel.textContent = 'PREP PHASE';

    // Free-for-all leader (styled for touch only, where no scoreboard key exists).
    const leader = el('div', 'vb-match-leader', centerBlock, 'match-leader');
    leader.hidden = true;
    m.leader = leader;
    m.leaderLabel = el('span', 'vb-match-leader-label', leader);
    m.leaderName = el('span', 'vb-match-leader-name', leader);
    m.leaderScore = el('b', 'vb-match-leader-score', leader);

    const bombBanner = el('div', 'vb-match-bomb-banner', centerBlock, 'match-bomb-banner');
    bombBanner.style.display = 'none';

    m.modeBadge = modeBadge;
    m.mapBadge = mapBadge;
    m.clock = clock;
    m.clockBox = clockBox;
    m.phaseLabel = phaseLabel;
    m.bombBanner = bombBanner;

    const bravoBlock = el('div', 'vb-match-team vb-team-bravo', matchHeader, 'match-team-bravo');
    const bravoScore = el('div', 'vb-team-score', bravoBlock, 'match-bravo-score');
    bravoScore.textContent = '0';
    const bravoRight = el('div', 'vb-team-details', bravoBlock);
    const bravoName = el('div', 'vb-team-name', bravoRight);
    bravoName.textContent = 'BRAVO';
    const bravoRole = el('div', 'vb-team-role', bravoRight, 'match-bravo-role');
    bravoRole.textContent = '';
    m.bravoName = bravoName;
    m.bravoBlock = bravoBlock;
    m.bravoRole = bravoRole;
    m.bravoScore = bravoScore;

    m.playerStatus = this.playerStatus.build(hud);

    const interactBar = el('div', 'vb-interaction-bar', hud, 'interaction-bar');
    interactBar.style.display = 'none';
    const interactLabel = el('div', 'vb-interaction-label', interactBar, 'interaction-label');
    interactLabel.textContent = 'PLANTING BOMB...';
    const interactTrack = el('div', 'vb-interaction-track', interactBar);
    const interactFill = el('div', 'vb-interaction-fill', interactTrack, 'interaction-fill');
    const interactHint = el('div', 'vb-interaction-hint', interactBar);
    this._unsubscribeBindings?.();
    this._unsubscribeBindings = subscribeKeybindings(() => { interactHint.textContent = `HOLD [${bindingLabel('interact')}]`; });
    interactHint.textContent = `HOLD [${bindingLabel('interact')}]`;

    m.interactBar = interactBar;
    m.interactLabel = interactLabel;
    m.interactFill = interactFill;

    const econCluster = el('div', 'vb-econ-cluster', vitalsDock(hud), 'econ-cluster');
    const creditsBox = el('div', 'vb-hud-credits', econCluster, 'hud-credits');
    el('span', 'vb-hud-credits-label', creditsBox).textContent = 'CREDITS';
    const creditsVal = el('span', 'vb-hud-credits-val', creditsBox, 'hud-credits-val');
    creditsVal.textContent = '$ 800';

    const carrierBadge = el('div', 'vb-carrier-badge', econCluster, 'hud-carrier-badge');
    carrierBadge.textContent = 'BOMB CARRIER';
    carrierBadge.style.display = 'none';

    const buyPrompt = el('div', 'vb-buy-prompt', econCluster, 'hud-buy-prompt');
    buyPrompt.textContent = `[${bindingLabel('buy')}] ARMORY OPEN`;
    buyPrompt.style.display = 'none';

    m.creditsBox = creditsBox;
    m.creditsVal = creditsVal;
    m.carrierBadge = carrierBadge;
    m.buyPrompt = buyPrompt;

    this.result.build(hud);

    return m;
  }

  setMatchState(match, selfRow, players, serverNow) {
    this._latestMatch = match || null;
    this._latestSelfRow = selfRow || null;
    this._allPlayers = Array.isArray(players) ? players : [];
    this._latestPlayers = this._allPlayers.filter(p => !p.npcRole);

    const m = this.dom;
    if (!m.header) return;

    const curMode = match?.mode || 'fun';
    // Conquest and Invasion draw their own top HUD: what this one still feeds (result, ranks, board) is fine at 10 Hz.
    const at = Number(serverNow), look = `${curMode}|${match?.phase}|${selfRow?.id}|${selfRow?.state}`;
    if (curMode === 'conquest' && look === this._quietLook && at > this._quietAt && at - this._quietAt < QUIET_MS) return;
    this._quietLook = look; this._quietAt = at;
    setData(m.header, 'mode', curMode);
    setData(m.header.parentNode, 'mode', curMode);
    setData(m.header.parentNode, 'tttUnarmed', String(curMode === 'ttt' && !selfRow?.owned?.length));
    setStyle(m.header, 'display', curMode === 'training' ? 'none' : 'flex');
    setStyle(m.mapBadge, 'display', 'none');
    setStyle(m.clock, 'display', ['snd','ttt'].includes(curMode) ? 'block' : 'none');
    const curMap = match?.map || 'foundry';
    if (m.coreBar && m.coreBar.hidden !== (curMode !== 'bastion')) m.coreBar.hidden = curMode !== 'bastion';
    if (curMode !== 'snd') {
      setClass(m.alphaRole, 'vb-team-role');
      setClass(m.bravoRole, 'vb-team-role');
    }
    if (curMode !== 'bastion') toggleClass(m.phaseLabel, 'vb-bastion-urgent', false);
    const phase = match?.phase || 'live';
    const isTeamMode = curMode === 'tdm' || curMode === 'snd' || curMode === 'titanfall';
    this.playerStatus.update(this._latestPlayers, curMode, selfRow?.id);
    // The viewer's own side comes from the authoritative self row (style: mode-hud.css).
    const ownTeam = isTeamMode ? selfRow?.team : null;
    setData(m.alphaBlock, 'own', String(ownTeam === 'alpha'));
    setData(m.bravoBlock, 'own', String(ownTeam === 'bravo'));

    if (m.modeBadge) {
      setText(m.modeBadge, curMode === 'fun' ? 'FFA' : (MODE_TITLES[curMode] || curMode.toUpperCase()));
    }
    if (m.mapBadge) {
      setText(m.mapBadge, MAP_LABELS[curMap] || curMap.toUpperCase());
    }

    const sNow = Number.isFinite(serverNow) && serverNow > 0 ? serverNow : Date.now();
    this._latestServerNow = sNow;
    if (this.sceneHold?.(match, sNow)) this.result.hide();
    else this.result.update(match, selfRow, this._latestPlayers, sNow);
    let clockText = '';
    let isUrgentBomb = false;

    if (curMode === 'snd' && match?.bomb?.state === 'planted' && Number.isFinite(match.bomb.explodeAt)) {
      const fuseRemSec = Math.max(0, (match.bomb.explodeAt - sNow) / 1000);
      clockText = `${fuseRemSec.toFixed(1)}s`;
      isUrgentBomb = true;
    } else if (['snd','ttt'].includes(curMode) && Number.isFinite(match?.phaseEndsAt) && !match.waiting) {
      const remSec = Math.max(0, (match.phaseEndsAt - sNow) / 1000);
      clockText = formatClock(remSec);
    }

    if (m.clock) {
      setText(m.clock, clockText);
      toggleClass(m.clock, 'vb-clock-urgent', isUrgentBomb);
    }

    if (m.phaseLabel) {
      if (curMode === 'ttt') {
        setText(m.phaseLabel, phase === 'prep' && match?.waiting ? `WARTE AUF SPIELER (${match.waiting.have}/${match.waiting.need})`
          : phase === 'prep' ? 'VORBEREITUNG · WAFFEN SUCHEN' : phase === 'post' ? 'RUNDE BEENDET' : (selfRow?.ttt?.role || 'ZUSCHAUER').toUpperCase());
      } else if (curMode === 'snd') {
        const status = phase === 'prep' ? 'BUY' : phase === 'post' ? 'ROUND OVER' : '';
        setText(m.phaseLabel, `R${match?.round || 1}${status ? ` · ${status}` : ''}`);
      } else if (curMode === 'duel') {
        setText(m.phaseLabel, `FIRST TO ${match?.killLimit ?? MODE_RULES.duel.killLimit} KILLS`);
      } else if (curMode === 'tdm') {
        setText(m.phaseLabel, `FIRST TO ${MODE_RULES.tdm.scoreLimit}`);
      } else if (curMode === 'titanfall') {
        setText(m.phaseLabel, `FIRST TO ${match?.titanfall?.scoreLimit ?? MODE_RULES.titanfall.scoreLimit}`);
      } else if (curMode === 'gungame') {
        setText(m.phaseLabel, `WEAPON ${gunLevel(selfRow)} / ${GUN_GAME_WEAPON_ORDER.length}`);
      } else if (curMode === 'training') {
        setText(m.phaseLabel, '');
      } else {
        const ranked = rankPlayers(this._latestPlayers, curMode);
        const rank = ranked.findIndex((p) => String(p.id) === String(selfRow?.id));
        setText(m.phaseLabel, `${rank >= 0 ? `#${rank + 1} · ` : ''}${selfRow?.kills | 0} KILLS`);
      }
      setData(m.phaseLabel, 'compact', m.phaseLabel.textContent);
    }

    if (m.leader) {
      const lead = matchLeader(this._latestPlayers, curMode, selfRow?.id);
      if (m.leader.hidden !== !lead) m.leader.hidden = !lead;
      if (lead) {
        setText(m.leaderLabel, lead.self ? 'YOU LEAD' : 'LEAD');
        setText(m.leaderName, lead.self ? '' : lead.name);
        setText(m.leaderScore, lead.score);
      }
    }

    if (curMode === 'duel') {
      const players = this._latestPlayers.filter(p => !p.bot)
        .slice().sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, 2);
      for (const [index, side] of ['alpha', 'bravo'].entries()) {
        const player = players[index];
        setStyle(m[`${side}Block`], 'display', 'flex');
        setText(m[`${side}Name`], player?.name || 'WAITING');
        setText(m[`${side}Role`], player && String(player.id) === String(selfRow?.id) ? 'YOU' : '');
        setText(m[`${side}Score`], player ? match?.scores?.[player.id] ?? player.kills ?? 0 : 0);
      }
    } else if (isTeamMode) {
      setText(m.alphaName, curMode === 'titanfall' ? 'MILITIA' : 'ALPHA');
      setText(m.bravoName, curMode === 'titanfall' ? 'IMC' : 'BRAVO');
      setStyle(m.alphaBlock, 'display', 'flex');
      setStyle(m.bravoBlock, 'display', 'flex');

      const alphaSc = match?.scores?.alpha ?? 0;
      const bravoSc = match?.scores?.bravo ?? 0;
      setText(m.alphaScore, alphaSc);
      setText(m.bravoScore, bravoSc);

      if (curMode === 'snd') {
        const alphaIsAttacker = match?.attackers === 'alpha';
        if (m.alphaRole) {
          setText(m.alphaRole, alphaIsAttacker ? 'ATTACK' : 'DEFEND');
          setClass(m.alphaRole, `vb-team-role ${alphaIsAttacker ? 'vb-role-attack' : 'vb-role-defend'}`);
        }
        if (m.bravoRole) {
          setText(m.bravoRole, alphaIsAttacker ? 'DEFEND' : 'ATTACK');
          setClass(m.bravoRole, `vb-team-role ${alphaIsAttacker ? 'vb-role-defend' : 'vb-role-attack'}`);
        }
      } else {
        setText(m.alphaRole, '');
        setText(m.bravoRole, '');
      }
    } else {
      setStyle(m.alphaBlock, 'display', 'none');
      setStyle(m.bravoBlock, 'display', 'none');
    }

    if (m.bombBanner) {
      if (curMode === 'snd' && match?.bomb && ['dropped', 'planted', 'defused', 'exploded'].includes(match.bomb.state)) {
        const b = match.bomb;
        setStyle(m.bombBanner, 'display', 'block');
        setClass(m.bombBanner, `vb-match-bomb-banner state-${b.state || 'none'}`);

        if (b.state === 'dropped') {
          setText(m.bombBanner, 'BOMB DROPPED');
        } else if (b.state === 'planted') {
          setText(m.bombBanner, `BOMB · SITE ${String(b.site || 'A').toUpperCase()}`);
        } else if (b.state === 'defused') {
          setText(m.bombBanner, 'BOMB DEFUSED');
        } else if (b.state === 'exploded') {
          setText(m.bombBanner, 'BOMB DETONATED');
        }
      } else {
        setStyle(m.bombBanner, 'display', 'none');
      }
    }

    if (m.interactBar) {
      const isDead = this.readModel.dead === true || (selfRow && (selfRow.hp <= 0 || selfRow.state === 'dead'));
      const isPhaseValid = curMode === 'snd' && phase === 'live';
      const interaction = selfRow?.interaction;
      const progress = Number(interaction?.progress);
      const hasProgress = Number.isFinite(progress) && progress > 0;

      if (!isDead && isPhaseValid && interaction && hasProgress) {
        setStyle(m.interactBar, 'display', 'block');
        const kind = String(interaction.kind || '').toLowerCase();
        const type = kind === 'plant' ? 'PLANTING BOMB' : (kind === 'defuse' ? 'DEFUSING BOMB' : 'INTERACTING');
        const site = interaction.site ? ` [SITE ${String(interaction.site).toUpperCase()}]` : '';
        if (m.interactLabel) {
          setText(m.interactLabel, `${type}${site}...`);
        }
        if (m.interactFill) {
          const pct = clamp01(progress);
          setStyle(m.interactFill, 'width', `${Math.round(pct * 100)}%`);
        }
      } else {
        setStyle(m.interactBar, 'display', 'none');
        if (m.interactFill) {
          setStyle(m.interactFill, 'width', '0%');
        }
      }
    }

    if (selfRow) {
      if (m.creditsBox) {
        setStyle(m.creditsBox, 'display', (curMode === 'snd' || curMode === 'chaos') ? 'flex' : 'none');
      }
      if (m.creditsVal) {
        setText(m.creditsVal, `$ ${Number(selfRow.credits || 0).toLocaleString()}`);
      }
      if (m.carrierBadge) {
        setStyle(m.carrierBadge, 'display', (curMode === 'snd' && selfRow.bomb) ? 'inline-block' : 'none');
      }
      if (m.buyPrompt) {
        const canBuy = buyWindowOpen(curMode, phase, selfRow?.ttt?.role)
          && this.readModel.dead !== true
          && selfRow.hp > 0
          && selfRow.state !== 'dead';
        const buyKey = bindingLabel('buy');
        const buyLabel = curMode === 'ttt' ? 'TRAITOR-SHOP' : curMode === 'chaos' ? 'CHAOS LAB · BUY UPGRADES'
          : curMode === 'bastion' ? 'SUPPLY · LOADOUT / UPGRADES / READY' : 'ARMORY OPEN';
        setText(m.buyPrompt, `[${buyKey}] ${buyLabel}`);
        // Desktop draws the key as a key cap (style.css); the text stays the readable form.
        setData(m.buyPrompt, 'key', buyKey);
        setData(m.buyPrompt, 'label', buyLabel);
        setStyle(m.buyPrompt, 'display', canBuy ? 'block' : 'none');
      }

      this.onBuyMenuState({
        ttt: selfRow?.ttt || null,
        phase: match?.phase || 'live',
        credits: selfRow.credits || 0,
        owned: selfRow.owned || [],
        chaosUpgrades: selfRow.chaosUpgrades || {},
        bastion: match?.bastion, bastionSelf: selfRow.bastion,
        prepRemainingMs: curMode === 'snd' && phase === 'prep' && Number.isFinite(match?.phaseEndsAt) && !match.waiting
          ? Math.max(0, match.phaseEndsAt - sNow) : null,
      });
    } else {
      setStyle(m.creditsBox, 'display', 'none');
      setStyle(m.carrierBadge, 'display', 'none');
      setStyle(m.buyPrompt, 'display', 'none');
      this.onBuyMenuState({
        open: false,
        ttt: selfRow?.ttt || null,
        phase: match?.phase || 'live',
        credits: 0,
        owned: [],
        chaosUpgrades: {},
      });
    }

    if (curMode === 'bastion') updateBastionHud(m,match,selfRow,sNow,this._bastion);
    else setStyle(m.buildPrompt, 'display', 'none');

    if (this._latestPlayers) {
      this.onPlayers(this._latestPlayers, match, selfRow);
    }
  }

  reset() {
    this.setMatchState(null, null, [], undefined);
  }

  dispose() {
    this._unsubscribeBindings?.();
    this.result.dispose();
    this.playerStatus.dispose();
    this._removeDom();
    clearBag(this.dom);
    this._latestMatch = null;
    this._latestSelfRow = null;
    this._latestPlayers = [];
    this._allPlayers = [];
    this._bastion.banner = null;
    this._bastion.build = null;
    this._buildKey = '';
  }

  _removeDom() {
    const { header, interactBar, creditsBox } = this.dom;
    this.playerStatus.dispose();
    if (header) header.remove();
    if (interactBar) interactBar.remove();
    const econCluster = creditsBox && creditsBox.parentNode;
    if (econCluster) econCluster.remove();
  }
}
