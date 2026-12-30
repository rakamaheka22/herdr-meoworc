// Which item of a list is open, and what was typed for each. No imports, so Node can test it.

export class Choice {
  constructor() {
    this.item = null; // the item itself, so that it stays when the list changes
    this.gone = false; // it is not in the list any more
    this.listing = true; // in a narrow window: the list is on show, not the item
    this.list = [];
    this.words = new Map();
  }

  /** Call with the list on show. Opens the first item when none is. */
  items(list) {
    this.list = list;
    const fresh = this.item && list.find((i) => i.key === this.item.key);
    this.gone = Boolean(this.item && !fresh);
    this.item = fresh || this.item || list[0] || null;
    return this.item;
  }

  choose(item) {
    this.item = item;
    this.gone = false;
    this.listing = false;
  }

  /** Opens the item after this one, or the one before when it was the last. */
  next() {
    const at = this.list.findIndex((i) => i.key === this.item?.key), rest = this.list.filter((i) => i.key !== this.item?.key);
    this.item = rest[Math.max(0, at)] ?? rest.at(-1) ?? null;
    this.gone = false;
  }

  get text() { return this.words.get(this.item?.key) ?? ""; }
  set text(text) {
    if (!this.item) return;
    if (text) this.words.set(this.item.key, text); else this.words.delete(this.item.key);
  }

  /** Gives the words for an item that went away, once, or null. */
  lost() {
    const { item, gone, text } = this;
    if (!item || !gone || !text.trim()) return null;
    this.words.delete(item.key);
    return { item, text: text.trim() };
  }

  /** Forgets words that went out. Those typed since stay. */
  sent(key, words) { if (this.words.get(key) === words) this.words.delete(key); }
}
