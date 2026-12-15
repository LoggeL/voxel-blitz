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
