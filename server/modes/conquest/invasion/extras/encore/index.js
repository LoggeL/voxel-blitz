// Extra 'encore': the endless mode after wave 12, the doctrine a team votes for in the first build phase, and what
// the career needs for its records. Hooks are documented in ../index.js, numbers and names live in
// shared/invasion/extras/encore.js, the effects of the doctrines that need more than a number in ./doctrines.js.
//
//   ['x_encore_vote', kind 0 doctrine | 1 encore, ms]          a vote opens
//   ['x_encore_doctrine', index into DOCTRINE_IDS, votes, of]  the team has chosen (-1: no doctrine)
//   ['x_encore_go', wave, votes, of]                           the match goes on with this wave
//   ['x_encore_home', votes, of]                               they go home
//   ['x_encore_held', wave]                                    the last line fell in an encore wave
//
// match.conquest.invasion.x.encore:
//   { team, vote?: { kind, options, endsAt, votes: [[player id, option index]], next? }, doctrine?, won?, on? }
//   team  most humans of this match (records), won  the victory is booked, on  the match is past wave 12
import { DEFENDER_TEAM } from '../../../../../../shared/invasion/rules.js';
import { DOCTRINES, DOCTRINE_IDS, ENCORE, NO_DOCTRINE, doctrineTerms, drawDoctrines, encoreWave } from '../../../../../../shared/invasion/extras/encore.js';
import { litaniesFor } from '../../../../../../shared/invasion/extras/litany.js';
import { mulberry32 } from '../../../../../../shared/noise.js';
import { createDoctrines } from './doctrines.js';

const GO = 'encore', HOME = 'home';

