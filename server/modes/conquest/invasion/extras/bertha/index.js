// Extra 'bertha': GRAND BERTHA, the railway gun behind the lines. The team charges her together, one soldier lays and
// fires her, at most once per wave. Hooks are documented in ../index.js, numbers live in shared/invasion/extras/bertha.js.
//
// actions  inv:x:bertha:aim                       take the fire control (one soldier at a time)
//          inv:x:bertha:mark:<x>:<z>[:<shell>]    where the reticle stands, for everybody else to see
//          inv:x:bertha:fire:<x>:<z>:<shell>      fire; works without `aim`, too
//          inv:x:bertha:leave
// debug    x:bertha_ready, x:bertha_charge_<percent>, x:bertha_fire_<x>_<z>[_<shell>], x:bertha_bots
// state    { c: percent, n: shells unlocked (bits), w: 1 while she waits for the next wave,
//            a: [player id, shell, x, z] at the fire control,
//            s: [serial, shell, x, y, z, fired at, impact at, player id | ''] from the order to the impact }
// fx       ['x_bertha_ready', shells], ['x_bertha_shell', shell] a new kind of shell, ['x_bertha_lay', serial, shell] the order,
//          ['x_bertha_hit', serial, shell, x, y, z, axis x, axis z, from, to]   (from, to: the ends of a pit)
//          ['x_bertha_flung', [unit numbers]], ['x_bertha_turn', ms, [unit numbers]], ['x_bertha_toll', kills, parts, shell]
import { BERTHA, SHELLS, SHOVEL_WAVE, clampMark, pitAxis, shellIndex } from '../../../../../../shared/invasion/extras/bertha.js';
import { INVASION_RULES, teamScale } from '../../../../../../shared/invasion/rules.js';
import { createBell } from './bell.js';
import { createGround } from './ground.js';
import { createImpact, WEAPON } from './impact.js';

const refuse = reason => ({ ok: false, reason });
const OK = Object.freeze({ ok: true, reason: null });
const round1 = n => Math.round(n * 10) / 10;
const big = def => def.boss || def.armor === 'heavy' || def.armor === 'siege';
/** From this many machines on, a shot is a trick (extra `overkill`). */
const TRICK_KILLS = 10;
/** The bots only spend her on a crowd: points of machines (their cost) within reach of the mark, and no friend this near. */
const BOT_WORTH = 22, BOT_CLEAR = 24;

