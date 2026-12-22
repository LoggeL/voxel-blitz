// Which litany a wave is sung to: a pure function of the match seed and the wave, so the forecast, a debug jump and the
// endless mode all read the same book. Of three waves one is silent, wave 3 never is, and none is sung twice until every
// one was. A wave whose fitting litanies are used up stays silent.
import { WAVE_PLANS } from '../../../../../../shared/invasion/rules.js';
import { LITANIES, LITANY_RULES, litaniesFor } from '../../../../../../shared/invasion/extras/litany.js';
import { mulberry32 } from '../../../../../../shared/noise.js';

const characterOf = wave => WAVE_PLANS[(wave - 1) % WAVE_PLANS.length]?.character ?? null;

export class LitanyDraw {
  constructor() { this.reset(0); }

  reset(seed) {
    this.seed = seed | 0;
    this.sung = new Set();
    /** wave -> id or null, from LITANY_RULES.from on without a gap. */
    this.waves = new Map();
    this.known = LITANY_RULES.from - 1;
  }

  _silent(wave) {
    const { from, block } = LITANY_RULES, n = Math.floor((wave - from) / block), rand = mulberry32(this.seed + 0x51f1 + n * 104729);
    const at = n === 0 ? 1 + Math.floor(rand() * (block - 1)) : Math.floor(rand() * block);
    return (wave - from) % block === at;
  }

  _next(wave, character) {
    if (this._silent(wave)) return null;
    if (this.sung.size >= LITANIES.length) this.sung.clear();
    const open = litaniesFor(character).filter(def => !this.sung.has(def.id));
    if (!open.length) return null;
    // The choosy ones first, while there are waves for them: the others still fit a boss.
    const weight = def => 1 + def.avoid.length * 0.7, rand = mulberry32(this.seed + 0x9e37 + wave * 15485863);
    let pick = rand() * open.reduce((n, def) => n + weight(def), 0), chosen = open[open.length - 1];
    for (const def of open) { pick -= weight(def); if (pick <= 0) { chosen = def; break; } }
    this.sung.add(chosen.id);
    return chosen.id;
  }

  /** The id for `wave`, or null. `character` matters only the first time a wave beyond the twelfth is asked for. */
  of(wave, character = null) {
    if (!(wave >= LITANY_RULES.from)) return null;
    while (this.known < wave) {
      const n = ++this.known;
      this.waves.set(n, this._next(n, n === wave && character ? character : characterOf(n)));
    }
    return this.waves.get(wave) ?? null;
  }
}
