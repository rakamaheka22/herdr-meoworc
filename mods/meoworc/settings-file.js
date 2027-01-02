// Changes one setting in a settings.json text while leaving everything else as it was written (spacing,
// order, other keys). Pure, so Node can test it. A file that is not JSON is never touched.

/** Finds the object that starts at `open` (a '{'): its close index and its direct entries with their spans. */
function scanObject(text, open) {
  const entries = [];
  let i = open + 1;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const str = () => {
    const start = i++;
    while (i < text.length) {
      if (text[i] === "\\") { i += 2; continue; }
      if (text[i] === '"') { i++; return [start, i]; }
      i++;
    }
    throw new Error("unterminated string");
  };
  const valueEnd = () => {
    if (text[i] === '"') { str(); return; }
    if (text[i] === "{" || text[i] === "[") {
      let depth = 0;
      do {
        if (text[i] === '"') { str(); continue; }
        if (text[i] === "{" || text[i] === "[") depth++;
        else if (text[i] === "}" || text[i] === "]") depth--;
        i++;
      } while (i < text.length && depth > 0);
      return;
    }
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i++;
  };
  ws();
  while (i < text.length && text[i] !== "}") {
    if (text[i] === ",") { i++; ws(); continue; }
    if (text[i] !== '"') throw new Error("bad key");
    const [keyStart, keyEnd] = str();
    const key = JSON.parse(text.slice(keyStart, keyEnd));
    ws();
    if (text[i] !== ":") throw new Error("bad object");
    i++; ws();
    const valueStart = i;
    valueEnd();
    const valueEndAt = i;
    entries.push({ key, keyStart, keyEnd, valueStart, valueEnd: valueEndAt });
    ws();
  }
  if (text[i] !== "}") throw new Error("no closing brace");
  return { open, close: i, entries };
}

const firstObject = (text) => {
  let i = 0;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== "{") throw new Error("not an object");
  return scanObject(text, i);
};

/** Inserts `prop` (already JSON text for one property) into the object at its close brace, keeping other text. */
function insertProp(text, object, prop) {
  const inner = text.slice(object.open + 1, object.close);
  if (inner.trim() === "") return `${text.slice(0, object.open + 1)}${prop}${text.slice(object.close)}`;
  // After the last non-space character inside the object, before any trailing whitespace.
  let at = object.close - 1;
  while (at > object.open && /\s/.test(text[at])) at--;
  return `${text.slice(0, at + 1)},${prop}${text.slice(at + 1)}`;
}

/** The span of `key`'s value in settings.json text: { found, object, entry } or { found:false, object } when
 *  the key is not there, navigating objects at `path` and creating missing ones in the text. */
function setPath(text, path, key, value) {
  let node = firstObject(text);
  for (let at = 0; at < path.length; at++) {
    const name = path[at];
    const hit = node.entries.find((e) => e.key === name);
    if (!hit) {
      // Create this object with the rest of the path inside it.
      const inner = buildNested(path.slice(at + 1), key, value);
      return { text: insertProp(text, node, `${JSON.stringify(name)}:${inner}`), object: node };
    }
    const i = hit.valueStart;
    if (text[i] !== "{") throw new Error("not an object");
    node = scanObject(text, i);
  }
  const hit = node.entries.find((e) => e.key === key);
  if (hit) {
    const out = `${text.slice(0, hit.valueStart)}${JSON.stringify(value)}${text.slice(hit.valueEnd)}`;
    return { text: out, replaced: true };
  }
  return { text: insertProp(text, node, `${JSON.stringify(key)}:${JSON.stringify(value)}`), inserted: true };
}

function buildNested(rest, key, value) {
  if (!rest.length) return JSON.stringify({ [key]: value });
  return JSON.stringify({ [rest[0]]: JSON.parse(buildNested(rest.slice(1), key, value)) });
}

/** One property change inside the object at `path`: null removes it, a string sets it. Returns the new text,
 *  or null when the path is not an object. Everything outside that property stays as written. */
