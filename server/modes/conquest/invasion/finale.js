// The win moment. Once the CATHEDRAL and the REQUIEM (extras/flagship) have both fallen in the last wave, the Choir loses
// power: every unit still on the field stops thinking, stutters, and goes down as a ring spreading outward from the one
// that fell last reaches it. The wave
// counts as cleared, and the victory screen comes, only after the last one lies still.
//
//   ['finale', startMs, x, y, z, leadMs, spreadMs, reach, [n, atMs, n, atMs, ...]]   the run; atMs counts from startMs
//   ['powerdown', n, code, x, y, z, yaw256]                                         one unit collapses (instead of `death`)
import { FLAGSHIP } from '../../../../shared/invasion/extras/flagship.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../shared/invasion/wire.js';

export const FINALE = Object.freeze({
  /** The units stutter this long before the ring leaves the boss. */
  leadMs: 600,
  /** From the ring leaving the boss to the farthest unit going down. */
  spreadMs: 3200,
  /** The field lies still this long before the victory screen. */
  tailMs: 1000,
  /** The whole moment when nobody else is left on the field. */
  aloneMs: 2500,
  /** Collapse time grows with distance^curve: the ring accelerates outward. */
  curve: 0.6,
  minReach: 30,
  /** A unit that still appears during the run goes down this soon. */
  lateMs: 250,
  gravity: 24,
});

/** No hooks: nothing thinks, nothing reacts to hits, nothing explodes on death. */
const POWERED_DOWN = Object.freeze({});
const round2 = n => Math.round(n * 100) / 100;

export function createFinale(policy) {
  const units = policy.units, api = units.api;
  let pending = null, run = null;
  /** The wave whose CATHEDRAL has fallen. */
  let felled = 0;
  const flagship = () => policy.extras?.get('flagship') ?? null;

  /** Cut a unit's power; it goes down at server time `at`. Flyers and climbers start to drop so they land then. */
  function cut(u, at) {
    const floor = api.groundY(u.x, u.z);
    const drop = u.y - floor > 0.5 ? Math.sqrt(2 * (u.y - floor) / FINALE.gravity) * 1000 : 0;
    u.behavior = POWERED_DOWN;
    u.target = null;
    u.vx = u.vy = u.vz = 0;
    u.motion = {
      kind: 'powerdown', invulnerable: true, vy: 0,
      step(unit, dt) {
        if (drop > 0 && policy.now >= at - drop && unit.y > floor) {
          this.vy -= FINALE.gravity * dt;
          unit.y = Math.max(floor, unit.y + this.vy * dt);
        }
        return false;
      },
    };
    api.setState(u, UNIT_STATE.STAGGER, Math.max(1, at - policy.now));
    run.due.set(u, at);
  }

  function collapse(u) {
    const mark = policy.fx.length;
    // Not silent: craters, rubble and whatever else listens to a unit going down still happen.
    units.kill(u);
    for (let i = mark; i < policy.fx.length; i++) {
      const row = policy.fx[i];
      if (row[0] === 'death' && row[1] === u.n) row[0] = 'powerdown';
    }
  }

  function begin(now) {
    const { x, y, z } = pending;
    pending = null;
    const list = units.list();
    let reach = FINALE.minReach;
    for (const u of list) reach = Math.max(reach, Math.hypot(u.x - x, u.z - z));
    run = { wave: policy.waves.wave, endAt: now + FINALE.aloneMs, done: false, due: new Map() };
    const rows = [];
    for (const u of list) {
      const after = Math.round(FINALE.leadMs + FINALE.spreadMs * (Math.hypot(u.x - x, u.z - z) / reach) ** FINALE.curve);
      cut(u, now + after);
      rows.push(u.n, after);
      run.endAt = Math.max(run.endAt, now + after + FINALE.tailMs);
    }
    // Shells and rockets in flight go out with their guns.
    units.ordnance = units.ordnance.filter(o => {
      if (o.kind === 'missile') policy.fx.push(['mend', o.id]);
      return o.kind !== 'missile' && o.kind !== 'lob';
    });
    policy.fx.push(['finale', Math.round(now), round2(x), round2(y), round2(z), FINALE.leadMs, FINALE.spreadMs, Math.round(reach), rows]);
  }

  const baseDead = policy.onUnitDead?.bind(policy);
  policy.onUnitDead = (u, info) => {
    baseDead?.(u, info);
    const boss = u.type === INVASION_RULES.director.boss;
    if (info?.silent || run || pending || (!boss && u.type !== FLAGSHIP.unit)) return;
    if (policy.phase !== 'live' || policy.waves.phase !== 'assault' || policy.waves.wave !== INVASION_RULES.waves) return;
    if (boss) felled = policy.waves.wave;
    // Whichever of the CATHEDRAL and the REQUIEM battleship squadron falls last ends it.
    if (felled !== policy.waves.wave || flagship()?.pending || flagship()?.sinking) return;
    // The run starts on the next tick: whoever the last blast kills as well dies the ordinary way.
    pending = { x: u.x, y: u.y, z: u.z };
  };

  return {
    get active() { return !!run && !run.done; },
    /** The CATHEDRAL of this wave is down. */
    get felled() { return felled === policy.waves.wave; },
    /** From the blow that decides the last wave, through the collapse and the run: no line can fall. */
    get locked() {
      const waves = policy.waves;
      // In the encore she is one of many: her fall ends nothing.
      if (waves.phase !== 'assault' || waves.wave !== INVASION_RULES.waves) return false;
      if (pending || run) return true;
      const ship = flagship();
      if (ship?.pending) return false;
      if (ship?.sinking && felled === waves.wave) return true;
      return units.list().some(u => u.type === INVASION_RULES.director.boss && u.data.mode === 'dying');
    },
    reset() { pending = run = null; felled = 0; },
    /** Once per live tick, ahead of the director. True while the wave must not end and no line can fall. */
    tick(now) {
      if (pending) begin(now);
      if (!run || run.done) return false;
      const waves = policy.waves;
      if (waves.phase !== 'assault' || waves.wave !== run.wave) { run = null; return false; }
      waves.queue.length = 0;
      waves.pushLeft = 0;
      for (const u of units.list()) {
        let at = run.due.get(u);
        if (at === undefined) cut(u, at = now + FINALE.lateMs);
        if (now >= at || now >= run.endAt) collapse(u);
      }
      if (now < run.endAt) return true;
      run.done = true;
      return false;
    },
  };
}
