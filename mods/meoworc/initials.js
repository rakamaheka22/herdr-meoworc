// A worker's drawn initial and its calm background, chosen from the worker's id. No imports, so Node can test it.

// Fixed calm backgrounds (not the Main or Second colours), all with white text at 4.5:1 or more.
export const FACE_BACKGROUNDS = ["#2F4B7C", "#356B5D", "#684B7E", "#7A4E2D", "#2F5C7A", "#574B8E", "#2E6B6B", "#7A3F52", "#4E5D6C", "#6B5B3E"];

const wordsOf = (text) => (String(text ?? "").match(/[\p{L}\p{M}]+/gu) ?? []);
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/** The first whole grapheme of a text, without spreading the whole word. */
const firstGrapheme = (text) => {
  const s = String(text ?? "");
  if (!s) return "";
  if (segmenter) {
    const first = segmenter.segment(s)[Symbol.iterator]().next();
    return first.done ? "" : first.value.segment;
  }
  const code = s.codePointAt(0);
  return code === undefined ? "" : String.fromCodePoint(code);
};

/** The first letter, upper-cased, still one grapheme (ß -> S, not SS; ligatures stay one letter). */
const initialOf = (word) => firstGrapheme(firstGrapheme(word).toUpperCase());

/** Up to two letters: the first letters (whole graphemes) of the first two words of the worker's own name,
 *  without the role before " - ". No usable letter in the name: the first letter of the agent's name, else "?".
 *  Never cuts a character in half (emoji and non-Latin are graphemes). */
export function initialsFor(name, agent) {
  let own = String(name ?? "");
  const role = own.indexOf(" - ");
  if (role >= 0) own = own.slice(role + 3);
  const words = wordsOf(own);
  const pick = words.slice(0, 2).map(initialOf).join("");
  if (pick) return pick;
  const fromAgent = wordsOf(agent)[0];
  return fromAgent ? initialOf(fromAgent) : "?";
}

/** A fixed background and its ink for this worker's id: stable after a restart. */
export function faceColour(id) {
  const text = String(id ?? "");
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 1000003;
  return { bg: FACE_BACKGROUNDS[h % FACE_BACKGROUNDS.length], ink: "#FFFFFF" };
}
