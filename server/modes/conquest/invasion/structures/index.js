// Defender structures of an Invasion match: placement, health in stages,
// cell ownership for hits and navigation, construction and collapse. What a kind
// looks like and does lives in structures/kinds/<kind>.js; sync() writes it into the world.
import { BUILD_CATALOG, BUILD_FACINGS, buildPrice, checkPlacement, evaluateWallMount, isGun, isWallKind, isWallMountSupport } from '../../../../../shared/invasion/build.js';
import { structureWorth, towerMod } from '../../../../../shared/invasion/tower-mods.js';
import { INVASION_RULES } from '../../../../../shared/invasion/rules.js';
import { AIR, COBBLE_WALL, RUST } from '../../../../../shared/world/blocks.js';
import { kindFor } from './kinds/index.js';
import { Upkeep } from './upkeep.js';
import { WRECK_FACTOR } from '../wreckers.js';

/** Health share at or below which a structure enters stage 1 (cracked) and 2 (ruined). */
export const STAGE_AT = Object.freeze([0.66, 0.33]);
export function stageFor(hp, maxHp) {
  if (!(hp > 0)) return 3;
  const share = hp / maxHp;
  return share > STAGE_AT[0] ? 0 : share > STAGE_AT[1] ? 1 : 2;
}

/** Health shares at which the masonry shows more wear, finer than the stages: 0 (whole) to 6. */
const WEAR_AT = Object.freeze([0.88, 0.66, 0.5, 0.33, 0.16]);
export function wearFor(hp, maxHp) {
  const share = hp / maxHp;
  let wear = 0;
  while (wear < WEAR_AT.length && share <= WEAR_AT[wear]) wear++;
  return wear;
}

/** A structure placed during an assault starts here and finishes over its def's buildMs. */
const BUILD_START = 0.25;
/** Every structure looks for voxels it lost this often (player explosives and collapses take cells too). */
const AUDIT_MS = 500;
/** Cells held back because somebody stood in them are retried this often. */
const RETRY_MS = 300;
const SNAPSHOT_MIN_MS = 200;
const SNAPSHOT_KEYFRAME_MS = 1000;

const cellKey = (x, y, z) => (x * 2048 + z) * 256 + y;
const columnKey = (x, z) => x * 2048 + z;

export class StructureSystem {
  constructor(policy) {
    this.policy = policy;
    this.engine = policy.engine;
    this.items = new Map();
    this.cells = new Map();
    this.columns = new Map();
    this.next = 1;
    this.version = 0;
    this.revision = 0;
    this.sent = -1;
    this.sentAt = -Infinity;
    /** Repairs that take time and the plans of what fell. */
    this.upkeep = new Upkeep(this);
    /** What kind modules get as their last argument. */
    this.ctx = {
      engine: this.engine, policy, system: this,
      get units() { return policy.units; },
      get api() { return policy.units.api; },
      /** Factor on the reach of every gun tower (the doctrine NIGHT SHIFT). */
      get sight() { return policy.terms?.sight ?? 1; },
      setBlock: (x, y, z, id) => this.setBlock(x, y, z, id),
      /** This block is loose rubble from now on. */
      rubble: (x, y, z) => policy.destruction?.debris.note(x, y, z),
      fx: (kind, ...args) => policy.fx.push([kind, ...args]),
    };
  }

  reset() {
    this.items.clear();
    this.cells.clear();
    this.columns.clear();
    this.upkeep.reset();
    this.version++;
    this.revision++;
  }

  list() { return [...this.items.values()]; }
  get(id) { return this.items.get(String(id)) ?? null; }
  atCell(x, y, z) { return this.items.get(this.cells.get(cellKey(x, y, z))) ?? null; }
  blockingAt(x, z) {
    if (!this.columns.size) return null;
    return this.columns.get(columnKey(Math.floor(x), Math.floor(z))) ?? null;
  }

