// WRECKING ARM: a tower crane that holds a ball on a chain to one side and lets go when something large walks into its
// arc, or a crowd does. From then on the ball is a pendulum: it hits what is where it is, loses swing with every body,
// bounces off heavies and masonry, and is winched back up once it has swung out. Client and server run the same fixed
// steps (swingStep) from the last state row, so nothing is sent while it swings freely.
// Client: x_contraptions_hit [id, x, y, z, m/s, 0 light | 1 heavy | 2 masonry], _topple [id];
// state row [ready, ms, angle, 0, chain] | [swinging, ms, angle, rad/s, chain] | [winching, ms, from, to, chain].
import { MODE, WRECKARM as A, ballAt, jibTip, localOf, offsetOf, swingAmplitude, swingStep } from '../../../../../../shared/invasion/extras/contraptions.js';
import { markLaunched } from '../../../../../sim/player.js';
import { hurtUnit, poweredKind } from './_powered.js';
import { fx, partNear, resting, setRow, soldiers, throwUnit, trick } from './_contraption.js';

const round4 = n => Math.round(n * 1e4) / 1e4;
const large = u => u.def.armor === 'heavy' || u.def.armor === 'siege';

/** The ball goes on from here: clients restart their own steps at this row. */
function relaunch(s, t, ctx, theta, omega) {
  t.ball.theta = round4(theta); t.ball.omega = round4(omega);
  t.steps = 0; t.from = Math.round(ctx.engine.now);
  setRow(s, ctx, MODE.swinging, t.ball.theta, t.ball.omega, t.length);
}

function winch(s, t, ctx, ms) {
  // Whichever side is nearer; from the bottom it changes sides.
  t.side = Math.abs(t.ball.theta) > 0.05 ? Math.sign(t.ball.theta) : -t.side;
  t.until = ctx.engine.now + ms;
  setRow(s, ctx, MODE.winching, round4(t.ball.theta), t.side * A.hold, t.length, ms);
}

const SAMPLE_S = 0.05;
/** Metres beside the tip the ball is at, every SAMPLE_S of its first way across from the side it is held at. */
function firstPass(length) {
  const ball = { theta: A.hold, omega: 0 }, out = [], steps = Math.round(SAMPLE_S * 1000 / A.stepMs);
  do { out.push(Math.sin(ball.theta) * length); for (let i = 0; i < steps; i++) swingStep(ball, length); } while (ball.omega < 0 && out.length < 200);
  return out;
}

/** Is it worth letting go now? What walks into the arc is judged by where it will be when the ball gets to it. */
function worth(s, t, ctx) {
  let crowd = 0;
  for (const u of ctx.units.grid.query(t.tip[0], t.tip[2], A.laneHalf + 6)) {
    if (!u.alive || u.def.nav === 'air' || u.def.static || u.y > t.ground + 4 || u.y < t.ground - 4 || ctx.system.arriving(u)) continue;
    const here = localOf(s.facing, u.x - t.tip[0], u.z - t.tip[2]).across * t.side, i = t.pass.findIndex(across => across <= here);
    if (i < 0) continue;
    const lead = i * SAMPLE_S, at = localOf(s.facing, u.x + (u.vx || 0) * lead - t.tip[0], u.z + (u.vz || 0) * lead - t.tip[2]);
    // The ball rises to both sides: what is too low for it out there is not worth a swing.
    if (Math.abs(at.across) > A.laneHalf || t.length - Math.sqrt(t.length ** 2 - at.across ** 2) + A.clearance > u.def.height * 0.75) continue;
    if (large(u)) { if (Math.abs(at.along) < 0.7 + u.def.radius * 0.35) return true; }
    else if (Math.abs(at.along) < A.crowdDepth && (crowd += u.def.armor === 'light' ? 1 : 1.5) >= A.crowd) return true;
  }
  return false;
}

function strike(s, t, ctx, at) {
  const now = ctx.engine.now, speed = Math.abs(t.ball.omega) * t.length;
  if (speed < 1.5) return;
  const way = Math.sign(t.ball.omega), [dx, dz] = offsetOf(s.facing, 0, 0, 0, way);
  for (const u of ctx.units.grid.query(at[0], at[2], A.radius)) {
    if (!u.alive || u.motion?.invulnerable || (t.hit.get(u.id) ?? 0) > now) continue;
    // The ball against the body as an upright cylinder.
    const gap = Math.max(u.y - at[1], 0, at[1] - u.y - u.def.height), side = Math.max(0, Math.hypot(u.x - at[0], u.z - at[2]) - u.def.radius);
    if (gap * gap + side * side > A.radius ** 2) continue;
    t.hit.set(u.id, now + A.hitAgainMs);
    const big = large(u) || u.def.boss, kind = big ? u.def.armor : u.def.armor === 'light' ? 'light' : 'medium', share = u.def.boss ? A.bossShare : 1;
    // From where the ball came: the wreck falls with the blow.
    const from = [u.x - dx * 2, at[1], u.z - dz * 2];
    fx(ctx, 'hit', s.id, at[0], at[1], at[2], speed, big ? 1 : 0);
    if (big) {
      const part = partNear(u, at);
      if (part) ctx.api.hurtPart(u, part, A.partDamage * speed * share);
    }
    const dead = hurtUnit(s, ctx, u, A.damage * speed * share, from, 'he', A.weapon);
    if (dead) t.felled++;
    else if (!big) throwUnit(s, ctx, u, { dx, dz, dist: speed * A.throwSpeed, apex: 1.5 + speed * 0.28, weapon: A.weapon });
    else ctx.api.stagger(u, 700);
    if (t.felled >= 3 || (dead && big)) { t.felled = 0; trick(s, ctx); }
    relaunch(s, t, ctx, t.ball.theta, t.ball.omega * (A.keep[kind] ?? A.keep.medium));
    if (big) return;
  }
  for (const p of soldiers(ctx, q => Math.hypot(q.x - at[0], q.z - at[2]) < A.radius + 0.4 && q.y < at[1] + A.radius && q.y + 1.8 > at[1] - A.radius)) {
    if ((t.hit.get(p.id) ?? 0) > now) continue;
    t.hit.set(p.id, now + A.hitAgainMs);
    markLaunched(p);
    p.vx = dx * speed * A.soldierPush; p.vz = dz * speed * A.soldierPush; p.vy = 6;
  }
}

