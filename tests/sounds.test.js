// sounds.py: what it takes (MP3 only, up to 5 MB, start and ending checked), the copy it makes under our own
// name, exists for a missing sound, and prune that deletes only our own old copies. No Herdr window is opened.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { python } from "./helpers.mjs";

const script = fileURLToPath(new URL("../mods/meoworc/sounds.py", import.meta.url));
const run = (...args) => {
  const r = python([script, ...args]);
  assert.equal(r.status, 0, `sounds.py ${args[0]} exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
};

const FRAME = 417; // MPEG1 Layer III, 128 kbps, 44100 Hz, no padding
const frame = () => { const b = Buffer.alloc(FRAME); b[0] = 0xff; b[1] = 0xfb; b[2] = 0x90; b[3] = 0x00; return b; };
// MPEG1 Layer I, 192 kbps, 44100 Hz: ((12 * 192000) / 44100) * 4 = 208 bytes a frame
const frame1 = () => { const b = Buffer.alloc(208); b[0] = 0xff; b[1] = 0xff; b[2] = 0x60; b[3] = 0x00; return b; };
// MPEG1 Layer II, 128 kbps, 44100 Hz: 417 bytes a frame
const frame2 = () => { const b = Buffer.alloc(417); b[0] = 0xff; b[1] = 0xfd; b[2] = 0x80; b[3] = 0x00; return b; };
const joinFrames = (...parts) => Buffer.concat(parts);
const mp3 = (n = 3, seed = 0) => { const b = Buffer.concat(Array.from({ length: n }, frame)); b[b.length - 1] = seed; return b; };
const id3v2 = (size = 16) => { const b = Buffer.alloc(10 + size); b[0] = 0x49; b[1] = 0x44; b[2] = 0x33; b[3] = 3; b[6] = (size >> 21) & 0x7f; b[7] = (size >> 14) & 0x7f; b[8] = (size >> 7) & 0x7f; b[9] = size & 0x7f; return b; };
const id3v1 = () => { const b = Buffer.alloc(128); b[0] = 0x54; b[1] = 0x41; b[2] = 0x47; return b; };
const dir = () => mkdtempSync(join(tmpdir(), "bento sounds "));
const shortHash = (data) => { let h = 0x811c9dc5; for (const byte of data) { h ^= byte; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };

test("check: an MP3 starts with ID3v2 or a frame, has frames after it, and tolerates trailing ID3v1, APEv2 and zero padding", () => {
  const d = dir();
  const ok = (name, bytes) => { const file = join(d, name); writeFileSync(file, bytes); assert.deepEqual(run("check", file), { ok: true, name }, name); };
  const no = (name, bytes, problem = "not_mp3") => { const file = join(d, name); writeFileSync(file, bytes); assert.deepEqual(run("check", file), { ok: false, problem }, name); };
  ok("good.mp3", mp3(3));
  ok("two frames.mp3", mp3(2));
  ok("tagged.mp3", Buffer.concat([id3v2(16), mp3(2), id3v1()]));
  const footer = Buffer.concat([id3v2(4), Buffer.alloc(10), mp3(2)]); footer[5] = 0x10;
  ok("footed.mp3", footer);
  ok("ape.mp3", Buffer.concat([mp3(2), Buffer.from("APETAGEX"), Buffer.alloc(24), Buffer.alloc(30)]));
  ok("zero padded.mp3", Buffer.concat([mp3(2), Buffer.alloc(4096)]));
  ok("trailing junk after frames.mp3", Buffer.concat([mp3(2), Buffer.from([1, 2, 3, 4, 5])]));
  ok("layer I.mp3", joinFrames(frame1(), frame1(), frame1()));
  ok("layer II.mp3", joinFrames(frame2(), frame2(), frame2()));
  ok("tagged layer I.mp3", Buffer.concat([id3v2(8), frame1(), frame1(), id3v1()]));
  // Refused: other formats, text, empty, and files without valid frames after the start.
  no("html.html", Buffer.from("<!DOCTYPE html><html><body>not a sound</body></html>"));
  no("wav.wav", Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00"));
  no("m4a.m4a", Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0]));
  no("text.txt", Buffer.from("just words, not a sound"));
  no("png.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  no("empty.mp3", Buffer.alloc(0));
  no("tag only.mp3", id3v2(32));
  no("one frame only.mp3", mp3(1));
  no("cut second frame.mp3", mp3(2).subarray(0, FRAME + 100));
  no("tag then text.mp3", Buffer.concat([id3v2(16), Buffer.from("not frames at all, just words")]));
  no("reserved layer.mp3", (() => { const b = mp3(2); b[1] = 0xf9; return b; })());
  no("bad bitrate.mp3", (() => { const b = mp3(2); b[2] = 0xf0; return b; })());
  no("zero bytes.mp3", Buffer.alloc(FRAME));
  const big = join(d, "big.mp3"); writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1));
  assert.deepEqual(run("check", big), { ok: false, problem: "too_big" }, "a file over 5 MB is too big (even before it is read as an MP3)");
  assert.deepEqual(run("check", join(d, "gone.mp3")), { ok: false, problem: "unreadable" });
  const odd = join(d, "My chime '1' – 钟.mp3"); writeFileSync(odd, mp3(2));
  assert.deepEqual(run("check", odd), { ok: true, name: "My chime '1' – 钟.mp3" }, "odd file names (spaces, a quote, non-Latin) keep their own name");
});

test("copy: an MP3 is copied under our own name from its content (meoworc-needs-you-<hash>.mp3 / meoworc-done-<hash>.mp3); bad files are not", () => {
  const d = dir(), folder = join(d, "sounds");
  const src = join(d, "My chime '1' – 钟.mp3");
  const data = mp3(4, 7); writeFileSync(src, data);
  const need = run("copy", src, folder, "blocked");
  const done = run("copy", src, folder, "done");
  const hash = shortHash(data);
  assert.deepEqual(need, { ok: true, file: `meoworc-needs-you-${hash}.mp3`, existed: false });
  assert.deepEqual(done, { ok: true, file: `meoworc-done-${hash}.mp3`, existed: false });
  // Copying the same bytes again finds the same name: it existed before, so it is reported and left as it is.
  assert.deepEqual(run("copy", src, folder, "blocked"), { ok: true, file: `meoworc-needs-you-${hash}.mp3`, existed: true });
  assert.deepEqual(readFileSync(join(folder, need.file)), data, "the copy has the same bytes");
  assert.deepEqual(readdirSync(folder).sort(), [`meoworc-done-${hash}.mp3`, `meoworc-needs-you-${hash}.mp3`].sort());
  assert.match(hash, /^[0-9a-f]{8}$/);
  // The source file may move or go away afterwards without breaking the copy.
  writeFileSync(src, "changed");
  assert.deepEqual(readFileSync(join(folder, need.file)), data);
  // Bad input is refused before anything is written.
  const bad = join(d, "notes.txt"); writeFileSync(bad, "words");
  assert.deepEqual(run("copy", bad, folder, "done"), { ok: false, problem: "not_mp3" });
  const big = join(d, "big.mp3"); writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1));
  assert.deepEqual(run("copy", big, folder, "done"), { ok: false, problem: "too_big" });
  assert.deepEqual(run("copy", join(d, "gone.mp3"), folder, "done"), { ok: false, problem: "unreadable" });
  // A sounds folder that cannot be made says so (here a plain file has its name).
  const blockedFolder = join(d, "not-a-folder"); writeFileSync(blockedFolder, "x");
  writeFileSync(src, data); // the chosen file is valid again
  assert.deepEqual(run("copy", src, blockedFolder, "done"), { ok: false, problem: "copy_failed" });
  // A copy that cannot be put in place leaves no .part file of ours behind (its name is a folder there).
  const d2 = dir(), folder2 = join(d2, "sounds");
  mkdirSync(join(folder2, `meoworc-done-${hash}.mp3`), { recursive: true });
  assert.deepEqual(run("copy", src, folder2, "done"), { ok: false, problem: "copy_failed" });
  assert.deepEqual(readdirSync(folder2), [`meoworc-done-${hash}.mp3`], "no .part left in the folder");
});

test("exists says which paths are there, for a saved sound that may have moved", () => {
  const d = dir();
  const there = join(d, "here.mp3"); writeFileSync(there, mp3(1));
  assert.deepEqual(run("exists", there, join(d, "gone.mp3"), d), { exists: [true, false, true] });
  assert.deepEqual(run("exists"), { exists: [] });
});

test("prune deletes only our own meoworc-... copies not kept; hand-written files, other names and folders stay", () => {
  const d = dir(), folder = join(d, "sounds");
  mkdirSync(join(folder, "sub"), { recursive: true });
  const ownOld = "meoworc-needs-you-aaaaaaaa.mp3", ownKept = "meoworc-done-bbbbbbbb.mp3", ownNew = "meoworc-needs-you-0123abcd.mp3";
  for (const name of [ownOld, ownKept, ownNew, "zap.mp3", "meoworc-needs-you-notahash.mp3", "my meoworc-done-0123abcd.mp3"]) writeFileSync(join(folder, name), "x");
  writeFileSync(join(folder, "sub", "meoworc-done-cccccccc.mp3"), "x");
  const r = run("prune", folder, ownKept);
  assert.deepEqual(r.removed.sort(), [ownNew, ownOld].sort(), "only our own copies not kept are deleted");
  assert.ok(existsSync(join(folder, ownKept)), "a kept copy stays");
  assert.ok(existsSync(join(folder, "zap.mp3")), "a hand-written file stays");
  assert.ok(existsSync(join(folder, "meoworc-needs-you-notahash.mp3")), "a name that is not ours stays");
  assert.ok(existsSync(join(folder, "my meoworc-done-0123abcd.mp3")), "a name that merely looks like ours stays");
  assert.ok(existsSync(join(folder, "sub", "meoworc-done-cccccccc.mp3")), "folders inside are not touched");
  // A folder that does not exist yet is quiet.
  assert.deepEqual(run("prune", join(d, "nope")), { ok: true, removed: [] });
  // Kept names are compared without case (Windows paths): the copy settings names stays.
  assert.deepEqual(run("prune", folder, "MEOWORC-DONE-BBBBBBBB.MP3"), { ok: true, removed: [] });
  assert.ok(existsSync(join(folder, ownKept)), "an upper-case name in settings keeps the lower-case copy");
  // A symlink that looks like our copy is never followed or deleted.
  const outside = join(d, "outside.mp3"); writeFileSync(outside, mp3(1));
  let linked = false;
  try { symlinkSync(outside, join(folder, "meoworc-needs-you-deadbeef.mp3")); linked = true; } catch { /* Windows without symlink rights */ }
  if (linked) {
    assert.deepEqual(run("prune", folder, ownKept), { ok: true, removed: [] });
    assert.ok(existsSync(outside) && existsSync(join(folder, "meoworc-needs-you-deadbeef.mp3")), "the symlink and its target stay");
  }
});

test("discard removes only the named fresh copies of ours, never anything else", () => {
  const d = dir(), folder = join(d, "sounds");
  mkdirSync(folder, { recursive: true });
  const fresh = "meoworc-needs-you-0123abcd.mp3", fresh2 = "meoworc-done-5678abcd.mp3";
  for (const name of [fresh, fresh2, "meoworc-done-bbbbbbbb.mp3", "zap.mp3", "meoworc-needs-you-notahash.mp3"]) writeFileSync(join(folder, name), "x");
  assert.deepEqual(run("discard", folder, fresh, "zap.mp3", "meoworc-needs-you-notahash.mp3", "another-fresh.mp3"), { ok: true, removed: [fresh] });
  assert.ok(!existsSync(join(folder, fresh)), "the named fresh copy goes");
  for (const name of [fresh2, "meoworc-done-bbbbbbbb.mp3", "zap.mp3", "meoworc-needs-you-notahash.mp3"]) assert.ok(existsSync(join(folder, name)), `${name} stays`);
  assert.deepEqual(run("discard", join(d, "nope"), fresh), { ok: true, removed: [] });
});
