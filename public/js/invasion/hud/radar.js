/**
 * The Iron Choir on the minimap and the full map (ui/conquest/). Pure, and light enough for the Conquest HUD to
 * import: what the client was sent about each unit, at the place it is drawn.
 *   light, medium  a small dot       flyers  a hollow triangle
 *   heavy          a diamond         bosses  a ringed diamond, pinned to the minimap's rim when out of range
 * Fabricators of the front line are squares on the rim's bearing too: orange while they stand, an empty grey frame
 * once they are wrecks.
 * An ascended unit wears a pale rim, the leader of a band a halo.
 */
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { UNIT_STATE, isAscended } from '../../../../shared/invasion/wire.js';
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';

const RED = '#ff4b4b', DARK = '#1a0606', ASCENDED = '#fff1c4', HALO = '#ffb13d', FORGE = '#ff8a2a', WRECK = '#b9b2a8';
export const RADAR_RANKS = Object.freeze(['wreck', 'forge', 'light', 'medium', 'heavy', 'boss']);

/** 'light' | 'medium' | 'heavy' | 'boss' of a unit definition; minibosses and boss-bar ships count as bosses. */
export function radarRank(def) {
  if (def.boss || def.bar || def.id === INVASION_RULES.director.miniboss) return 'boss';
  return def.cost >= INVASION_RULES.director.heavyCost ? 'heavy' : def.armor === 'medium' ? 'medium' : 'light';
}

/** Contacts of the presented units and of `sites` ({ x, z, wreck }), weakest first so that heavies lie on top. `out` is reused. */
export function radarContacts(units, out = [], sites = null) {
  let n = 0;
  for (const site of sites ?? []) {
    const c = out[n++] ??= {};
    c.x = site.x; c.z = site.z;
    c.rank = site.wreck ? 'wreck' : 'forge';
    c.pinned = true;
    c.air = c.elite = c.leader = false;
  }
  for (const unit of units) {
    // A MIMIC that poses as a crate is not on the map either.
    if (!unit.present || unit.state === UNIT_STATE.DYING || isPosed(unit.def.id, unit.flags)) continue;
    const c = out[n++] ??= {};
    c.x = unit.x; c.z = unit.z;
    c.rank = radarRank(unit.def);
    c.pinned = c.rank === 'boss';
    c.air = unit.def.nav === 'air';
    c.elite = isAscended(unit);
    c.leader = (unit.flags & 1) === 1;
  }
  out.length = n;
  return out.sort((a, b) => RADAR_RANKS.indexOf(a.rank) - RADAR_RANKS.indexOf(b.rank));
}

const SIZE = Object.freeze({ wreck: 3, forge: 3.6, light: 2.1, medium: 2.7, heavy: 4.4, boss: 5.6 });

function trace(ctx, c, x, y, r) {
  if (c.air) { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.15, y + r * 0.85); ctx.lineTo(x - r * 1.15, y + r * 0.85); ctx.closePath(); }
  else if (c.rank === 'forge' || c.rank === 'wreck') { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath(); }
  else if (c.rank === 'light' || c.rank === 'medium') { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
  else { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
}

/**
 * `place(contact)` returns the canvas point, or null for a contact off the map. Everything of one look goes into
 * one path, so a full field costs a handful of draw calls.
 */
export function paintContacts(ctx, contacts, place, { scale = 1, nowMs = 0 } = {}) {
  if (!contacts?.length) return 0;
  const looks = new Map();
  let drawn = 0, halos = null;
  for (const c of contacts) {
    const at = place(c);
    if (!at) continue;
    drawn++;
    const key = `${c.rank}${c.air ? 'a' : ''}${c.elite ? 'e' : ''}`;
    let look = looks.get(key);
    if (!look) looks.set(key, look = { rank: c.rank, air: c.air, elite: c.elite, list: [] });
    look.list.push([c, at]);
    if (c.leader) (halos ??= []).push([at, (SIZE[c.rank] + 2.2) * scale]);
  }
  ctx.save();
  ctx.lineJoin = 'round';
  for (const { rank, air, elite, list } of looks.values()) {
    const r = SIZE[rank] * scale * (air ? 1.25 : 1);
    ctx.beginPath();
    for (const [c, at] of list) trace(ctx, c, at.x, at.y, r);
    ctx.strokeStyle = elite ? ASCENDED : DARK;
    ctx.lineWidth = (elite ? 2.2 : 1.8) * scale;
    ctx.stroke();
    ctx.fillStyle = air || rank === 'wreck' ? DARK : rank === 'forge' ? FORGE : RED;
    ctx.fill();
    if (rank === 'wreck') { ctx.strokeStyle = WRECK; ctx.lineWidth = 1.2 * scale; ctx.stroke(); }
    if (air) { ctx.strokeStyle = elite ? ASCENDED : RED; ctx.lineWidth = 1.3 * scale; ctx.stroke(); }
    if (rank !== 'boss') continue;
    ctx.beginPath();
    const ring = r + (2.5 + 1.5 * Math.sin(nowMs / 220)) * scale;
    for (const [, at] of list) { ctx.moveTo(at.x + ring, at.y); ctx.arc(at.x, at.y, ring, 0, Math.PI * 2); }
    ctx.strokeStyle = RED; ctx.lineWidth = 1.4 * scale; ctx.stroke();
  }
  if (halos) {
    ctx.beginPath();
    for (const [at, r] of halos) { ctx.moveTo(at.x + r, at.y); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); }
    ctx.strokeStyle = HALO; ctx.lineWidth = 1.2 * scale; ctx.stroke();
  }
  ctx.restore();
  return drawn;
}
