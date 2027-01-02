import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sh as runSh } from "./helpers.mjs";
import { address, extras, keyFields, pageSize, ring, servers, shortAddress, steady } from "../mods/meoworc/preview-model.js";

const key = (k, m = {}, char) => ({ key: k, key_char: char, modifiers: { alt: false, control: false, platform: false, shift: false, ...m } });

test("what is typed becomes an address, and only of a page", () => {
  for (const [typed, url] of [["3000", "http://localhost:3000"], [" 5173/login ", "http://localhost:5173/login"], ["localhost:8080", "http://localhost:8080"], ["127.0.0.1:4000/a?b=1", "http://127.0.0.1:4000/a?b=1"],
    ["shop.localhost:3000", "http://shop.localhost:3000"], ["192.168.1.4:3000", "http://192.168.1.4:3000"], ["myhost:3000", "http://myhost:3000"], ["[::1]:3000", "http://[::1]:3000"],
    ["example.com/a", "https://example.com/a"], ["https://example.com", "https://example.com"], ["HTTP://localhost:1", "HTTP://localhost:1"]]) assert.equal(address(typed), url, typed);
  for (const none of ["", "  ", null, undefined, "javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "chrome://settings", "about:blank", "two words"]) assert.equal(address(none), null, String(none));
  assert.equal(shortAddress("http://localhost:3000/"), "localhost:3000");
  assert.equal(shortAddress("https://example.com/a/"), "https://example.com/a/");
  assert.equal(shortAddress(null), "");
});

test("keys as the browser wants them", () => {
  assert.deepEqual(keyFields(key("a", {}, "a")), { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, text: "a", modifiers: 0 });
  assert.deepEqual(keyFields(key("a", { shift: true }, "A")), { key: "A", code: "KeyA", windowsVirtualKeyCode: 65, text: "A", modifiers: 8 });
  assert.equal(keyFields(key("enter")).text, "\r");
  assert.equal(keyFields(key("tab", { shift: true })).modifiers, 8);
  assert.equal(keyFields(key("a", { control: true })).text, undefined);
  assert.equal(keyFields(key("e", { alt: true }, "é")).text, "é");
  assert.equal(keyFields(key("capslock")), null);
});

test("the page fits its frame, or is a phone's, and never too many points", () => {
  assert.deepEqual(pageSize({ width: 400.7, height: 600 }, false, 2), { width: 400, height: 600, scale: 2, mobile: false });
  assert.deepEqual(pageSize({ width: 400, height: 600 }, true, 2), { width: 390, height: 844, scale: 2, mobile: true });
  const big = pageSize({ width: 2400, height: 1400 }, false, 2);
  assert.ok(big.scale >= 1 && big.width * big.height * big.scale ** 2 <= 3.4e6);
  assert.deepEqual(pageSize({ width: 10, height: 0 }, false, 1), { width: 160, height: 160, scale: 1, mobile: false });
});

test("a new picture goes on top of the others", () => {
  assert.deepEqual(ring([0, 1, 2], 1), [0, 2, 1]);
  assert.deepEqual(ring([0, 1, 2], 2), [0, 1, 2]);
  assert.deepEqual(ring([], 0), [0]);
});

// Messages that come over a line that may be cut, as { read, cut }.
function line(cuts) {
  let n = 0, now = 0, up = true;
  const heard = [], opened = [];
  return { heard, opened, at: () => now, pass: (ms) => { now += ms; }, take: {
    read: async () => { n++; if (cuts(n)) up = false; if (!up) throw new Error("closed"); return n; },
    again: async () => { opened.push(now); up = true; }, wait: async (ms) => { now += ms; }, now: () => now,
  } };
}

test("a cut line is opened again, and nothing is said about it", async () => {
  const l = line((n) => n === 3 || n === 6);
  await steady({ ...l.take, hear: (m) => l.heard.push(m), alive: () => l.heard.length < 6 });
  assert.deepEqual(l.heard, [1, 2, 4, 5, 7, 8]);
  assert.equal(l.opened.length, 2);
});

test("a line that is cut over and over is given up", async () => {
  const l = line(() => true);
  await assert.rejects(steady({ ...l.take, hear: () => {}, alive: () => true }), /closed/);
  assert.ok(l.opened.length >= 4 && l.opened.length < 20 && l.at() < 20_000, `${l.opened.length} times, ${l.at()} ms`);
});

test("cuts far apart never add up", async () => {
  const l = line((n) => n % 2 === 0);
  await steady({ ...l.take, hear: (m) => { l.heard.push(m); l.pass(60_000); }, alive: () => l.heard.length < 50 });
  assert.equal(l.heard.length, 50);
});

test("no message waits for the work on the one before", async () => {
  const l = line(() => false);
  await steady({ ...l.take, hear: (m) => { l.heard.push(m); return new Promise(() => {}); }, alive: () => l.heard.length < 5 });
  assert.equal(l.heard.length, 5);
});

test("a page that is gone is not opened again, and closing on purpose is no failure", async () => {
  const l = line((n) => n === 2);
  await assert.rejects(steady({ ...l.take, again: async () => { throw new Error("no such page"); }, hear: () => {}, alive: () => true }), /no such page/);
  let on = true;
  await steady({ ...l.take, read: async () => { on = false; throw new Error("closed"); }, hear: () => {}, alive: () => on });
});

test("servers, one for each port, without the agents themselves", () => {
  assert.deepEqual(servers("3000 node\n3000 node\n5173 vite dev\nx y\n62022 2.1.358\n4096 opencode\n1455 codex\n\n"), [{ port: 3000, command: "node" }, { port: 5173, command: "vite dev" }]);
});

// A stand-in for Chrome: it writes its port into its profile and answers there, as Chrome does.
const sh = fileURLToPath(new URL("../mods/meoworc/preview.sh", import.meta.url));
function browser() {
  const home = mkdtempSync(join(tmpdir(), "preview test ")), bin = join(home, "browser"), dir = join(home, "my profile");
  writeFileSync(join(home, "browser.mjs"), `
import { createServer } from "node:http"; import { writeFileSync } from "node:fs";
const dir = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice(16); 
const s = createServer((_q, r) => r.end('{"Browser":"x"}'));
s.listen(0, "127.0.0.1", () => writeFileSync(dir + "/DevToolsActivePort", s.address().port + "\\n/devtools/browser/x"));
setTimeout(() => process.exit(), 20000);`);
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(home, "browser.mjs")}" "$@"\n`);
  chmodSync(bin, 0o755);
  return { dir, run: (...a) => runSh([sh, ...a], { env: { ...process.env, PREVIEW_BROWSER: bin } }) };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Bounded wait: processes end a moment after quit, more so under load; the demand itself does not change. */
const until = async (fn, ms = 8000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return fn();
};

test("one browser runs for the preview, and is gone once it was told to end", async () => {
  const { dir, run } = browser();
  const first = run("start", dir), pid = Number(readFileSync(join(dir, "pid"), "utf8"));
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^\d+\n$/);
  assert.equal(run("start", dir).stdout, first.stdout);
  assert.equal(Number(readFileSync(join(dir, "pid"), "utf8")), pid);
  assert.equal(run("quit", dir).status, 0);
  assert.ok(await until(() => !alive(pid)), "the browser process ended after quit");
  assert.notEqual(run("start", dir).stdout, "");
  assert.equal(run("quit", dir).status, 0);
});

test("a pid that is somebody else's now is never ended", () => {
  const { dir, run } = browser();
  mkdirSync(dir);
  writeFileSync(join(dir, "pid"), String(process.pid));
  writeFileSync(join(dir, "DevToolsActivePort"), "1\n");
  assert.equal(run("quit", dir).status, 0);
  assert.ok(alive(process.pid));
});

test("windows a page opened are found among the tabs", () => {
  const tabs = [{ id: "A", type: "page", url: "http://localhost:1/" }, { id: "B", type: "page", url: "about:blank" }, { id: "C", type: "page", url: "http://localhost:1/new" }, { id: "D", type: "browser_ui", url: "chrome://x" }, { id: "../x", type: "page", url: "http://y" }];
  assert.deepEqual(extras(tabs, "A"), ["C"]);
});

test("where the idea and some code come from is said", () => {
  assert.match(readFileSync(new URL("../mods/meoworc/LICENSE-over9k.txt", import.meta.url), "utf8"), /MIT License[\s\S]*Over9k authors/);
  assert.ok(existsSync(new URL("../mods/meoworc-screen/mod.json", import.meta.url)));
});
