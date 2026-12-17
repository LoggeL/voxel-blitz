// Set piece of line 5: the guns of Longwatch Keep. Line 5 is the last one, so this does not wait for
// the loss (`capture` in the export): it fires once the Choir has the command post half taken. Three
// seconds of warning (banner, a ring on every impact point), then one salvo that starts on the post
// and walks out along the three lanes. Only Choir units are hit. The capture bar is thrown back and
// stays down while the smoke stands. Craters are one block deep, so no lane closes.
import { COMBAT_DAMAGE_SCALE } from '../../../../../shared/combat-balance.js';
import { INVASION_RULES } from '../../../../../shared/invasion/rules.js';
import { blast, groundUnder, hurtUnit, round2 } from '../support/blast.js';

export const KEEP_SALVO = Object.freeze({
  /** Capture of line 5 that fires the guns. A line that just took over is locked at exactly this. */
  capture: 0.5,
  warnMs: 3000,
  rowMs: 350,
  /** Shells on the command post, as offsets from it. */
  post: Object.freeze([[0, 0], [8, -7], [8, 7], [-8, 0]]),
  /** Then rows along every lane, this many metres out from the post (the gates are at about 66). */
  rows: Object.freeze([22, 36, 50, 66, 82, 98]),
  /** A point this close to one already laid is left out (the lanes meet at the post). */
  spacing: 8,
  /** Lane shells land this far beside the lane (outward, the center lane in turn): the roads take no craters. */
  offset: 6.5,
  radius: 9, damage: 1500, falloff: 0.9, minShare: 0.3,
  /** A boss or the ABBOT loses at most this share of its health to the whole salvo, and never dies of it. */
  bossShare: 0.2,
  /** Crater radius under 1.9 digs one block deep. Voxels per shell and for the whole salvo. */
  crater: 1.8, blocksPerShell: 10, maxBlocks: 200,
  /** The bar drops by `pushBack` with the first shells and cannot rise above that for `holdS`. */
  pushBack: 0.3, holdS: 10,
  flightMs: 1100,
  /** Muzzles for the north, center and south lane, from the post: bunker roof, keep yard, beacon tower. */
  guns: Object.freeze([[-22, 7, -35], [-40, 14, 0], [-33, 23, 46]]),
});
const R = KEEP_SALVO;

/** The part of a lane between the post and its eastern end, post first. */
function approach(points, post) {
  const pts = points.map(p => [p[0], p[1]]);
  if (pts.length && pts[0][0] < pts[pts.length - 1][0]) pts.reverse();
  let best = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((post.x - ax) * dx + (post.z - az) * dz) / (dx * dx + dz * dz || 1)));
    const p = [ax + dx * t, az + dz * t], d = Math.hypot(p[0] - post.x, p[1] - post.z);
    if (!best || d < best.d - 1e-6) best = { d, i, p };
  }
  return best ? [best.p, ...pts.slice(0, best.i + 1).reverse()] : pts;
}

function along(path, distance) {
  let left = distance;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1], len = Math.hypot(bx - ax, bz - az);
    if (len > 0 && left <= len) return [ax + (bx - ax) * left / len, az + (bz - az) * left / len, (bx - ax) / len, (bz - az) / len];
    left -= len;
  }
  return null;
}

/** The impact points of the salvo for a line definition: `[{ x, z, row, gun }]` in firing order. */
export function salvoPlan(def) {
  const post = def.post, out = R.post.map(([dx, dz]) => ({ x: post.x + dx, z: post.z + dz, row: 0, gun: 1 }));
  const lanes = def.lanes?.length ? def.lanes.map(l => l.points)
    : (def.spawns ?? []).map(s => [[s.x + s.w / 2, s.z + s.d / 2], [post.x, post.z]]);
  const paths = lanes.map(points => approach(points, post))
    .sort((a, b) => a[a.length - 1][1] - b[b.length - 1][1]);
  R.rows.forEach((distance, k) => {
    paths.forEach((path, i) => {
      const p = along(path, distance);
      if (!p) return;
      const out_ = i === 0 ? -1 : i === paths.length - 1 ? 1 : k & 1 ? 1 : -1;
      const side = out_ * R.offset, x = p[0] - p[3] * side, z = p[1] + p[2] * side;
      if (out.some(o => Math.hypot(o.x - x, o.z - z) < R.spacing)) return;
      out.push({ x, z, row: k + 1, gun: paths.length === R.guns.length ? i : 1 });
    });
  });
  return out;
}

