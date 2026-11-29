// std::priority_queue<pair<float,int>, vector<...>, greater<>> ordering.
// Kept in two typed arrays rather than an array of pairs: a search pushes thousands of entries, and a pair each was
// most of its garbage. The heap's moves are the same, so entries come out in the same order as before.
export class PairMinHeap {
  private keys = new Float64Array(64);
  private items = new Int32Array(64);
  private size = 0;
  /** The key of the entry `take` returned last. */
  key = 0;
  private less(ka: number, va: number, kb: number, vb: number): boolean { return ka < kb || ka === kb && va < vb; }
  push(entry: readonly [number, number]): void { this.add(entry[0], entry[1]); }
  add(key: number, item: number): void {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2), items = new Int32Array(this.size * 2);
      keys.set(this.keys);
      items.set(this.items);
      this.keys = keys;
      this.items = items;
    }
    let at = this.size++;
    while (at > 0) {
      const parent = Math.floor((at - 1) / 2);
      if (!this.less(key, item, this.keys[parent], this.items[parent])) break;
      this.keys[at] = this.keys[parent];
      this.items[at] = this.items[parent];
      at = parent;
    }
    this.keys[at] = key;
    this.items[at] = item;
  }
  pop(): [number, number] { const item = this.take(); return [this.key, item]; }
  /** Removes the least entry and returns its item; its key is left in `key`. */
  take(): number {
    const keys = this.keys, items = this.items, firstKey = keys[0], firstItem = items[0], last = --this.size;
    if (last > 0) {
      const tailKey = keys[last], tailItem = items[last];
      let at = 0;
      while (at * 2 + 1 < last) {
        let child = at * 2 + 1;
        if (child + 1 < last && this.less(keys[child + 1], items[child + 1], keys[child], items[child])) ++child;
        if (!this.less(keys[child], items[child], tailKey, tailItem)) break;
        keys[at] = keys[child];
        items[at] = items[child];
        at = child;
      }
      keys[at] = tailKey;
      items[at] = tailItem;
    }
    this.key = firstKey;
    return firstItem;
  }
  empty(): boolean { return !this.size; }
  clear(): void { this.size = 0; }
}
