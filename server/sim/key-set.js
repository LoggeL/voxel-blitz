/**
 * A set of non-negative integers (packed cells) for floods: clearing it costs nothing and keeps its memory, and
 * adding is several times cheaper than in a Set. `list[0 .. size - 1]` holds the keys in insertion order.
 */
export class KeySet {
  constructor(bits = 10) {
    this.size = 0;
    this.serial = 1;
    this._size(bits);
  }

  _size(bits) {
    const n = 1 << bits;
    this.shift = 32 - bits;
    this.mask = n - 1;
    this.room = n >> 1;
    this.slots = new Int32Array(n);
    this.marks = new Uint32Array(n);
    const list = new Int32Array(this.room);
    if (this.size) list.set(this.list.subarray(0, this.size));
    this.list = list;
  }

  clear() {
    this.size = 0;
    if (++this.serial === 0xffffffff) { this.marks.fill(0); this.serial = 1; }
    return this;
  }

  has(key) {
    const { slots, marks, serial, mask } = this;
    for (let i = Math.imul(key, 0x9E3779B1) >>> this.shift; marks[i] === serial; i = (i + 1) & mask) if (slots[i] === key) return true;
    return false;
  }

  /** True when the key was not in the set yet. */
  add(key) {
    if (this.size === this.room) this._grow();
    const { slots, marks, serial, mask } = this;
    let i = Math.imul(key, 0x9E3779B1) >>> this.shift;
    for (; marks[i] === serial; i = (i + 1) & mask) if (slots[i] === key) return false;
    marks[i] = serial;
    slots[i] = key;
    this.list[this.size++] = key;
    return true;
  }

  _grow() {
    this._size(33 - this.shift);
    const { list, slots, marks, serial, mask } = this;
    for (let k = 0; k < this.size; k++) {
      let i = Math.imul(list[k], 0x9E3779B1) >>> this.shift;
      while (marks[i] === serial) i = (i + 1) & mask;
      marks[i] = serial;
      slots[i] = list[k];
    }
  }
}
