import { MAP_PREVIEWS, el, setHidden } from './menu-constants.js';
import { MAP_LABELS } from './hud-support.js';
import { SAME_MAP, tallyMapVotes } from '../../../shared/map-vote.js';

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
/** 'FRONTIER · 768 × 768' names the map well enough without its size. */
const mapName = id => (MAP_LABELS[id] || id).split(' · ')[0];

/**
 * The strip under the final scoreboard: three maps, "same map again" and the time left
 * (design docs/design/nine/vote-a). A click votes and approves in one; it can be changed
 * until the countdown ends. Rules: shared/map-vote.js, state: match.continuation.
 */
export class NextMatchVote {
  constructor(parent, onVote) {
    this.onVote = onVote;
    this.maps = '';
    this.options = [];
    this.root = el('section', 'vb-next-match', parent, 'next-match-vote');
    this.root.hidden = true;
    this.root.tabIndex = -1;
    this.root.setAttribute('aria-label', 'Vote for the next map');
    el('h2', 'vb-next-match-title', this.root).textContent = 'NEXT MATCH';
    this.cards = el('div', 'vb-next-match-cards', this.root);
    const side = el('div', 'vb-next-match-side', this.root);
    this.clock = el('div', 'vb-next-match-clock', side);
    this.clock.setAttribute('role', 'timer');
    this.hint = el('div', 'vb-next-match-hint', side);
    this.hint.setAttribute('aria-live', 'polite');
    this.same = this._option(side, SAME_MAP, 'vb-next-match-same');
    setText(this.same.name, 'SAME MAP AGAIN');
    // Arrow keys walk the options, like the class cards of the deploy screen.
    this.root.addEventListener('keydown', event => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const buttons = this.options.map(option => option.button);
      const at = buttons.indexOf(globalThis.document.activeElement);
      buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus();
    });
  }

  _option(parent, id, className) {
    const button = el('button', className, parent);
    button.type = 'button';
    button.dataset.map = id;
    const name = el('span', 'vb-next-match-name', button);
    const votes = el('span', 'vb-next-match-votes', button);
    votes.hidden = true;
    button.addEventListener('click', () => { if (!button.disabled) this.onVote(id); });
    return { id, button, name, votes };
  }

  /** Returns whether a vote is on: the plain approval footer steps aside then. */
  update(continuation, { selfId, remaining, canVote }) {
    const maps = continuation?.maps ?? [];
    setHidden(this.root, !maps.length);
    if (!maps.length) { this.maps = ''; return false; }
    if (maps.join() !== this.maps) {
      this.maps = maps.join();
      this.cards.replaceChildren();
      const cards = maps.map(id => {
        const option = this._option(this.cards, id, 'vb-next-match-card');
        const picture = el('img', 'vb-next-match-picture');
        picture.src = MAP_PREVIEWS[id] || MAP_PREVIEWS.foundry;
        picture.alt = '';
        picture.decoding = 'async';
        option.button.insertBefore(picture, option.name);
        setText(option.name, mapName(id));
        return option;
      });
      this.options = [...cards, this.same];
    }
    const votes = continuation.mapVotes ?? {};
    const own = votes[selfId] ?? null;
    const tally = tallyMapVotes(maps, Object.values(votes));
    const solo = continuation.eligible <= 1;
    for (const { id, button, votes: count } of this.options) {
      const n = tally.get(id) ?? 0;
      button.disabled = !canVote;
      button.setAttribute('aria-pressed', String(own === id));
      setHidden(count, solo || !n);
      setText(count, String(n));
      count.setAttribute('aria-label', `${n} ${n === 1 ? 'vote' : 'votes'}`);
    }
    const missing = Math.max(0, continuation.required - continuation.approved.length);
    const running = remaining !== null;
    setHidden(this.clock, !running);
    if (running) setText(this.clock, `0:${String(Math.ceil(remaining)).padStart(2, '0')}`);
    setText(this.hint, running ? (own ? 'YOU CAN STILL CHANGE YOUR VOTE' : 'PICK A MAP')
      : solo || !own ? 'PICK A MAP' : `WAITING FOR ${missing} MORE ${missing === 1 ? 'VOTE' : 'VOTES'}`);
    return true;
  }
}
