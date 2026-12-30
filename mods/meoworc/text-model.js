// Texts from GitHub, Jira and Slack as clean Markdown. No imports, so Node can test it.
// Only tags that are surely HTML are changed. Others, such as <uuid>, are part of what somebody wrote.

const INLINE = { b: "**", strong: "**", i: "*", em: "*", del: "~~", s: "~~", strike: "~~", code: "`", kbd: "`" };
const QUIET = new Set(["span", "font", "u", "sup", "sub", "small", "ins", "picture", "source", "tbody", "thead", "tfoot", "details", "center", "big", "colgroup", "col"]);
const BLOCK = new Set(["p", "div", "section", "article", "header", "footer"]);
const HELD = new Set([...Object.keys(INLINE), "a", "h1", "h2", "h3", "h4", "h5", "h6", "summary", "td", "th", "tr", "table", "blockquote", "pre", "ul", "ol", "li"]);
const TAG = new RegExp(`<(/?)(${[...HELD, ...QUIET, ...BLOCK, "br", "hr", "img"].join("|")})(\\s[^<>]*|/)?>`, "gi");
const DEEP = 40; // tags within tags; more is not a text somebody wrote

const attribute = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
};
const web = (url) => (/^https?:\/\/[^\s()<>]+$/i.test(url) ? url : null);
const picture = (alt) => (alt.trim() ? `Picture: ${alt.trim().replace(/[[\]\n]/g, " ")}` : "Picture");
const entities = (t) => t.replace(/&(lt|gt|quot|amp|nbsp|#39);/g, (_all, n) => ({ lt: "<", gt: ">", quot: '"', amp: "&", nbsp: " ", "#39": "'" })[n]);

/** Splits into pieces of code, kept as written, and the text between them. */
function pieces(text) {
  const out = [];
  let plain = "", code = "", fence = null, blank = true, list = false; // blank: the line before; list: within one
  for (const line of text.split(/(?<=\n)/)) {
    const m = /^[ \t>]*(?:[-*+] |\d+[.)] )?[ \t]*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      code += line;
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.slice(m[0].length).trim() === "") { out.push([code, true]); code = ""; fence = null; }
    } else if (m && !(m[1][0] === "`" && line.slice(m[0].length).includes("`"))) {
      if (plain) spans(plain, out);
      plain = "";
      fence = m[1];
      code = line;
    } else if (blank && !list && /^(?: {4}|\t)[ \t]*\S/.test(line)) { // code by its indent; `blank` stays for its next line
      if (plain) spans(plain, out);
      plain = "";
      out.push([line, true]);
      continue;
    } else {
      plain += line;
      if (/^ {0,3}(?:[-*+]|\d+[.)])[ \t]/.test(line)) list = true;
      else if (/^\S/.test(line)) list = false;
    }
    blank = line.trim() === "";
  }
  if (plain) spans(plain, out);
  if (code) out.push([code, true]);
  return out;
}

