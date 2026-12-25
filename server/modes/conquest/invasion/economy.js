// Team supply: the one purse of the defenders. Kills and cleared waves pay in,
// structures and support calls pay out.
import { INVASION_ELITES, INVASION_RULES, killFactor, waveBonus } from '../../../../shared/invasion/rules.js';

export class Economy {
  constructor() {
    /** The difficulty's factor on income (not on refunds or the start supply). */
    this.incomeScale = 1;
    this.reset();
  }

  reset() {
    this.supply = INVASION_RULES.startSupply;
    /** Most humans the start supply was paid for: a rejoin takes a seat that is paid already. */
    this.seats = 1;
    this.earned = 0;
    this.spent = 0;
    this.carry = 0;
    /** Factors of the team's doctrine on kills and cleared waves (extras/encore). */
    this.pay = { kill: 1, wave: 1 };
    this.paidLines = new Set();
  }

  /** Start supply of every human seat not paid for yet (first build phase). Not income. */
  grantSeats(humans) {
    if (!(humans > this.seats)) return 0;
    const value = (humans - this.seats) * INVASION_RULES.startSupplyPerHuman;
    this.seats = humans;
    this.supply = Math.min(INVASION_RULES.maxSupply, this.supply + value);
    return value;
  }

  add(amount) {
    const value = Math.max(0, Math.round(amount) || 0);
    this.supply = Math.min(INVASION_RULES.maxSupply, this.supply + value);
    this.earned += value;
    return value;
  }

  /** Pay in earned supply at the difficulty's rate. Returns what was paid. */
  income(amount) {
    if (this.incomeScale === 1) return this.add(amount);
    // Kills pay a handful each: the fractions carry over, so rounding does not eat the factor.
    const exact = Math.max(0, Math.round(amount) || 0) * this.incomeScale + this.carry;
    const paid = Math.floor(exact + 1e-9);
    this.carry = Math.max(0, exact - paid);
    return this.add(paid);
  }

  /** Pay `amount` if the team has it. */
  spend(amount) {
    const value = Math.max(0, Math.ceil(amount) || 0);
    if (value > this.supply) return false;
    this.supply -= value;
    this.spent += value;
    return true;
  }

  set(amount) { this.supply = Math.max(0, Math.min(INVASION_RULES.maxSupply, Math.round(amount) || 0)); }

  /** `share`: what the tide leaves of it (tide.js). */
  onKill(unit, wave = 0, scale = 1, share = 1) {
    if (unit.data?.noPay) return 0;
    return this.income((unit.def.supply ?? 0) * (unit.elite ? INVASION_ELITES.supply : 1) * (unit.worth ?? 1) * killFactor(wave, scale) * this.pay.kill * share);
  }
  /** opts: { scale: teamScale of the match, held: no line fell during the wave }. The bonus stops growing with the last wave. */
  onWaveCleared(wave, opts) { return this.income(waveBonus(Math.min(wave, INVASION_RULES.waves), opts) * this.pay.wave); }
  /** Once per line: losing, reclaiming and losing it again pays nothing. */
  onLineLost(n) {
    if (this.paidLines.has(n)) return 0;
    this.paidLines.add(n);
    return this.income(INVASION_RULES.income.fallbackGrant);
  }
}
