import { test } from "node:test";
import assert from "node:assert/strict";
import { blocks, toMarkdown } from "../mods/modern-bento/text-model.js";

const md = (t) => toMarkdown(t).trim(), jira = (t) => toMarkdown(t, { jira: true }).trim();

test("known HTML becomes Markdown", () => {
  for (const [html, want] of [
    ["a<br/>b", "a  \nb"], ["<b>x</b> and <EM class='q'> y </EM>", "**x** and  *y*"], ["<code>npm i</code> <del>no</del>", "`npm i` ~~no~~"], ["<code>/a/&lt;id&gt;</code>", "`/a/<id>`"],
    ['<a href="https://e.x/1" target=_blank>t</a>', "[t](https://e.x/1)"], ["<a href='javascript:x'>t</a>", "t"], ["<b></b>x", "x"],
    ['<img width="20" alt="Login" src="https://e.x/a.png">', "[Picture: Login](https://e.x/a.png)"], ["![Login](https://e.x/a.png)", "[Picture: Login](https://e.x/a.png)"],
    ['<img src="https://e.x/a.png"/>', "[Picture](https://e.x/a.png)"], ['<img src="data:x" alt="a">', "Picture: a"],
    ['<a href="https://e.x/1"><img src="https://e.x/a.png" alt="CI"></a>', "[Picture: CI](https://e.x/1)"],
    ["<!-- note -->x<!-- open", "x<!-- open"], ["a<hr>b", "a\n\n---\n\nb"], ["<h2>Why</h2>text", "## Why\n\ntext"],
    ["<details>\n<summary>Logs</summary>\n\nx\n</details>", "**Logs**\n\nx"],
    ["<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>", "- a\n- b\n  1. c"], ["<p>a</p><p>b</p>", "a\n\nb"], ["<div align=center>a</div>", "a"],
    ["<blockquote>a<br>b</blockquote>", "> a  \n> b"], ["<pre>a &lt; <b>b</b></pre>", "```\na < b\n```"],
    ["<table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td><td>x<br>y</td></tr></table>", "| A | B |\n| --- | --- |\n| 1\\|2 | x y |"],
  ]) assert.equal(md(html).replace(/\n{3,}/g, "\n\n"), want, html);
});
test("what only looks like HTML stays as written", () => {
  for (const same of ["GET /core/<uuid>/<agencyId>", "List<String>, Map<S, T> and Set<S>", "<script>alert(1)</script>", "a < b > c", "if (a<b) and c>d", "</b> alone", "<b>open only", "- [ ] todo\n- [x] done", "| a | b |\n|---|---|\n| 1 | 2 |"]) assert.equal(md(same), same);
});
test("a placeholder named like a tag stays, unless it is closed or has attributes", () => {
  for (const same of ["cp <source> <dest>", "SELECT * FROM <table> WHERE id=1", "GET /docs/<section>/<id>", "Vec<p> and Box<u>", "Replace <h1> with <h2>", "press <kbd> then </p>", "<img> and <col>", "a:\n\n    <div>\n    <b>x</b>\n    </div>\n\nb", "\t<b>x</b>"]) assert.equal(toMarkdown(same), same);
  assert.equal(md("<b><i>x</b></i>"), "**<i>x**</i>");
  assert.equal(md('<p align="center">x'), "x");
  assert.equal(md("- a\n\n    <b>x</b>"), "- a\n\n    **x**"); // more of the list, not code
});
test("code is left alone", () => {
  for (const same of ["`<b>x</b>`", "``a ` <br> b``", "```html\n<b>x</b>\n<!-- c -->\n![a](https://e.x)\n```", "~~~\n<br>\n~~~", "- a\n  ```\n  <br>\n  ```", "```\n<br>"]) assert.equal(md(same), same);
  assert.equal(md("<b>`<i>`</b>"), "**`<i>`**");
});
test("Jira's own markup, only for Jira", () => {
  assert.equal(jira("h2. Steps\ntext"), "## Steps\ntext");
  assert.equal(jira("||A||B||\n|1|2|"), "|A|B|\n|---|---|\n|1|2|");
  assert.equal(jira("{code:js}\na<b>c</b>\n{code}\nx {noformat}y{noformat}"), "```js\na<b>c</b>\n```\nx \n```\ny\n```");
  assert.equal(jira("see [the page|https://e.x/1] and [t|https://e.x/2|smart-link]"), "see [the page](https://e.x/1) and [t](https://e.x/2)");
  for (const same of ["h2. Steps", "||A||B||", "{code}x{code}", "[t|https://e.x]"]) assert.equal(md(same), same);
  assert.equal(jira("{code}never closed"), "{code}never closed");
});
test("odd and long texts take no time", () => {
  assert.deepEqual([toMarkdown(undefined), toMarkdown(null), toMarkdown("")], ["", "", ""]);
  for (const part of ["<", "<b>", "<!--", "`", "![", "<b", "</b>", "<b></b>", "<table>", "<li>", "[a|", "{code}", "||", "```\n", "<a href=\"", "``"]) {
    const took = Array.from({ length: 3 }, () => { const from = performance.now(); toMarkdown(part.repeat(200_000 / part.length), { jira: true }); return performance.now() - from; });
    assert.ok(Math.min(...took) < 400, `${part} ${took}`); // the best of three: other tests run beside it
  }
});
test("tables come apart from the text, since Herdr draws them dark", () => {
  assert.deepEqual(blocks("a\n\n| A | B |\n|:--|--:|\n| 1\\|2 | `x|y` |\n| 3 |\n\nb"), [{ text: "a" }, { rows: [["A", "B"], ["1|2", "`x|y`"], ["3", ""]] }, { text: "b" }]);
  assert.deepEqual(blocks("A | B\n--- | ---\n1 | 2 | 3"), [{ rows: [["A", "B"], ["1", "2"]] }]);
  for (const text of ["```\n| a |\n|---|\n```", "a | b", "a\n---\nb", "", "| a | b |\n|---|"]) assert.deepEqual(blocks(text), [{ text }], text);
  assert.ok(blocks("| a |\n|---|\n\n".repeat(500)).length <= 41); // a page must stay quick
});