/** Masonry ahead of the ball: it takes the blow and the ball comes back. */
function bounce(s, t, ctx, at) {
  const way = Math.sign(t.ball.omega), c = Math.cos(t.ball.theta), up = Math.sin(t.ball.theta) * way;
  // The front of the ball in its middle and near both flanks.
  let cell = null, px = 0, pz = 0;
  const py = at[1] + up * A.radius * 0.85;
  for (const flank of [0, 0.7, -0.7]) {
    [px, pz] = offsetOf(s.facing, at[0], at[2], flank * A.radius, way * c * A.radius * (flank ? 0.6 : 0.85));
    const met = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    if (ctx.engine.solidAt(...met)) { cell = met; break; }
  }
  if (!cell) return false;
  const speed = Math.abs(t.ball.omega) * t.length, wall = ctx.system.atCell(...cell);
  if (speed > 2) fx(ctx, 'hit', s.id, px, py, pz, speed, 2);
  if (wall && wall !== s && speed > 2) ctx.system.damage(wall.id, A.wallDamage * speed / 10, null, { x: px, z: pz });
  relaunch(s, t, ctx, t.ball.theta - way * 0.02, t.ball.omega * A.keep.wall);
  return true;
}

const arm = poweredKind('wreckarm', {
  originY: A.height,
  init(s, ctx) {
    const b = s.bounds, tip = jibTip(s.facing, (b.x0 + b.x1) / 2, s.y, (b.z0 + b.z1) / 2);
    // Only the ground around the foot counts: a roof under the jib would hang the ball on the chimney.
    const ground = Math.max(s.y - 4, Math.min(s.y + 4, ctx.api.groundY(tip[0], tip[2])));
    const length = Math.round(Math.max(A.chain[0], Math.min(A.chain[1], tip[1] - ground - A.clearance - A.radius)) * 100) / 100;
    setRow(s, ctx, MODE.winching, 0, 0, length, 1);
    return { tip, ground, length, pass: firstPass(length), ball: { theta: 0, omega: 0 }, side: 1, until: 0, scanAt: 0, steps: 0, from: 0, endAt: 0, hit: new Map(), felled: 0, fresh: true };
  },
  tick(s, t, dt, ctx) {
    const now = ctx.engine.now, mode = s.data.row[0];
    if (t.fresh) { t.fresh = false; winch(s, t, ctx, A.firstWinchMs); return; }
    if (mode === MODE.winching) {
      if (now < t.until) return;
      t.ball.theta = t.side * A.hold; t.ball.omega = 0;
      setRow(s, ctx, MODE.ready, t.ball.theta, 0, t.length);
      return;
    }
    if (mode === MODE.ready) {
      if (now < t.scanAt) return;
      t.scanAt = now + A.scanMs;
      if (resting(ctx) || !worth(s, t, ctx)) return;
      t.endAt = now + A.mostMs; t.felled = 0; t.hit.clear();
      relaunch(s, t, ctx, t.ball.theta, 0);
      return;
    }
    for (const due = Math.floor((now - t.from) / A.stepMs); t.steps < due; t.steps++) swingStep(t.ball, t.length);
    const at = ballAt(s.facing, t.tip, t.ball.theta, t.length);
    if (!bounce(s, t, ctx, at)) strike(s, t, ctx, at);
    if (now >= t.endAt || (swingAmplitude(t.ball, t.length) < A.stopAngle)) winch(s, t, ctx, A.winchMs * (s.stage === 2 ? 1.4 : 1));
  },
});

export default { ...arm,
  /** The mast goes down the way it faces, on whatever is under it. */
  stage(s, stage, ctx) {
    arm.stage.call(this, s, stage, ctx);
    if (stage < 3 || s.building) return;
    const t = s.data.gun, { length, half, damage, ms } = A.topple, [mx, mz] = offsetOf(s.facing, t.x, t.z, length / 2, 0);
    fx(ctx, 'topple', s.id);
    ctx.policy.extras?.get('contraptions')?.later(ms, () => {
      let hits = 0;
      for (const u of ctx.units.grid.query(mx, mz, length / 2 + 1)) {
        if (!u.alive || u.def.nav === 'air' || Math.abs(u.y - t.ground) > 5) continue;
        const at = localOf(s.facing, u.x - t.x, u.z - t.z);
        if (at.along < 1 || at.along > length || Math.abs(at.across) > half + u.def.radius) continue;
        hits++;
        hurtUnit(s, ctx, u, damage, [t.x, u.y + 1, t.z], 'he', A.weapon);
      }
      if (hits >= 3) trick(s, ctx);
    });
  },
};
