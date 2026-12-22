// Distinct voxel indices in first-write order, cleared on rematch. Membership
// and insertion order grow in small pages so a flood doesn't rehash thousands
// of earlier edits. The engine only records in-bounds indices (below 2^27).
const PAGE_BITS = 12;  // 4096 voxel indices per bitmap, 128 uint32 words
const ORDER_BITS = 10; // 1024 entries per append page
const ORDER_MASK = (1 << ORDER_BITS) - 1;
const WORDS = 1 << (PAGE_BITS - 5);

export class ChangedBlocks {
  constructor() {
    this.pages = new Map();
    this.order = [];
    this.size = 0;
  }

  has(index) {
    const page = this.pages.get(index >>> PAGE_BITS);
    return !!(page && (page[(index >>> 5) & (WORDS - 1)] & (1 << (index & 31))));
  }

  add(index) {
    const id = index >>> PAGE_BITS;
    let page = this.pages.get(id);
    if (!page) this.pages.set(id, page = new Uint32Array(WORDS));
    const word = (index >>> 5) & (WORDS - 1), bit = 1 << (index & 31);
    if (page[word] & bit) return this;
    page[word] |= bit;
    const cursor = this.size++;
    if ((cursor & ORDER_MASK) === 0) this.order.push(new Uint32Array(1 << ORDER_BITS));
    this.order[cursor >>> ORDER_BITS][cursor & ORDER_MASK] = index;
    return this;
  }

  clear() {
    this.size = 0;
    this.order.length = 0;
    this.pages.clear();
  }

  *valuesFrom(offset) {
    for (let i = offset; i < this.size; i++) yield this.order[i >>> ORDER_BITS][i & ORDER_MASK];
  }

  [Symbol.iterator]() { return this.valuesFrom(0); }
}

const PATCH_BITS = 3;  // 8 x 8 columns

/** The block revision of the last change in every patch of columns: who watches a small area sleeps through the rest. */
export class ChangeStamps {
  constructor(sx, sz) {
    this.w = (sx - 1 >> PATCH_BITS) + 1;
    this.d = (sz - 1 >> PATCH_BITS) + 1;
    this.stamps = new Float64Array(this.w * this.d);
  }

  note(x, z, revision) { this.stamps[(z >> PATCH_BITS) * this.w + (x >> PATCH_BITS)] = revision; }

  /** The newest revision of the patches within `reach` metres of (x, z), 0 when nothing changed there. */
  near(x, z, reach) {
    const i0 = Math.max(0, Math.floor(x - reach) >> PATCH_BITS), i1 = Math.min(this.w - 1, Math.floor(x + reach) >> PATCH_BITS);
    const j0 = Math.max(0, Math.floor(z - reach) >> PATCH_BITS), j1 = Math.min(this.d - 1, Math.floor(z + reach) >> PATCH_BITS);
    let newest = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0, at = j * this.w + i0; i <= i1; i++, at++) if (this.stamps[at] > newest) newest = this.stamps[at];
    return newest;
  }
}