function changeInObject(text, path, key, value) {
  let obj = firstObject(text);
  for (let at = 0; at < path.length; at++) {
    const name = path[at];
    const hit = obj.entries.find((e) => e.key === name);
    if (!hit) return value === null ? text : insertProp(text, obj, `${JSON.stringify(name)}:${buildNested(path.slice(at + 1), key, value)}`);
    if (text[hit.valueStart] !== "{") return null;
    obj = scanObject(text, hit.valueStart);
  }
  const hit = obj.entries.find((e) => e.key === key);
  if (hit) {
    if (value !== null) return `${text.slice(0, hit.valueStart)}${JSON.stringify(value)}${text.slice(hit.valueEnd)}`;
    const i = obj.entries.indexOf(hit);
    // Removing a property takes its comma with it: before the next key when one follows, else after the
    // previous value, else the bare pair.
    if (i < obj.entries.length - 1) return `${text.slice(0, hit.keyStart)}${text.slice(obj.entries[i + 1].keyStart)}`;
    if (i > 0) return `${text.slice(0, obj.entries[i - 1].valueEnd)}${text.slice(hit.valueEnd)}`;
    return `${text.slice(0, hit.keyStart)}${text.slice(hit.valueEnd)}`;
  }
  if (value === null) return text;
  return insertProp(text, obj, `${JSON.stringify(key)}:${JSON.stringify(value)}`);
}

/** Sets or removes keys in `sounds` in settings.json text (`null` removes that key). Only the keys named in
 *  `changes` are touched: `sounds.enabled`, unknown keys and everything outside `sounds` stay to the letter,
 *  with a byte order mark and CRLF line ends kept, and a file that is not a JSON object is never changed. */
export function editSounds(raw, changes) {
  const all = typeof raw === "string" ? raw : "";
  const bom = all.startsWith("\uFEFF") ? "\uFEFF" : "";
  let text = bom ? all.slice(1) : all;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { ok: false }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false };
  if (parsed.sounds !== undefined && (parsed.sounds === null || typeof parsed.sounds !== "object" || Array.isArray(parsed.sounds))) return { ok: false };
  const wanted = changes && typeof changes === "object" ? changes : {};
  const asked = Object.keys(wanted);
  try {
    for (const key of asked) {
      const value = wanted[key] === null || wanted[key] === undefined ? null : wanted[key];
      if (value !== null && typeof value !== "string") return { ok: false };
      const next = changeInObject(text, ["sounds"], key, value);
      if (next === null) return { ok: false };
      text = next;
    }
    const check = JSON.parse(text);
    if (!check || typeof check !== "object" || Array.isArray(check)) return { ok: false };
    for (const key of asked) {
      const value = wanted[key] === null || wanted[key] === undefined ? null : wanted[key];
      if (value === null ? key in (check.sounds ?? {}) : check.sounds?.[key] !== value) return { ok: false };
    }
    for (const key of Object.keys(parsed.sounds ?? {})) {
      if (!asked.includes(key) && JSON.stringify(check.sounds?.[key]) !== JSON.stringify(parsed.sounds[key])) return { ok: false };
    }
    const { sounds: _before, ...restBefore } = parsed, { sounds: _after, ...restAfter } = check;
    if (JSON.stringify(restBefore) !== JSON.stringify(restAfter)) return { ok: false };
  } catch { return { ok: false }; }
  return { ok: true, text: bom + text };
}

/** Sets `layouts.<layout>.<key>` to `value` in settings.json text. Returns { ok: true, text } with only that
 *  property added or its value changed, else { ok: false } (never a guess: the file must be a JSON object). */
export function editSetting(raw, { layout, key, value }) {
  const all = typeof raw === "string" ? raw : "";
  // Windows editors often write a byte order mark and CRLF line ends: both are kept as they were (the mark is
  // not JSON, so parsing and scanning skip it and it goes back in front of the result).
  const bom = all.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = bom ? all.slice(1) : all;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { ok: false }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false };
  let out;
  try { out = setPath(text, ["layouts", layout], key, value); } catch { return { ok: false }; }
  try {
    const check = JSON.parse(out.text);
    if (!check?.layouts?.[layout] || check.layouts[layout][key] !== value) return { ok: false };
  } catch { return { ok: false }; }
  return { ok: true, text: bom + out.text };
}
