// The job of each site: what has to come down, counted from the first swing after a rebuild.
import { Vector3 } from '../vendor/three.module.js';
import { YARD_JOBS, YARD_MARK } from '../../../shared/records.js';

const down = part => part.removed || part.moving;
const all = parts => parts.every(down);
/** How long the ticket hall has to stand after the canopies fell. */
const HOLD_S = 2.5;
/** The cab counts once the tower lies still, or after this long. */
const REST_S = 0.6,
  REST_LIMIT_S = 9;

/** The middle of the tower's cab, in its body and in the yard. */
const CAB = new Vector3(0, 5.65, -0.84);
export const cabOf = tower => CAB.clone().applyQuaternion(tower.body.rotation()).add(tower.body.translation());

// Each returns true (done), a text (failed) or null (go on). `run` is the YardJob.
const GOALS = {
  concrete: ({ site }) => all(site.decks) || null,
  glass: ({ site }) => all(site.panes) || null,
  timber: ({ site }) => all([site.kiosk, ...site.shutter]) || null,
  canopy(run) {
    const [, hall, ...canopies] = run.site.decks;
    if (down(hall)) return 'THE TICKET HALL CAME DOWN TOO';
    if (!all(canopies)) return null;
    run.heldFrom ??= run.yard.clock;
    return run.yard.clock - run.heldFrom >= HOLD_S || null;
  },
  tower(run) {
    const { tower } = run.site;
    if (!tower.moving) return null;
    const { x, y, z } = tower.body.linvel(),
      spin = tower.body.angvel(),
      { clock } = run.yard;
    if (Math.hypot(x, y, z) + Math.hypot(spin.x, spin.y, spin.z) > 0.25) run.restFrom = clock;
    run.restFrom ??= clock;
    if (clock - tower.dropped < 1 || (clock - run.restFrom < REST_S && clock - tower.dropped < REST_LIMIT_S)) return null;
    const cab = cabOf(tower),
      off = Math.hypot(cab.x - YARD_MARK.x, cab.z - YARD_MARK.z);
    if (off > YARD_MARK.radius) return `OFF THE MARK BY ${off.toFixed(1)} M`;
    run.off = Math.round(off * 100);
    return true;
  },
  bridge: ({ site }) => all(site.bridge) || null,
};

/** One attempt. `state`: ready, running, done, failed, or spoiled (the yard was touched before this job began). */
export class YardJob {
  constructor(index, yard, site, spoiled = false) {
    Object.assign(this, { ...YARD_JOBS[index], index, yard, site });
    this.state = spoiled ? 'spoiled' : 'ready';
    this.swings = 0;
    this.seconds = 0;
    this.reason = '';
  }

  /** The hammer comes down, whether it meets something or not. */
  swing() {
    if (this.state === 'ready') this.state = 'running';
    if (this.state === 'running') this.swings++;
  }

  /** One tick of the yard; `seconds` is what it took on the player's clock (slow motion does not stop it). */
  tick(seconds) {
    if (this.state !== 'running') return this.state;
    this.seconds += seconds;
    const outcome = GOALS[this.id](this);
    if (outcome === true) this.state = 'done';
    else if (outcome) {
      this.state = 'failed';
      this.reason = outcome;
    }
    return this.state;
  }

  /** What the server is told: { job, swings, ms, off? }. */
  get result() {
    const ms = Math.round(this.seconds * 1000);
    return { job: this.id, swings: this.swings, ms, ...(this.unit === 'metres' && { off: this.off }) };
  }
}
