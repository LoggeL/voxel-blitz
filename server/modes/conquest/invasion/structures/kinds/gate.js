// GATE: two pillars and a 5 m door. The door opens while a defender or a friendly
// hull is at it and no Choir unit is close; units always have to break the gate.
import { noise, rubbleHeap, voxelKind, wallLook } from './_voxel.js';
import { BUILD_FACINGS } from '../../../../../../shared/invasion/build.js';
import { AIR, RUST } from '../../../../../../shared/world/blocks.js';

const CHECK_MS = 120;
const HOLD_MS = 900;
/** Zones around the door, in metres [across, depth]. */
const SOLDIER_ZONE = [4, 5];
const HULL_ZONE = [6, 10];
const THREAT_ZONE = [6, 9];

function scan(s, ctx) {
  const { across: [ax, az], along: [lx, lz] } = BUILD_FACINGS[s.facing];
  const cx = s.x + 0.5, cz = s.z + 0.5;
  const inZone = (b, [across, depth]) => {
    const dx = b.x - cx, dz = b.z - cz;
    return Math.abs(dx * ax + dz * az) <= across && Math.abs(dx * lx + dz * lz) <= depth && Math.abs(b.y - s.y) < 6;
  };
  let friend = false, threat = false;
  for (const u of ctx.units.units.values()) {
    if (u.alive && !u.def.static && u.def.nav !== 'air' && inZone(u, THREAT_ZONE)) { threat = true; break; }
  }
  for (const p of ctx.engine.entities.values()) {
    if (friend) break;
    friend = p.state === 'alive' && !p.vehicleId && ctx.policy.teamFor(p) === 'alpha' && inZone(p, SOLDIER_ZONE);
  }
  for (const v of ctx.engine.vehicles?.vehicles?.values?.() ?? []) {
    if (friend) break;
    if (!(v.hp > 0) || v.team !== 'alpha') continue;
    if (!v.occupantId && !Object.values(v.seatOccupants ?? {}).some(id => id != null)) continue;
    friend = inZone(v, HULL_ZONE);
  }
  return { friend, threat };
}

/**
 * The wall look, except for a ruined door: there is no lintel over it, so the hole is a window
 * one cell high and a broken top corner elsewhere. A taller hole would let units walk through.
 */
function look(s, i, stage) {
  const p = s.parts[i];
  if (!p.door || stage !== 2) return wallLook(s, i, stage);
  const hole = 1 + Math.floor(noise(s.x, s.y + 7, s.z) * 4);
  if (p.level === 1 && (p.a === hole || p.a === hole + 1)) return AIR;
  if (p.level === 2 && p.a === (hole < 3 ? 5 : 1)) return AIR;
  return RUST;
}

function setOpen(s, ctx, open) {
  ctx.system.scan(s);
  s.data.open = open;
  ctx.system.sync(s);
  ctx.system.revision++;
}

export default voxelKind('gate', {
  look,
  collapse: rubbleHeap,
  tick(s, _dt, ctx) {
    const d = s.data, now = ctx.engine.now;
    if (s.building || now < (d.checkAt ?? 0)) return;
    d.checkAt = now + CHECK_MS;
    // OPEN HOUSE (extras/encore): it stands open for everybody, and the Choir knows the way in.
    if (ctx.policy.terms?.openGates || d.gargoyle) {
      if (!d.open) setOpen(s, ctx, true);
      if (!d.passage) { d.passage = true; ctx.system.openPassage(s); }
      return;
    }
    if (d.passage) {
      d.passage = false;
      ctx.system.closePassage(s);
    }
    const { friend, threat } = scan(s, ctx);
    if (friend && !threat) {
      d.closeAt = now + HOLD_MS;
      if (!d.open) setOpen(s, ctx, true);
    } else if (d.open && (threat || now >= (d.closeAt ?? 0))) {
      // Never close on somebody standing in the doorway. With the Choir at the gate it shuts
      // around them: sync() leaves their own cells open and fills them once they step away.
      const blocked = !threat && s.parts.some((p, i) => p.door && ctx.system.bodyIn(...s.cells[i]));
      if (!blocked) setOpen(s, ctx, false);
    }
  },
});
