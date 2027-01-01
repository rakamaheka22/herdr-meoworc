// This mod was called modern-bento once. Its settings in Herdr's shared.json are taken over the first time. No imports, so Node can test it.

export const KEYS = ["arrivals", "harness", "history", "investigations", "issues", "news", "preview", "setup", "space"];

/** `get(key)` and `set(key, value)` are Herdr's. Whether anything was moved. The old values stay for a way back. */
export function moveSettings(get, set) {
  let moved = false;
  for (const key of KEYS) {
    const old = get(`modern-bento.${key}`);
    if (old == null || get(`meoworc.${key}`) != null) continue;
    set(`meoworc.${key}`, old);
    moved = true;
  }
  return moved;
}