export function create(policy) {
  const waves = policy.waves, doctrines = createDoctrines(policy);
  let vote = null, doctrine = null, asked = false, won = false, on = false, team = 0, teamAt = 0;

  const fx = (kind, ...args) => policy.fx.push([kind, ...args]);

  function open(kind, options, ms) {
    vote = { kind, options, endsAt: policy.now + ms, settleAt: Infinity, votes: new Map(), next: null };
    fx('x_encore_vote', kind === 'encore' ? 1 : 0, ms);
  }

  /** Votes per option; whoever left does not count. */
  function count() {
    const humans = new Set(policy.humanIds().map(String)), out = new Array(vote.options.length).fill(0);
    for (const [id, option] of vote.votes) if (humans.has(id)) out[option]++; else vote.votes.delete(id);
    return { rows: out, given: vote.votes.size, humans: humans.size };
  }

  function choose(id) {
    doctrine = id === NO_DOCTRINE ? null : id;
    policy.terms = doctrineTerms(doctrine);
    policy.economy.pay = { kill: policy.terms?.killPay ?? 1, wave: policy.terms?.wavePay ?? 1 };
    doctrines.begin(doctrine);
  }

  function goHome() {
    policy.waves.finish('victory');
    policy._finishMatch(DEFENDER_TEAM);
  }

  /** From here on the director asks encoreWave() for its plans and no wave is the last. */
  function unlock() {
    on = won = true;
    waves.last = Infinity;
    waves.source = wave => (wave > 12 ? encoreWave(wave, waves.seed) : null);
  }

  /** Every encore wave plays under a litany, when that extra is there. */
  function litany(wave) {
    const book = policy.extras?.get('litany');
    if (!book || book.current?.()) return;
    const { character } = encoreWave(wave, waves.seed), drawn = book.draw?.(wave, character), id = drawn?.id ?? drawn;
    if (book.current?.()) return;
    const list = litaniesFor(character).map(def => def.id);
    const pick = typeof id === 'string' ? id : list[Math.floor(mulberry32(waves.seed + wave * 31)() * list.length)];
    if (pick) book.force?.(pick);
  }

  function decide() {
    const { kind, options } = vote, { rows, given, humans } = count(), top = Math.max(...rows);
    if (kind === 'encore') {
      vote = null;
      // A tie or silence goes home.
      if (rows[0] > rows[1]) {
        unlock();
        fx('x_encore_go', waves.wave + 1, rows[0], humans);
        waves.resume(policy.now);
      } else {
        fx('x_encore_home', rows[1], humans);
        goHome();
      }
      return;
    }
    // Nobody said anything, or the plain game is level with the best card: no doctrine. Cards that are level: the one named first.
    const none = options.length - 1;
    let best = none;
    if (top > 0 && rows[none] < top) for (const option of vote.votes.values()) if (rows[option] === top) { best = option; break; }
    vote = null;
    choose(options[best]);
    if (given) fx('x_encore_doctrine', DOCTRINE_IDS.indexOf(options[best]), rows[best], humans);
  }

  function stepVote(now) {
    if (vote.kind === 'doctrine') {
      if (waves.phase !== 'build' || waves.wave > 0) { decide(); return; }
      // The first build clock waits for a soldier on the ground, and so do the cards.
      if (!waves.deployed) vote.endsAt = now + ENCORE.doctrineMs;
    } else if (!waves.held) { vote = null; return; }
    // The last one who had not voted may have left.
    if (vote.settleAt === Infinity) {
      const { given, humans } = count();
      if (humans && given >= humans) vote.settleAt = now + ENCORE.settleMs;
    }
    if (now >= vote.endsAt || now >= vote.settleAt) decide();
  }

  return {
    whileDead: ['vote'],

    reset() {
      vote = doctrine = null;
      asked = won = on = false;
      team = teamAt = 0;
      policy.terms = null;
      doctrines.reset();
    },

    tick(seconds) {
      const now = policy.now;
      if (now >= teamAt) { teamAt = now + 1000; team = Math.max(team, policy.humanCount()); }
      if (vote) stepVote(now);
      if (doctrine) doctrines.tick(now, seconds);
    },

    onWave(n, phase) {
      if (n === 1 && phase === 'build' && !asked && policy.phase === 'live') {
        asked = true;
        open('doctrine', [...drawDoctrines(waves.seed), NO_DOCTRINE], ENCORE.doctrineMs);
      }
      if (n > 12 && phase === 'build') litany(n);
      if (n > 12 && phase === 'assault') litany(n);
    },

    /** Wave 12 is down, and with the CATHEDRAL her whole congregation (finale.js has run). The victory is theirs whatever comes. */
    onVictory(n) {
      if (on) return true;
      if (!policy.humanIds().length) return false;
      won = true;
      waves.intermission(policy.now, ENCORE.voteMs);
      open('encore', [GO, HOME], ENCORE.voteMs);
      vote.next = encoreWave(n + 1, waves.seed).name;
      return true;
    },

    /** The end of an encore is no defeat: they held out. */
    onOverrun(n) {
      if (!on) return false;
      fx('x_encore_held', n);
      goHome();
      return true;
    },

    onAction(player, verb, args) {
      if (verb !== 'vote') return { ok: false, reason: 'action' };
      const option = vote ? vote.options.indexOf(args[0]) : -1;
      if (option < 0 || player.bot) return { ok: false, reason: 'phase' };
      // Changing one's mind counts as naming the new card last.
      vote.votes.delete(String(player.id));
      vote.votes.set(String(player.id), option);
      const { given, humans } = count();
      vote.settleAt = given >= humans ? policy.now + ENCORE.settleMs : Infinity;
      return { ok: true, reason: null };
    },

    /** vote: win now and ask; wave_<n>: into encore wave n; doctrine_<id>: under that doctrine, `none` for the plain game. */
    debug([what, arg]) {
      if (policy.phase !== 'live') return { ok: false, reason: 'phase' };
      if (what === 'doctrine') {
        if (arg !== NO_DOCTRINE && !Object.hasOwn(DOCTRINES, arg ?? '')) return { ok: false, reason: 'arg' };
        vote = null;
        choose(arg);
        fx('x_encore_doctrine', DOCTRINE_IDS.indexOf(arg), 1, 1);
        return { ok: true, reason: null };
      }
      if (what === 'vote') {
        for (const u of policy.units.list()) policy.units.kill(u, { silent: true });
        if (on) return { ok: false, reason: 'phase' };
        waves.started = waves.deployed = true;
        waves.queue = [];
        waves.pods = [];
        waves.wave = 12;
        return { ok: this.onVictory(12), reason: 'phase' };
      }
      if (what === 'wave') {
        const n = Math.trunc(Number(arg));
        if (!(n > 12 && n < 1000)) return { ok: false, reason: 'arg' };
        vote = null;
        unlock();
        return { ok: waves.jump(n, policy.now), reason: 'arg' };
      }
      return { ok: false, reason: 'arg' };
    },

    snapshot() {
      const out = { team };
      if (vote) {
        out.vote = { kind: vote.kind, options: vote.options, endsAt: Math.round(Math.min(vote.endsAt, vote.settleAt)), votes: [...vote.votes] };
        if (vote.next) out.vote.next = vote.next;
      }
      if (doctrine) out.doctrine = doctrine;
      if (won) out.won = true;
      if (on) out.on = true;
      return out;
    },

    api: {
      get active() { return on; },
      get won() { return won; },
      get doctrine() { return doctrine; },
      get voting() { return vote?.kind ?? null; },
      get team() { return team; },
    },
  };
}
