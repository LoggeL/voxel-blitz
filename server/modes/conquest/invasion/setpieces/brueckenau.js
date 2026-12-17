// Set piece of line 3: when Brückenau falls, the charge under the main bridge goes off.
// Three seconds of warning, then the span drops with the units on it. The river stops
// everything but giants, so the north and south bridges are the only ground way across,
// and through the next wave the new front gets no ground entry over the main road: its
// centre entry is closed and the Choir comes round by the flanks. Only units are hurt.
import { combatDamage } from '../../../../../shared/combat-balance.js';
import { INVASION_RULES } from '../../../../../shared/invasion/rules.js';
import { AIR, FLUID_BLOCKS } from '../../../../../shared/world/blocks.js';
import sector from '../../../../../shared/world/longwatch/sectors/brueckenau.js';
import { hurtUnit } from '../support/blast.js';
import { NAV_CLASSES } from '../units/nav.js';

export const BRUECKENAU_RULES = Object.freeze({
  warnSeconds: 3,
  /** The charge waits this much longer at most for soldiers and hulls still on the span. */
  holdSeconds: 2.5,
  /** Deck left standing at either end: the abutments. */
  abutment: 4,
  /** Everything from here above the deck down to just over the water goes. */
  clearAbove: 8,
  maxEdits: 2600,
  editsPerTick: 360,
  /** Units beside the span: reach in metres and damage at its edge of the blast. */
  splash: Object.freeze({ reach: 7, damage: 700, air: 260 }),
  /** Share of their health that units too big to drown lose on the span. */
  wader: 0.12, boss: 0.08,
});
const RULES = BRUECKENAU_RULES;
const KEY = 'demolition';

const main = sector.bridges.find(b => b.id === 'brueckenau-center');
const water = sector.water(Math.floor((main.x0 + main.x1) / 2));
/** The cells that are blown, inclusive. */
export const SPAN = Object.freeze({
  x0: main.x0 + RULES.abutment, x1: main.x1 - RULES.abutment, z0: main.z0 - 1, z1: main.z1 + 1,
  y0: water + 1, y1: main.deckY + RULES.clearAbove, deckY: main.deckY,
});
const centre = { x: (SPAN.x0 + SPAN.x1 + 1) / 2, y: main.deckY + 1, z: (main.z0 + main.z1 + 1) / 2 };

const gap = b => Math.hypot(Math.max(SPAN.x0 - b.x, 0, b.x - SPAN.x1 - 1), Math.max(SPAN.z0 - b.z, 0, b.z - SPAN.z1 - 1));
const onSpan = b => gap(b) === 0 && b.y > water - 8 && b.y < SPAN.y1 + 4;
const solidCell = id => id !== AIR && !FLUID_BLOCKS?.has?.(id);

function peopleOnSpan(ctx) {
  if (ctx.soldiers().some(onSpan)) return true;
  for (const v of ctx.engine.vehicles?.vehicles?.values() ?? []) if (v.hp > 0 && onSpan(v)) return true;
  return false;
}

/** The voxels that go, deck first and from mid-river outward, so the cap can only spare scenery. */
function spanCells(world) {
  const out = [];
  for (let x = SPAN.x0; x <= SPAN.x1; x++) for (let z = SPAN.z0; z <= SPAN.z1; z++) {
    for (let y = SPAN.y1; y >= SPAN.y0; y--) {
      if (!solidCell(world.getBlock(x, y, z))) continue;
      const deck = y <= SPAN.deckY && y >= SPAN.deckY - 2;
      out.push([x, y, z, (deck ? 0 : 1000) + Math.abs(x + 0.5 - centre.x)]);
    }
  }
  out.sort((a, b) => a[3] - b[3]);
  if (out.length > RULES.maxEdits) out.length = RULES.maxEdits;
  return out;
}