  /** Is any structure within r of (x, z)? near() without the list: bots ask per scored unit. */
  anyNear(x, z, r) {
    for (const s of this.items.values()) {
      const b = s.bounds, dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  }

  near(x, z, r) {
    const out = [];
    for (const s of this.items.values()) {
      const b = s.bounds, dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      if (dx * dx + dz * dz <= r * r) out.push(s);
    }
    return out;
  }

  setBlock(x, y, z, id) {
    const world = this.engine.world;
    if (world.getBlock(x, y, z) === id) return false;
    // Authored: cells left unsupported by a stage change stay where they are.
    const sim = this.engine.structure;
    if (typeof sim?.authored === 'function') sim.authored(() => world.setBlock(x, y, z, id));
    else world.setBlock(x, y, z, id);
    this.engine.pushBlockDelta(x, y, z, id);
    return true;
  }

  /** Does a soldier (standing or revivable), a ground unit or a hull occupy voxel (x, y, z)? */
  bodyIn(x, y, z) {
    for (const p of this.engine.entities.values()) {
      if (p.state === 'alive' && !p.vehicleId && p.x > x - 0.35 && p.x < x + 1.35 && p.z > z - 0.35 && p.z < z + 1.35 && p.y < y + 1 && p.y + 1.8 > y) return true;
    }
    for (const p of this.policy.roles?.downedBodies?.() ?? []) {
      if (p.x > x - 0.35 && p.x < x + 1.35 && p.z > z - 0.35 && p.z < z + 1.35 && p.y < y + 1 && p.y + 1.8 > y) return true;
    }
    for (const u of this.policy.units.units.values()) {
      if (!u.alive || u.def.nav === 'air') continue;
      const r = Math.min(u.def.radius, 1.2) * 0.8;
      if (u.x > x - r && u.x < x + 1 + r && u.z > z - r && u.z < z + 1 + r && u.y < y + 1 && u.y + u.def.height > y) return true;
    }
    for (const v of this.engine.vehicles?.vehicles?.values?.() ?? []) {
      if (v.hp > 0 && Math.abs(v.x - x - 0.5) < 2.4 && Math.abs(v.z - z - 0.5) < 2.4 && v.y < y + 1 && v.y + 3 > y) return true;
    }
    return false;
  }

  /** The block owned cell `i` of `s` should show right now. */
  _target(s, i) {
    if (s.stage < 3) {
      if (i >= s.placed || s.gone.has(i)) return AIR;
      if (s.data.open && s.parts[i].door) return AIR;
    }
    const id = s.module.look ? s.module.look(s, i, s.stage) : s.parts[i].block;
    // Keep parapet blocks directly under a live mounted turret solid at Stage 1 & 2 (cracked/rusted, never air until Stage-3 collapse).
    if (id === AIR && (s.stage === 1 || s.stage === 2) && isWallMountSupport(s.kind)) {
      const p = s.parts[i], [x, y, z] = s.cells[i];
      if (p.b === 0 && p.level === s.def.size[1] - 1 && this.atCell(x, y + 1, z)?.wallMount) {
        return s.kind === 'steelwall' ? RUST : COBBLE_WALL;
      }
    }
    return id;
  }

  /** Write the current look of `s` into the world. Cells with a body in them wait for a later call. */
  sync(s) {
    if (s.def.block === null) return;
    const world = this.engine.world;
    let pending = false;
    for (let i = 0; i < s.cells.length; i++) {
      const [x, y, z] = s.cells[i], want = this._target(s, i), cur = world.getBlock(x, y, z);
      if (cur !== want) {
        if (want !== AIR && cur === AIR && this.bodyIn(x, y, z)) { pending = true; s.solid[i] = 0; continue; }
        this.setBlock(x, y, z, want);
      }
      s.solid[i] = want !== AIR ? 1 : 0;
    }
    s.pending = pending;
  }

  /** Take the world as it stands for the baseline of scan(): kinds may write their own voxels. */
  observe(s) {
    if (s.def.block === null) return;
    const world = this.engine.world;
    for (let i = 0; i < s.cells.length; i++) s.solid[i] = world.getBlock(...s.cells[i]) !== AIR ? 1 : 0;
  }

  /** Note cells that something else took since the last look; they stay gone until a full repair. */
  scan(s) {
    if (s.def.block === null) return;
    const world = this.engine.world;
    for (let i = 0; i < s.cells.length; i++) {
      if (!s.solid[i]) continue;
      const [x, y, z] = s.cells[i];
      if (world.getBlock(x, y, z) === AIR) { s.solid[i] = 0; s.gone.add(i); s.lost++; }
    }
  }

  _bodies() {
    const out = [];
    for (const p of this.engine.entities.values()) if (p.state === 'alive') out.push({ x: p.x, y: p.y, z: p.z });
    for (const u of this.policy.units.units.values()) if (u.def.nav !== 'air') out.push({ x: u.x, y: u.y, z: u.z });
    for (const b of this.policy.roles?.downedBodies?.() ?? []) out.push({ x: b.x, y: b.y, z: b.z });
    return out;
  }

  /** Return the id of a load-bearing wall top at (x, y, z) able to support a mounted turret, or null. */
  _wallSupportAt(x, y, z, { allowRuined = false, excludeId = null } = {}) {
    const s = this.atCell(x, y, z);
    if (!s || s.id === excludeId || !isWallMountSupport(s.kind) || s.building || s.stage >= 3) return null;
    if (y !== s.y + s.def.size[1] - 1) return null;
    const idx = s.cells.findIndex(c => c[0] === x && c[1] === y && c[2] === z);
    if (idx < 0 || s.parts[idx].b !== 0 || s.parts[idx].door) return null;
    if (this.engine.solidAt(x, y, z)) return s.id;
    if (allowRuined && s.stage === 2 && !s.gone.has(idx) && this.engine.solidAt(x, y - 1, z)) return s.id;
    return null;
  }

  /** Is (x, y, z) occupied solely by an existing wall's rear buttress (b < 0)? */
  _buttressAt(x, y, z) {
    const s = this.atCell(x, y, z);
    if (!s || !isWallKind(s.kind)) return false;
    const idx = s.cells.findIndex(c => c[0] === x && c[1] === y && c[2] === z);
    return idx >= 0 && s.parts[idx].b < 0;
  }

  /** Cleanly trim rear buttress columns of adjacent walls that yield to a newly joining wall's main body. */
  _trimButtressesFor(cells) {
    const victims = new Map();
    for (const [x, y, z] of cells) {
      const s = this.atCell(x, y, z);
      if (!s || !isWallKind(s.kind)) continue;
      const idx = s.cells.findIndex(c => c[0] === x && c[1] === y && c[2] === z);
      if (idx < 0 || s.parts[idx].b >= 0) continue;
      let cols = victims.get(s);
      if (!cols) victims.set(s, cols = new Set());
      cols.add(columnKey(x, z));
    }
    if (!victims.size) return;
    for (const [s, cols] of victims) {
      const nextCells = [], nextParts = [], nextSolid = [], nextGone = new Set();
      for (let i = 0; i < s.cells.length; i++) {
        const c = s.cells[i], p = s.parts[i], col = columnKey(c[0], c[2]);
        if (p.b < 0 && cols.has(col)) {
          this.cells.delete(cellKey(c[0], c[1], c[2]));
          this.setBlock(c[0], c[1], c[2], AIR);
          if (this.columns.get(col) === s) this.columns.delete(col);
          if (s.building && p.level < 0) s.building.foundation = Math.max(0, s.building.foundation - 1);
          continue;
        }
        const ni = nextCells.length;
        nextCells.push(c);
        nextParts.push(p);
        nextSolid.push(s.solid[i]);
        if (s.gone.has(i)) nextGone.add(ni);
      }
      s.cells = nextCells;
      s.parts = nextParts;
      s.solid = Uint8Array.from(nextSolid);
      s.gone = nextGone;
      if (s.cells.length) {
        const xs = s.cells.map(c => c[0]), zs = s.cells.map(c => c[2]);
        s.bounds = { x0: Math.min(...xs), x1: Math.max(...xs) + 1, z0: Math.min(...zs), z1: Math.max(...zs) + 1 };
      }
    }
    this.version++;
    this.revision++;
  }

  /** Does wall-mounted structure `s` still have valid wall support underneath it (ignoring `excludeId` if given)? */
  _hasWallSupport(s, excludeId = null) {
    if (!s?.wallMount) return true;
    const bottom = [];
    for (let i = 0; i < s.cells.length; i++) {
      if (s.parts[i].level === 0) bottom.push({ x: s.cells[i][0], y: s.cells[i][1], z: s.cells[i][2] });
    }
    const mount = evaluateWallMount(
      s.kind, bottom,
      (x, y, z) => this._wallSupportAt(x, y, z, { allowRuined: true, excludeId }),
      (x, y, z) => this.engine.solidAt(x, y, z) && !this.atCell(x, y, z),
    );
    if (excludeId === null && mount.ok) s.supports = new Set(mount.supports);
    return mount.ok;
  }

  /** Live wall-mounted turrets that would lose support if `wall` were removed. */
  dependentsLosingSupport(wall) {
    if (!wall || !isWallMountSupport(wall.kind)) return [];
    const out = [];
    for (const s of this.items.values()) {
      if (s.wallMount && !this._hasWallSupport(s, wall.id)) out.push(s);
    }
    return out;
  }

  /** Collapse any wall-mounted turrets left without valid support after a supporting wall fell or was carved/removed. */
  collapseUnsupportedMounts(source = null) { this._collapseUnsupportedMounts(source); }

  _collapseUnsupportedMounts(source = null) {
    const doomed = [];
    for (const s of this.items.values()) {
      if (s.wallMount && !this._hasWallSupport(s)) doomed.push(s);
    }
    for (const dep of doomed) {
      if (this.items.has(dep.id)) this._collapse(dep, source);
    }
  }

  /**
   * Put a structure of `kind` with its anchor cell at `cell` {x, y, z}.
   * opts: { free } skips the price and the build zone (map presets, tests);
   * { instant } skips the build time of an assault; { standard } marks free standard issue, which sells for nothing.
   */
  place(kind, cell, facing, by = null, { free = false, instant = false, standard = false } = {}) {
    const def = Object.hasOwn(BUILD_CATALOG, kind) ? BUILD_CATALOG[kind] : null, line = this.policy.lines.frontLine();
    if (!def || !line) return { ok: false, reason: 'kind', structure: null };
    // The deploy points of every line stay free to respawn on.
    const reserved = free ? [] : this.policy.lines.lines.flatMap(l => l.def.deploy ?? []);
    const zones = free ? [{ x0: -Infinity, z0: -Infinity, x1: Infinity, z1: Infinity }] : [line.def.buildZone].filter(Boolean);
    const terms = this.policy.terms, price = buildPrice(kind, terms, cell.z, line.def.post?.z ?? null);
    const check = checkPlacement(kind, cell, facing, {
      block: (x, y, z) => this.engine.world.getBlock(x, y, z),
      solid: (x, y, z) => this.engine.solidAt(x, y, z),
      zones, occupied: (x, y, z) => this.cells.has(cellKey(x, y, z)),
      wallSupport: (x, y, z) => this._wallSupportAt(x, y, z),
      buttress: (x, y, z) => this._buttressAt(x, y, z),
      bodies: this._bodies(), reserved, entries: free ? [] : line.def.spawns,
      ...(free ? {} : { supply: this.policy.economy.supply, price, count: k => this.countOn(k, line.n),
        ...(terms?.towers ? { towers: { left: terms.towers - this.gunsOn(line.n) } } : {}) }),
    });
    if (!check.ok) return { ok: false, reason: check.reason, structure: null };
    // Hulls too: turret and crate build hooks write their voxels at once, past sync().
    if (!free && def.block !== null && check.cells.some(([x, y, z]) => this.bodyIn(x, y, z))) return { ok: false, reason: 'body', structure: null };
    if (!free && !this.policy.economy.spend(price)) return { ok: false, reason: 'supply', structure: null };
    if (def.run === 'wall') this._trimButtressesFor(check.cells);
    const now = this.engine.now, building = !instant && this.policy.waves.phase === 'assault';
    const xs = check.cells.map(c => c[0]), zs = check.cells.map(c => c[2]);
    const foundation = check.parts.filter(p => p.level < 0).length;
    const s = {
      id: `s${this.next++}`, kind, line: line.n, x: cell.x, y: cell.y, z: cell.z, facing,
      hp: building ? Math.ceil(def.hp * BUILD_START) : def.hp, maxHp: def.hp, stage: 0,
      cells: check.cells, parts: check.parts, def, data: {}, by: by ? String(by.id ?? by) : null,
      bounds: { x0: Math.min(...xs), x1: Math.max(...xs) + 1, z0: Math.min(...zs), z1: Math.max(...zs) + 1 },
      wallMount: !!check.wallMount,
      supports: check.supports ? new Set(check.supports) : null,
      // While building, only the first `placed` cells (bottom up) stand; stages start counting once it is finished.
      building: building ? { from: now, until: now + (def.buildMs ?? 4000) * (terms?.price?.[kind] < 1 ? terms.buildPace ?? 1 : 1), foundation } : null,
      placed: building ? foundation : Infinity,
      solid: new Uint8Array(check.cells.length), gone: new Set(), lost: 0, pending: false, retryAt: 0,
      // Share of the catalog's price that was paid: repairs and refunds go by it.
      rate: free ? 1 : price / def.cost,
      wear: 0, hurtAt: -Infinity, standard,
      auditAt: now + AUDIT_MS + (this.next % 8) * 40, module: kindFor(kind),
    };
    this.items.set(s.id, s);
    this.upkeep.onPlaced(s.cells);
    for (const [x, y, z] of s.cells) this.cells.set(cellKey(x, y, z), s.id);
    if (def.blocksNav && !s.wallMount) {
      // A floor laid under the way through a frame is walked over. Wall-mounted turrets sit overhead and leave ground blocking to the wall.
      s.cells.forEach(([x, , z], i) => { if (!s.parts[i].floor) this.columns.set(columnKey(x, z), s); });
      this.version++;
    }
    s.module.build?.(s, this.ctx);
    if (building) this.sync(s);
    else this.observe(s);
    this.revision++;
    return { ok: true, reason: null, structure: s };
  }

  /** Is unit `u` still on the ground it entered the front line at? Guns with a long reach leave it alone there. */
  arriving(u) {
    const rects = this.policy.lines.frontLine()?.def.spawns;
    return !!rects?.some(r => u.x >= r.x - 2 && u.x <= r.x + r.w + 2 && u.z >= r.z - 2 && u.z <= r.z + r.d + 2);
  }

  /** Standing structures of `kind` on line `n` that count toward its cap: standard issue does not. */
  countOn(kind, n) {
    let count = 0;
    for (const s of this.items.values()) if (s.kind === kind && s.line === n && !s.standard) count++;
    return count;
  }

  /** Gun towers on line `n`, without standard issue. */
  gunsOn(n) {
    let count = 0;
    for (const s of this.items.values()) if (s.line === n && !s.standard && isGun(s.kind)) count++;
    return count;
  }

  /** The door of `s` is no obstacle any more: the Choir walks through it instead of breaking it down. */
  openPassage(s) {
    let changed = false;
    s.parts.forEach((p, i) => {
      const key = columnKey(s.cells[i][0], s.cells[i][2]);
      if (p.door && this.columns.get(key) === s) { this.columns.delete(key); changed = true; }
    });
    if (changed) this.version++;
  }

  closePassage(s) {
    if (s.stage >= 3 || !this.items.has(s.id)) return;
    s.parts.forEach((p, i) => {
      const key = columnKey(s.cells[i][0], s.cells[i][2]);
      if (p.door && !this.columns.has(key)) this.columns.set(key, s);
    });
    this.version++;
  }

  _setStage(s, stage) {
    if (stage === s.stage) return;
    this.scan(s);
    s.stage = stage;
    s.module.stage?.(s, stage, this.ctx);
    this.observe(s);
    this.policy.fx.push(['wall', s.id, stage, s.x, s.y, s.z]);
    this.revision++;
  }

  /** The masonry breaks where it is hit first: the column across `s` nearest to `at` {x, z}. */
  _holeAt(s, at) {
    if (!at || !Number.isFinite(at.x) || s.data.hole !== undefined || s.def.size[0] < 3) return;
    const [ax, az] = BUILD_FACINGS[s.facing].across, w = s.def.size[0];
    const a = Math.floor((at.x - s.x) * ax + (at.z - s.z) * az + (ax + az < 0 ? 1 : 0)) + Math.floor(w / 2);
    s.data.hole = Math.max(0, Math.min(w - 2, a));
  }

  /** Between two stages the masonry goes on crumbling. */
  _setWear(s) {
    const wear = wearFor(s.hp, s.maxHp);
    if (wear === s.wear) return;
    this.scan(s);
    s.wear = wear;
    if (s.module.look && s.stage < 3) {
      this.sync(s);
      this.observe(s);
      if (s.def.breach) this.policy.fx.push(['wear', s.id, wear, s.x, s.y, s.z, s.data.hole ?? 1]);
    }
  }

  /** Take `amount` health off a structure. `source`: a unit, a player or null; `at` {x, z}: where it was hit. Returns the damage dealt. */
  damage(id, amount, source = null, at = source) {
    const s = this.get(id);
    if (!s || !(amount > 0)) return 0;
    amount *= this.policy.enemyDamageScale?.(source) ?? 1;
    if (source?.data?.wreck?.id === s.id) amount *= WRECK_FACTOR;
    const before = s.hp;
    s.hp = Math.max(0, s.hp - amount);
    s.hurtAt = this.engine.now;
    this._holeAt(s, at);
    // Health alone rides the 1 Hz keyframe; stage changes and collapses bump the revision themselves.
    if (s.hp <= 0) this._collapse(s, source);
    else if (!s.building) { this._setStage(s, stageFor(s.hp, s.maxHp)); this._setWear(s); }
    return before - s.hp;
  }

  /** Splash from an explosion at (x, y, z): full damage at the point, 40 % at the rim. */
  blast(x, y, z, radius, amount, source = null) {
    const reach = Math.max(radius, 0.5);
    for (const s of this.near(x, z, reach)) {
      let best = Infinity;
      for (const [cx, cy, cz] of s.cells) {
        const dx = Math.max(cx - x, 0, x - cx - 1), dy = Math.max(cy - y, 0, y - cy - 1), dz = Math.max(cz - z, 0, z - cz - 1);
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      const d = Math.sqrt(best);
      if (d <= reach) this.damage(s.id, amount * (1 - 0.6 * d / reach), source, { x, z });
    }
  }

  /** Restore up to `amount` health; full health also puts every lost voxel back. Returns the health restored. */
  repair(id, amount, _by = null) {
    const s = this.get(id);
    if (!s || !(amount > 0) || !this._settle(s)) return 0;
    const before = s.hp;
    s.hp = Math.min(s.maxHp, s.hp + amount);
    const mended = s.hp >= s.maxHp && s.gone.size > 0;
    if (s.hp >= s.maxHp) { s.gone.clear(); s.lost = 0; delete s.data.hole; }
    if (s.hp !== before || mended) {
      this.revision++;
      s.module.repair?.(s, this.ctx);
      const stage = s.building ? s.stage : stageFor(s.hp, s.maxHp);
      if (stage !== s.stage) this._setStage(s, stage);
      else if (mended) { s.wear = wearFor(s.hp, s.maxHp); this.sync(s); this.policy.fx.push(['wall', s.id, stage, s.x, s.y, s.z]); }
    }
    if (!s.building && this.items.has(s.id)) this._setWear(s);
    return s.hp - before;
  }

  /**
   * Turn the voxels `s` lost since the last look into damage. The audit does this every AUDIT_MS;
   * prices and repairs do it first, or the window pays for voxels that are already gone.
   * False when that brought `s` down.
   */
  _settle(s) {
    this.scan(s);
    if (s.lost > 0) {
      const lost = s.lost;
      s.lost = 0;
      // A kind of very few voxels sets `lossCells`: one stray hole costs 1/lossCells, only the last voxel brings it down.
      const min = s.module.lossCells ?? 0;
      const share = min && s.gone.size >= s.cells.length ? 1 : lost / Math.max(s.cells.length, min);
      this.damage(s.id, s.maxHp * share, null);
    }
    return this.items.has(s.id);
  }

  /** Has `s` lost the ground (or supporting wall) under it? True when almost none of its columns still stands on anything. */
  _floating(s) {
    if (!s.def.blocksNav || s.building) return false;
    if (s.wallMount) return !this._hasWallSupport(s);
    const feet = new Map();
    for (const [x, y, z] of s.cells) {
      const key = columnKey(x, z), at = feet.get(key);
      if (!at || y < at[1]) feet.set(key, [x, y, z]);
    }
    let held = 0;
    for (const [x, y, z] of feet.values()) if (this.engine.solidAt(x, y - 1, z) || this.engine.solidAt(x, y - 2, z)) held++;
    return held * 4 < feet.size;
  }

  /** Price of restoring `s` to full health. */
  repairCost(s) {
    if (!this._settle(s)) return 0;
    return Math.max(s.gone.size ? 1 : 0, Math.ceil(s.def.cost * s.rate * INVASION_RULES.repairCostScale * (1 - s.hp / s.maxHp)));
  }

  refundFor(s) {
    if (!this._settle(s)) return 0;
    // Standard issue (fieldworks.js) was never paid for.
    return s.standard ? 0 : Math.floor((structureWorth(s.kind, s.data.mod) + s.def.cost * (s.rate - 1)) * INVASION_RULES.sellRefund * (s.hp / s.maxHp));
  }

  /** Mount field module `slot` (1 or 2, shared/invasion/tower-mods.js) on a finished gun. It replaces the other one. */
  mount(s, slot) {
    const mod = towerMod(s.kind, slot);
    if (!mod) return { ok: false, reason: 'module' };
    if (s.building) return { ok: false, reason: 'building' };
    if (s.data.mod === slot) return { ok: false, reason: 'fitted' };
    if (!this.policy.economy.spend(mod.cost)) return { ok: false, reason: 'supply' };
    s.data.mod = slot;
    s.data.modGift = false;
    this.policy.fx.push(['tower_mod', s.id, slot]);
    this.revision++;
    return { ok: true, reason: null };
  }

  _unindex(s) {
    this.items.delete(s.id);
    for (const [x, y, z] of s.cells) this.cells.delete(cellKey(x, y, z));
    if (s.def.blocksNav && !s.wallMount) {
      for (const [x, , z] of s.cells) {
        const key = columnKey(x, z);
        if (this.columns.get(key) !== s) continue;
        this.columns.delete(key);
        // Another blocking structure in this column (below or above) keeps blocking it.
        for (const o of this.items.values()) {
          const b = o.bounds;
          if (o.def.blocksNav && !o.wallMount && x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1 && o.cells.some((c, i) => c[0] === x && c[2] === z && !o.parts[i].floor)) { this.columns.set(key, o); break; }
        }
      }
      this.version++;
    }
    this.revision++;
  }

  /** Take a structure out of the match, voxels and all (selling, resets). */
  remove(id) {
    const s = this.get(id);
    if (!s) return false;
    this._unindex(s);
    s.module.remove?.(s, this.ctx);
    if (isWallMountSupport(s.kind)) this._collapseUnsupportedMounts(null);
    return true;
  }

  _collapse(s, source) {
    s.hp = 0;
    s.stage = 3;
    this._unindex(s);
    this.upkeep.remember(s);
    // It falls onto whoever stands there before the rubble is laid out.
    this.policy.destruction?.wallFall(s, source);
    s.module.stage?.(s, 3, this.ctx);
    // A collapsed wall-mounted turret clears cleanly to air so no floating plinth blocks remain.
    if (s.wallMount) for (const [x, y, z] of s.cells) this.setBlock(x, y, z, AIR);
    this.policy.fx.push(['wall', s.id, 3, s.x, s.y, s.z]);
    if (s.def.breach) this.policy.fx.push(['breach', s.line, this._side(s), s.x, s.y, s.z]);
    this.policy.onStructureLost?.(s, source);
    if (isWallMountSupport(s.kind)) this._collapseUnsupportedMounts(source);
  }

  _side(s) {
    const zone = this.policy.lines.get(s.line)?.def.buildZone;
    if (!zone) return 'center';
    const t = (s.z - zone.z0) / Math.max(1, zone.z1 - zone.z0);
    return t < 1 / 3 ? 'north' : t > 2 / 3 ? 'south' : 'center';
  }

  tick(dt) {
    const now = this.engine.now;
    this.upkeep.tick(dt);
    for (const s of this.items.values()) {
      if (s.building) {
        const b = s.building;
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * (1 - BUILD_START) * dt * 1000 / (b.until - b.from));
        if (now >= b.until) {
          this.revision++;
          s.building = null;
          s.placed = Infinity;
          this.scan(s);
          this.sync(s);
          this._setStage(s, stageFor(s.hp, s.maxHp));
        } else {
          const placed = b.foundation + Math.floor((s.cells.length - b.foundation) * (now - b.from) / (b.until - b.from));
          if (placed > s.placed) { s.placed = placed; this.scan(s); this.sync(s); }
        }
      }
      if (s.pending && now >= s.retryAt) {
        s.retryAt = now + RETRY_MS;
        this.scan(s);
        this.sync(s);
      }
      if (s.def.block !== null && now >= s.auditAt) {
        s.auditAt = now + AUDIT_MS;
        if (!this._settle(s)) continue;
        if (this._floating(s)) { this.damage(s.id, s.hp + s.maxHp * 100, null); continue; }
      }
      s.module.tick?.(s, dt, this.ctx);
    }
  }

  /** Compact rows: [id, kind, line, x, y, z, facing, hp, maxHp, stage, buildUntil (server ms, 0: finished), open,
   *  mend (0 no, 1 being repaired, 2 repair stopped by fire), field module (0 none, 1, 2), standard issue (0, 1)]. */
  snapshot() {
    const rows = [];
    for (const s of this.items.values()) {
      rows.push([s.id, s.kind, s.line, s.x, s.y, s.z, s.facing, Math.ceil(s.hp), s.maxHp, s.stage, s.building ? Math.round(s.building.until) : 0, s.data.open ? 1 : 0, this.upkeep.stateOf(s), s.data.mod ?? 0, s.standard ? 1 : 0]);
    }
    return rows;
  }

  /** The rows on a change (throttled) or keyframe tick, else null: the field stays off the other ticks. */
  wireRows(now) {
    const changed = this.revision !== this.sent;
    // Somebody who just arrived does not wait for the keyframe.
    const humans = this.policy.humanIds?.().join(',') ?? '';
    if (humans === this.sentTo && now - this.sentAt < (changed ? SNAPSHOT_MIN_MS : SNAPSHOT_KEYFRAME_MS)) return null;
    this.sentTo = humans;
    this.sent = this.revision;
    this.sentAt = now;
    return this.snapshot();
  }
}