/** The same for code within a line of text. */
function spans(text, out) {
  const runs = [...text.matchAll(/`+/g)], next = new Map(), close = [];
  for (let i = runs.length - 1; i >= 0; i--) { // where each run is closed: the next one of its length
    close[i] = next.get(runs[i][0].length) ?? -1;
    next.set(runs[i][0].length, i);
  }
  let from = 0;
  for (let i = 0; i < runs.length; i++) {
    if (close[i] < 0) continue;
    const start = runs[i].index, end = runs[close[i]].index + runs[i][0].length;
    if (start > from) out.push([text.slice(from, start), false]);
    out.push([text.slice(start, end), true]);
    from = end;
    i = close[i];
  }
  if (from < text.length) out.push([text.slice(from), false]);
}

function withoutNotes(text) {
  let out = "", from = 0;
  for (;;) {
    const start = text.indexOf("<!--", from), end = start < 0 ? -1 : text.indexOf("-->", start + 4);
    if (end < 0) return out + text.slice(from);
    out += text.slice(from, start);
    from = end + 3;
  }
}

const ALONE = new Set(["br", "hr", "img", "source", "col"]);

/** Which tags, by their order, are HTML: a pair, one that needs no partner, or one with attributes. The others are
 *  names in angle brackets that somebody wrote, such as `cp <source> <dest>`. */
function realTags(parts) {
  const real = [], open = [], count = {};
  for (const text of parts) {
    for (const m of text.matchAll(TAG)) {
      const at = real.length, name = m[2].toLowerCase(), more = /=/.test(m[3] ?? "");
      real.push(ALONE.has(name) ? !m[1] && (name === "br" || name === "hr" || more) : !m[1] && more);
      if (ALONE.has(name)) continue;
      if (!m[1]) { open.push([name, at]); count[name] = (count[name] ?? 0) + 1; continue; }
      if (!count[name]) continue;
      for (;;) { // tags within this pair that were not closed stand alone
        const [other, start] = open.pop();
        count[other]--;
        if (other === name) { real[start] = real[at] = true; break; }
      }
    }
  }
  return real;
}

/** Writes the text while it remembers which tags are open and where they began. */
class Writer {
  constructor(real) { this.out = ""; this.open = []; this.rows = []; this.real = real; this.seen = 0; }

  gap(lines) {
    if (!this.out.trim()) return;
    const had = /\n*$/.exec(this.out.slice(-3))[0].length;
    if (had < lines) this.out += "\n".repeat(lines - had);
  }

  /** Takes what was written since a tag. Tags within it that were never closed are put back as text. */
  take(at) {
    while (this.open.length > at + 1) this.restore();
    const { from } = this.open.pop(), text = this.out.slice(from);
    this.out = this.out.slice(0, from);
    return text;
  }
  restore() {
    const { from, raw, name } = this.open.pop();
    if (name in INLINE || name === "a") this.out = this.out.slice(0, from) + raw + this.out.slice(from);
  }

  start(name, raw) {
    if (name === "br") { this.out += this.open.some((o) => o.name === "td" || o.name === "th") ? " " : "  \n"; return; }
    if (name === "hr") { this.gap(2); this.out += "---\n\n"; return; }
    if (name === "img") {
      const url = web(attribute(raw, "src")), text = picture(attribute(raw, "alt"));
      this.out += url && !this.open.some((o) => o.name === "a") ? `[${text}](${url})` : text;
      return;
    }
    if (QUIET.has(name)) return;
    if (BLOCK.has(name)) { this.gap(2); return; }
    if (this.open.length >= DEEP) { this.out += raw; return; }
    if (name === "li") {
      const lists = this.open.filter((o) => o.name === "ul" || o.name === "ol"), list = lists.at(-1);
      this.gap(1);
      this.out += `${"  ".repeat(Math.max(0, lists.length - 1))}${list?.name === "ol" ? `${(list.count = (list.count ?? 0) + 1)}.` : "-"} `;
    } else if (name === "ul" || name === "ol") this.gap(this.open.some((o) => o.name === "li") ? 1 : 2);
    else if (!(name in INLINE) && !["a", "td", "th", "tr"].includes(name)) this.gap(2);
    if (name === "table") this.rows.push([]);
    if (name === "tr") this.rows.at(-1)?.push([]);
    this.open.push({ name, raw, from: this.out.length });
  }

  end(name, raw) {
    if (QUIET.has(name) || name === "br" || name === "hr" || name === "img") return;
    if (BLOCK.has(name)) { this.gap(2); return; }
    const at = this.open.findLastIndex((o) => o.name === name);
    if (at < 0) { if (name in INLINE || name === "a") this.out += raw; return; }
    const tag = this.open[at].raw, text = this.take(at), words = text.trim();
    if (name === "a") { const url = web(attribute(tag, "href")); this.out += url && words ? `[${words}](${url})` : text; }
    else if (name in INLINE) {
      const mark = this.open.some((o) => o.name === "pre") ? "" : INLINE[name];
      if (mark === "`") { this.out += words ? `\`${entities(words)}\`` : text; return; }
      this.out += words ? /^\s*/.exec(text)[0] + mark + words + mark + /\s*$/.exec(text)[0] : text; // "** x **" would not be bold
    } else if (/^h\d$/.test(name)) this.out += words ? `${"#".repeat(Number(name[1]))} ${words.replace(/\s*\n\s*/g, " ")}\n\n` : "";
    else if (name === "summary") this.out += words ? `**${words.replace(/\*\*/g, "")}**\n\n` : "";
    else if (name === "blockquote") this.out += `${words.split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
    else if (name === "pre") this.out += /^```/.test(words) ? `${words}\n\n` : `\`\`\`\n${entities(text.replace(/^\n|\s+$/g, ""))}\n\`\`\`\n\n`;
    else if (name === "td" || name === "th") {
      const row = this.rows.at(-1)?.at(-1);
      if (row) row.push(words.replace(/\s*\n\s*/g, " ").replace(/(?<!\\)\|/g, "\\|")); else this.out += text;
    } else if (name === "tr") this.out += text.trim() ? text : "";
    else if (name === "table") {
      const rows = (this.rows.pop() ?? []).filter((r) => r.length), wide = Math.max(0, ...rows.map((r) => r.length));
      const line = (cells) => `| ${Array.from({ length: wide }, (_x, i) => cells[i] ?? "").join(" | ")} |\n`;
      this.out += text.trim() ? `${words}\n\n` : "";
      if (rows.length) this.out += `${line(rows[0])}${line(Array(wide).fill("---"))}${rows.slice(1).map(line).join("")}\n`;
    } else { this.out += name === "li" ? text.trimEnd() : text; if (name !== "li" && !this.open.some((o) => o.name === "li")) this.gap(2); }
  }

  html(text) {
    let from = 0;
    for (const m of text.matchAll(TAG)) {
      this.out += text.slice(from, m.index);
      from = m.index + m[0].length;
      if (!this.real[this.seen++]) this.out += m[0];
      else if (m[1]) this.end(m[2].toLowerCase(), m[0]); else this.start(m[2].toLowerCase(), m[0]);
    }
    this.out += text.slice(from);
  }

  done() {
    while (this.open.length) this.restore();
    return this.out;
  }
}