export function create(policy) {
  const ground = createGround(policy), impact = createImpact(policy, ground), bell = createBell(policy);
  let charge, called, firedWave, unlocked, aim, shot, serial = 0, alone, thinkAt, strength;

  function reset() {
    charge = 0; called = false; firedWave = -1; unlocked = 1; aim = shot = null; alone = null; thinkAt = 0; strength = 1;
    ground.reset(); impact.reset(); bell.reset();
  }
  reset();

  const wave = () => policy.waves?.wave ?? 0;
  const over = () => !!(policy.finale?.active || policy.finale?.locked);
  const loaded = () => charge >= 100 && !shot && !impact.busy && !over();
  const ready = () => loaded() && firedWave !== wave();
  const post = () => (policy.lines?.frontLine?.()?.def ?? policy.lines?.lines?.[0]?.def)?.post ?? null;
  const has = i => i >= 0 && ((unlocked >> i) & 1) === 1;
  const entity = id => policy.engine.entities.get(String(id)) ?? null;
  const fit = p => p?.state === 'alive' && !p.vehicleId && policy.roles?.isDown?.(p) !== true;

  function add(percent) {
    if (!(percent > 0) || charge >= 100 || over()) return;
    charge = Math.min(100, charge + percent);
  }

  function unlock(i) {
    if (has(i)) return;
    unlocked |= 1 << i;
    policy.fx.push(['x_bertha_shell', i]);
  }

  /** The best crowd within her field of fire: { x, z, worth }. A sample, so a full field stays cheap. */
  function crowd() {
    const at = post(), size = policy.engine.world.dimensions, list = policy.units.list().filter(u => u.alive && !u.def.static);
    if (!at || !list.length) return null;
    let best = null;
    for (let i = 0, step = Math.max(1, Math.ceil(list.length / 24)); i < list.length; i += step) {
      const u = list[i], m = clampMark(at, u.x, u.z, size);
      if (Math.hypot(m.x - u.x, m.z - u.z) > 6) continue;
      let worth = 0;
      for (const o of list) if ((o.x - u.x) ** 2 + (o.z - u.z) ** 2 < 196) worth += Math.min(30, o.def.cost);
      if (!best || worth > best.worth) best = { x: m.x, z: m.z, worth };
    }
    return best;
  }

  function fire(by, x, z, shell) {
    const at = post(), now = policy.now;
    if (!at) return refuse('phase');
    const m = clampMark(at, x, z, policy.engine.world.dimensions);
    charge = 0; called = false; firedWave = wave(); aim = null; alone = null;
    shot = { serial: ++serial, shell, by: by == null ? null : String(by), x: round1(m.x), y: policy.units.api.groundY(m.x, m.z), z: round1(m.z),
      firedAt: Math.round(now + BERTHA.countMs), hitAt: Math.round(now + BERTHA.countMs + BERTHA.flightMs) };
    policy.fx.push(['x_bertha_lay', serial, shell]);
    return OK;
  }

  function land() {
    const { x, z, shell: index, serial: n } = shot, shell = SHELLS[index], ended = shot;
    // The ground may have changed under the mark since the order.
    ended.y = policy.units.api.groundY(x, z);
    shot = null;
    const axis = pitAxis(policy.layout?.lines ?? policy.lines?.lines?.map(l => l.def), x, z);
    const finish = (kills, parts, by) => {
      policy.fx.push(['x_bertha_toll', kills, parts, index]);
      if (kills >= TRICK_KILLS && by) policy.extras?.get('overkill')?.trick?.(by.id, 'bigone');
    };
    const pit = impact.start(ended, shell, axis, (kills, parts, by) => {
      if (shell.id !== 'bell') { finish(kills, parts, by); return; }
      const turned = bell.toll(x, z, shell.radius, shell.ms, by, more => finish(kills + more, parts, by));
      if (turned.length) policy.fx.push(['x_bertha_turn', shell.ms, turned]);
      else finish(kills, parts, by);
    });
    policy.fx.push(['x_bertha_hit', n, index, x, ended.y, z, Math.round(axis.x * 100) / 100, Math.round(axis.z * 100) / 100, pit?.lo ?? 0, pit?.hi ?? 0]);
  }

  /** Nobody left who could: after a long wait an allied bot lays her on the thickest crowd. */
  function bots(now) {
    if (now < thinkAt) return;
    thinkAt = now + 500;
    strength = teamScale(Math.max(1, policy.humanCount?.() ?? 1));
    if (policy.humanIds().some(id => fit(entity(id)))) { alone = null; return; }
    alone ??= now;
    if (now - alone < BERTHA.botAfterMs || !ready() || policy.waves.phase !== 'assault') return;
    const gunner = [...policy.engine.entities.values()].find(p => p.bot && fit(p)), mark = gunner && crowd();
    if (!mark || mark.worth < BOT_WORTH) return;
    for (const p of policy.engine.entities.values()) if (p.state === 'alive' && Math.hypot(p.x - mark.x, p.z - mark.z) < BOT_CLEAR) return;
    fire(gunner.id, mark.x, mark.z, 0);
  }

  return {
    reset,
    api: Object.freeze({
      /** Percent of the charge, for whoever wants to reward the team with some (`charge(5)`), and what she is doing. */
      charge: percent => { add(percent); return Math.floor(charge); },
      get busy() { return !!shot || impact.busy; },
    }),

    tick(seconds) {
      const now = policy.now;
      // Cores that were picked up since the last flush (pickups.js runs before the extras).
      for (const row of policy.fx) if (row[0] === 'core_take') add((BERTHA.charge.cores[row[3]] ?? 0) / strength);
      bots(now);
      if (aim && (now >= aim.until || !ready() || !fit(entity(aim.id)))) aim = null;
      if (!called && ready()) { called = true; policy.fx.push(['x_bertha_ready', unlocked]); }
      if (shot && now >= shot.hitAt) land();
      impact.tick(seconds);
      ground.tick();
      bell.tick();
    },

    onWaveCleared(n, held) {
      add(held ? BERTHA.charge.held : BERTHA.charge.lost);
      if (n >= SHOVEL_WAVE) unlock(1);
    },

    onUnitDamage(u, info, value) {
      // Her own shells do not charge her.
      if (info.weapon === WEAPON || info.attacker?.unitBody || !big(u.def)) return undefined;
      add(Math.min(value, u.hp) / (BERTHA.charge.damage * strength) * 100);
      return undefined;
    },

    onUnitDead(u, { silent } = {}) {
      if (!silent && u.type === INVASION_RULES.director.miniboss) unlock(2);
    },

    onAction(player, verb, args) {
      if (verb === 'leave') { if (aim?.id === String(player.id)) aim = null; return OK; }
      if (!['aim', 'mark', 'fire'].includes(verb)) return refuse('action');
      if (over()) return refuse('phase');
      if (!fit(player)) return refuse('dead');
      const id = String(player.id), own = aim?.id === id;
      if (shot || impact.busy) return refuse('busy');
      if (charge < 100) return refuse('charge');
      if (firedWave === wave()) return refuse('wave');
      if (aim && !own) return refuse('taken');
      if (verb === 'aim') {
        const at = post(), first = crowd(), size = policy.engine.world.dimensions;
        if (!at) return refuse('phase');
        const m = clampMark(at, first?.x ?? at.x + 75, first?.z ?? at.z, size);
        aim = { id, shell: 0, x: round1(m.x), z: round1(m.z), until: policy.now + BERTHA.aimMs };
        return OK;
      }
      const x = Number(args[0]), z = Number(args[1]);
      if (!Number.isFinite(x) || !Number.isFinite(z)) return refuse('arg');
      const shell = args[2] === undefined ? aim?.shell ?? 0 : shellIndex(args[2]);
      if (!has(shell)) return refuse('shell');
      if (verb === 'fire') return fire(id, x, z, shell);
      if (!own) return refuse('taken');
      const m = clampMark(post(), x, z, policy.engine.world.dimensions);
      Object.assign(aim, { x: round1(m.x), z: round1(m.z), shell });
      return OK;
    },

    debug(args, player) {
      const [what, a, b, c] = args;
      switch (what) {
        case 'ready': charge = 100; firedWave = -1; for (let i = 1; i < SHELLS.length; i++) unlock(i); return OK;
        case 'charge': charge = Math.max(0, Math.min(100, Number(a) || 0)); called = false; return OK;
        case 'bots': alone = policy.now - BERTHA.botAfterMs; return OK;
        case 'fire': {
          const x = Number(a), z = Number(b), shell = c === undefined ? 0 : shellIndex(c);
          if (!Number.isFinite(x) || !Number.isFinite(z) || shell < 0 || shot || impact.busy) return refuse('arg');
          return fire(player?.id ?? null, x, z, shell);
        }
        default: return refuse('arg');
      }
    },

    snapshot() {
      return {
        c: Math.floor(charge), n: unlocked,
        ...(charge >= 100 && firedWave === wave() ? { w: 1 } : {}),
        ...(aim ? { a: [aim.id, aim.shell, aim.x, aim.z] } : {}),
        ...(shot ? { s: [shot.serial, shot.shell, shot.x, shot.y, shot.z, shot.firedAt, shot.hitAt, shot.by ?? ''] } : {}),
      };
    },
  };
}
