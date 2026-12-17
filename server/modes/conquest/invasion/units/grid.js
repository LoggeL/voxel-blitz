/** Units wider than this are kept in a list of their own, so one boss does not widen every query. */
const BIG_RADIUS = 2.2;

/** Uniform spatial hash over the xz plane for unit queries; the unit system rebuilds it every step. */
export class SpatialGrid {
  constructor(cell = 8) {
    this.cell = cell;
    this.cells = new Map();
    this.big = [];
    this.maxRadius = 0;
  }

  clear() {
    // Cells nobody stood in since the last rebuild are dropped: a match crosses the whole map.
    for (const [key, list] of this.cells) {
      if (list.length) list.length = 0;
      else this.cells.delete(key);
    }
    this.big.length = 0;
    this.maxRadius = 0;
  }

  insert(u) {
    if (u.def.radius > BIG_RADIUS) { this.big.push(u); return; }
    const key = this._key(Math.floor(u.x / this.cell), Math.floor(u.z / this.cell));
    let list = this.cells.get(key);
    if (!list) this.cells.set(key, list = []);
    list.push(u);
    if (u.def.radius > this.maxRadius) this.maxRadius = u.def.radius;
  }

  _key(cx, cz) { return (cx + 512) * 4096 + cz + 512; }

  /** Units whose body circle overlaps the circle (x, z, r), appended to `out`. */
  query(x, z, r, out = []) {
    const reach = r + this.maxRadius, c = this.cell;
    const x1 = Math.floor((x + reach) / c), z1 = Math.floor((z + reach) / c);
    for (let cx = Math.floor((x - reach) / c); cx <= x1; cx++) {
      for (let cz = Math.floor((z - reach) / c); cz <= z1; cz++) {
        const list = this.cells.get(this._key(cx, cz));
        if (!list) continue;
        for (const u of list) {
          if (!u.alive) continue;
          const d = r + u.def.radius, dx = u.x - x, dz = u.z - z;
          if (dx * dx + dz * dz <= d * d) out.push(u);
        }
      }
    }
    for (const u of this.big) {
      if (!u.alive) continue;
      const d = r + u.def.radius, dx = u.x - x, dz = u.z - z;
      if (dx * dx + dz * dz <= d * d) out.push(u);
    }
    return out;
  }
}