/** Jira's {code} and {noformat} as fences. */
function jiraCode(text) {
  let out = "", from = 0;
  const closes = { code: text.lastIndexOf("{code}"), noformat: text.lastIndexOf("{noformat}") };
  for (const m of text.matchAll(/\{(code|noformat)(?::([^}\n]{0,80}))?\}/g)) {
    if (m.index < from || closes[m[1]] <= m.index) continue;
    const start = m.index + m[0].length, end = text.indexOf(`{${m[1]}}`, start);
    const language = /^[a-z0-9+#]+$/i.test(m[2] ?? "") ? m[2] : "";
    const before = text.slice(from, m.index);
    out += `${before}${before && !before.endsWith("\n") ? "\n" : ""}\`\`\`${language}\n${text.slice(start, end).replace(/^\n|\n$/g, "")}\n\`\`\``;
    from = end + m[1].length + 2;
    if (from < text.length && text[from] !== "\n") out += "\n";
  }
  return out + text.slice(from);
}

const jiraText = (text) => text
  .replace(/^h([1-6])\.[ \t]+/gm, (_all, n) => `${"#".repeat(Number(n))} `)
  .replace(/^\|\|.*$/gm, (line) => {
    const cells = line.trim().replace(/^\|\||\|\|$/g, "").split("||");
    return cells.length > 50 ? line : `|${cells.join("|")}|\n|${cells.map(() => "---").join("|")}|`;
  })
  .replace(/\[([^[\]|\n]{1,300})\|(https?:\/\/[^\]|\s]{1,2000})(?:\|[^\]\n]{0,100})?\]/g, "[$1]($2)");

/** `jira`: the text may hold Jira's own markup too. */
export function toMarkdown(text, { jira = false } = {}) {
  const all = String(text ?? "").replace(/\r\n?/g, "\n");
  const parts = pieces(jira ? jiraCode(all) : all).map(([part, code]) => [code ? part : withoutNotes(jira ? jiraText(part) : part), code]);
  const w = new Writer(realTags(parts.filter(([, code]) => !code).map(([part]) => part)));
  for (const [part, code] of parts) {
    if (code) w.out += part;
    else w.html(part.replace(/!\[([^[\]\n]{0,300})\]\(/g, (_all, alt) => `[${picture(alt)}](`));
  }
  return w.done();
}

const RULE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** The cells of one line: a bar within code or after a backslash divides nothing. */
function cells(line) {
  const text = line.trim().replace(/^\|/, ""), out = [""];
  let code = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\" && text[i + 1] === "|") { out[out.length - 1] += "|"; i++; }
    else if (text[i] === "|" && !code) out.push("");
    else { if (text[i] === "`") code = !code; out[out.length - 1] += text[i]; }
  }
  if (out.length > 1 && out.at(-1).trim() === "") out.pop();
  return out.map((c) => c.trim());
}

/** Markdown as pieces of text and tables, in order: `{text}` or `{rows}`, the first row being the head. */
export function blocks(markdown) {
  const lines = markdown.split("\n"), out = [];
  let from = 0, fence = null;
  const text = (to) => { const t = lines.slice(from, to).join("\n"); if (t.trim()) out.push({ text: t.replace(/^\n+|\n+$/g, "") }); };
  for (let i = 0; i < lines.length && out.length < 39; i++) {
    const m = /^[ \t>]*(`{3,}|~{3,})/.exec(lines[i]);
    if (m && (!fence || (m[1][0] === fence[0] && m[1].length >= fence.length))) { fence = fence ? null : m[1]; continue; }
    if (fence || !lines[i].includes("|") || !lines[i + 1]?.includes("-") || !RULE.test(lines[i + 1])) continue;
    const head = cells(lines[i]);
    if (cells(lines[i + 1]).length !== head.length) continue;
    text(i);
    const rows = [head];
    for (i += 2; i < lines.length && lines[i].includes("|"); i++) { const c = cells(lines[i]); rows.push(head.map((_h, n) => c[n] ?? "")); }
    out.push({ rows });
    from = i--;
  }
  text(lines.length);
  return out.length ? out : [{ text: markdown }];
}