/** Defences built on the span go with it (before the cells are read: removing restores the ground under them). */
function dropStructures(structures) {
  for (const s of structures?.list?.() ?? []) {
    if (s.cells?.some(([x, y, z]) => x >= SPAN.x0 && x <= SPAN.x1 && z >= SPAN.z0 && z <= SPAN.z1 && y >= SPAN.y0 && y <= SPAN.y1)) structures.remove(s.id);
  }
}

function hurtUnits(ctx) {
  let kills = 0;
  const unit = combatDamage(1) || 1, splash = RULES.splash;
  for (const u of ctx.units.list()) {
    if (!u.alive) continue;
    const d = gap(u) - u.def.radius;
    let amount;
    if (u.def.nav === 'air') {
      if (d > splash.reach || u.y > SPAN.y1 + 8) continue;
      amount = splash.air;
    } else if (onSpan(u)) {
      if (u.def.boss) amount = u.maxHp * RULES.boss / unit;
      else if (NAV_CLASSES[u.def.nav]?.wade) amount = u.maxHp * RULES.wader / unit;
      else {
        // Nothing that cannot wade comes off the span, whatever its armour or shield says.
        if (!hurtUnit(ctx, u, u.maxHp * 20 + 1000, null, KEY, { from: [centre.x, centre.y, centre.z] }) && u.alive) ctx.engine.killPlayer(u.body, null, KEY, false);
        if (!u.alive) kills++;
        continue;
      }
    } else {
      if (d >= splash.reach || Math.abs(u.y - centre.y) > 8) continue;
      amount = splash.damage * (1 - Math.max(0, d) / splash.reach);
    }
    if (hurtUnit(ctx, u, amount, null, KEY, { from: [centre.x, centre.y, centre.z] })) kills++;
  }
  return kills;
}

// The closed main road, per policy. The wrappers go in once and read the running cut,
// which dies with its match (Lines.reset makes a new `lines` array) or after its wave.
const CUTS = new WeakMap();

function activeCut(policy, wave) {
  const cut = CUTS.get(policy);
  return cut && cut.match === policy.lines.lines && wave <= cut.until ? cut : null;
}

function reroute(policy, plan) {
  const cut = plan && activeCut(policy, plan.wave);
  if (!cut || policy.lines.front !== cut.line) return plan;
  const flanks = ['north', 'south'].filter(side => policy.outposts?.sideOpen(cut.line, side) !== false);
  if (!flanks.length) return plan;
  for (const push of plan.pushes) {
    if (push.sides.includes('center')) push.sides = [...new Set(push.sides.flatMap(side => (side === 'center' ? flanks : [side])))];
  }
  return plan;
}

function closeMainRoad(ctx) {
  const { policy } = ctx, front = policy.lines.frontLine();
  if (!front || front.n <= ctx.line.n || !policy.outposts?.sideOpen || !policy.waves?._plan) return null;
  const sides = new Set((front.def.spawns ?? []).map(r => r.side));
  if (!sides.has('center') || !(sides.has('north') || sides.has('south'))) return null;
  if (!CUTS.has(policy)) {
    const outposts = policy.outposts, open = outposts.sideOpen.bind(outposts);
    outposts.sideOpen = (line, side) => {
      const cut = activeCut(policy, policy.waves.wave);
      // Never the last way in: with both flanks shut by other means the road stays open.
      if (cut && side === 'center' && line === cut.line && (open(line, 'north') || open(line, 'south'))) return false;
      return open(line, side);
    };
    const waves = policy.waves, plan = waves._plan.bind(waves);
    waves._plan = wave => reroute(policy, plan(wave));
  }
  const cut = { match: policy.lines.lines, line: front.n, until: policy.waves.wave + 1 };
  CUTS.set(policy, cut);
  // The running wave's later pushes, or the forecast already made for the next one.
  reroute(policy, policy.waves.plan);
  return cut;
}