function land(ctx, run, shell, y) {
  const { x, z } = shell;
  for (const u of ctx.units.list()) {
    if (!u.alive) continue;
    // From above: cover does not help, reach is horizontal.
    const d = Math.max(0, Math.hypot(u.x - x, u.z - z) - u.def.radius);
    if (d >= R.radius) continue;
    let amount = R.damage * Math.max(R.minShare, Math.pow(1 - d / R.radius, R.falloff));
    if (u.def.boss || u.type === INVASION_RULES.director.miniboss) {
      const dealt = run.dealt.get(u.id) ?? 0;
      amount = Math.min(amount, (R.bossShare * u.maxHp) / COMBAT_DAMAGE_SCALE - dealt, (u.hp - 1) / COMBAT_DAMAGE_SCALE);
      if (!(amount > 0)) continue;
      run.dealt.set(u.id, dealt + amount);
    }
    if (hurtUnit(ctx, u, amount, null, 'keep_salvo', { from: [x, y, z] })) run.kills++;
  }
  // Damage is dealt above; this is the crater (spares defender structures) and the explosion itself.
  // No pits on the command post itself: the fight goes back onto it.
  const blocks = shell.row ? Math.min(R.blocksPerShell, R.maxBlocks - run.blocks) : 0;
  run.blocks += Math.max(0, blocks);
  blast(ctx, null, x, y + 0.4, z, { radius: R.radius, damage: 0, key: 'keep_salvo', style: 'airstrike',
    los: false, terrain: blocks > 0 ? R.crater : 0, blocks });
}

/** Throw the capture bar back, and keep it there while the smoke stands. */
function holdPost(ctx) {
  const { policy, line } = ctx;
  const front = () => {
    const f = policy.lines.frontLine();
    return f && f.n === line.n && f.state !== 'lost' ? f : null;
  };
  const now = front();
  if (!now) return;
  const ceiling = Math.max(0, now.capture - R.pushBack);
  now.capture = ceiling;
  ctx.every((dt, t) => {
    const f = front();
    if (!f || t > R.holdS) return false;
    f.capture = Math.min(f.capture, ceiling);
    return true;
  });
}

/** `ctx` as the loader builds it (setpieces/index.js). */
export function fire(ctx) {
  const { line, api } = ctx, post = line?.def?.post;
  // A post that is already gone ends the match: there is no next fight to change.
  if (!post || line.state === 'lost') return;
  const floor = (x, z) => groundUnder(api, x, post.y + 4, z);
  const run = { kills: 0, blocks: 0, dealt: new Map() };
  const shells = salvoPlan(line.def);
  ctx.banner({ key: 'keep:salvo', title: 'THE GUNS OF LONGWATCH', detail: 'SALVO ON THE APPROACH IN 3',
    tone: 'own', ms: R.warnMs + 400, x: post.x, z: post.z, stripes: true });
  let last = R.warnMs;
  for (const shell of shells) {
    const { x, z } = shell, y = floor(x, z), at = R.warnMs + shell.row * R.rowMs + Math.round(ctx.random() * 140);
    last = Math.max(last, at);
    ctx.fx('telegraph', round2(x), y, round2(z), R.radius, at, 'mortar');
    const [gx, gy, gz] = R.guns[shell.gun];
    ctx.after((at - R.flightMs) / 1000, () => ctx.fx('lob', 0, round2(post.x + gx), round2(post.y + gy), round2(post.z + gz),
      round2(x), floor(x, z), round2(z), R.flightMs, 'mortar'));
    ctx.after(at / 1000, () => land(ctx, run, shell, floor(x, z)));
  }
  ctx.after(R.warnMs / 1000, () => holdPost(ctx));
  ctx.after(last / 1000 + 0.3, () => ctx.banner({ key: 'keep:done', title: 'SALVO COMPLETE',
    detail: run.kills ? `${run.kills} MACHINES DOWN · TAKE BACK THE POST` : 'TAKE BACK THE POST',
    tone: 'own', ms: 3800, x: post.x, z: post.z }));
}

export default { line: 5, capture: KEEP_SALVO.capture, fire };