function detonate(ctx) {
  const { engine, policy } = ctx, world = engine.world;
  dropStructures(policy.structures);
  const cells = spanCells(world);
  let kills = hurtUnits(ctx), next = 0;
  for (let i = 0; i < 5; i++) {
    const x = SPAN.x0 + 1 + (SPAN.x1 - SPAN.x0 - 2) * i / 4;
    ctx.after(i * 0.12, () => {
      ctx.fx('boom', Math.round(x * 10) / 10, SPAN.deckY + 1, centre.z + (i & 1 ? 4 : -4), 8, 'shell');
      ctx.fx('collapse', Math.round(x * 10) / 10, SPAN.deckY, centre.z, 6);
    });
  }
  ctx.every(() => {
    for (let n = 0; n < RULES.editsPerTick && next < cells.length; n++, next++) {
      const [x, y, z] = cells[next];
      if (!solidCell(world.getBlock(x, y, z))) continue;
      if (world.setBlock(x, y, z, AIR) !== false) engine.pushBlockDelta(x, y, z, AIR);
    }
    if (next < cells.length) return true;
    // Whoever walked on while the deck was coming apart goes down with it.
    for (const u of ctx.units.list()) {
      if (u.alive && u.def.nav !== 'air' && !u.def.boss && !NAV_CLASSES[u.def.nav]?.wade && onSpan(u)) {
        engine.killPlayer(u.body, null, KEY, false);
        if (!u.alive) kills++;
      }
    }
    policy.units.nav.markDirty();
    const cut = closeMainRoad(ctx);
    const took = kills ? `${kills} ${kills === 1 ? 'MACHINE' : 'MACHINES'} WENT WITH IT` : 'THE MAIN ROAD IS CUT';
    ctx.banner({ key: 'setpiece:3:down', title: 'MAIN BRIDGE DOWN', tone: 'own', ms: 5000, priority: 7,
      detail: cut && policy.waves.wave < INVASION_RULES.waves ? `${took} · NEXT WAVE COMES ROUND THE FLANKS` : took });
    if (cut) ctx.every(() => {
      const waves = policy.waves;
      if (waves.wave > cut.until || CUTS.get(policy) !== cut) return false;
      if (waves.phase !== 'assault' || waves.wave !== cut.until) return true;
      ctx.banner({ key: 'setpiece:3:flanks', title: 'THE LONG WAY ROUND', detail: 'MAIN ROAD CUT · THEY COME NORTH AND SOUTH', tone: 'own', ms: 5000, priority: 6 });
      return false;
    });
    return false;
  });
}

export const line = 3;

export function fire(ctx) {
  const world = ctx.engine?.world, post = ctx.line?.def?.post;
  // Only on Long Watch: line 3 is the river town and the deck is there.
  if (!post || Math.hypot(post.x - sector.line.post.x, post.z - sector.line.post.z) > 40) return;
  let deck = 0;
  for (let x = SPAN.x0; x <= SPAN.x1; x++) if (world && solidCell(world.getBlock(x, SPAN.deckY, Math.floor(centre.z)))) deck++;
  if (!deck) return;
  const ms = RULES.warnSeconds * 1000;
  ctx.banner({ key: 'setpiece:3:armed', title: 'BRIDGE CHARGE ARMED', detail: `MAIN BRIDGE BLOWS IN ${RULES.warnSeconds} SECONDS`,
    tone: 'warn', ms, x: centre.x, z: centre.z, stripes: true, priority: 8 });
  for (const t of [0.15, 0.5, 0.85]) {
    ctx.fx('telegraph', Math.round(SPAN.x0 + (SPAN.x1 - SPAN.x0) * t), centre.y, centre.z, 8, ms, 'shell');
  }
  ctx.after(RULES.warnSeconds, () => {
    let held = 0;
    ctx.every(dt => {
      if (held < RULES.holdSeconds && peopleOnSpan(ctx)) { held += dt; return true; }
      detonate(ctx);
      return false;
    });
  });
}

export default { line, fire };
