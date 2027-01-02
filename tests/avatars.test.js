// avatars.py (worker photos checked by their content, copied under a name from their hash with metadata removed,
// the ICC profile kept, sweeping only our own copies) and avatar-model.js (the list, its paths and the refusal
// sentences). avatars.py has only `add` and `prune`. No Herdr window is opened.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { python, WIN } from "./helpers.mjs";
import { jpeg, jpegSegment, PNG_SIG, png, pngChunks, segments, tiff, chunk } from "./stand-ins/pictures.mjs";
import { ORIGINAL_PHOTOS, WORKER_PHOTOS } from "../mods/meoworc/names.js";
import {
  COPY_ERROR, FULL_LIST, KEEP_ONE, MAX_BYTES, MAX_PHOTOS, MAX_PX, MIN_PX, OWN_NAME, PHOTO_NOTE, PHOTO_RULE, avatarsFolder,
  isBuiltinPhoto, isOwnPhoto, ownIn, ownName, photoPath, photoProblem, photosFrom, stateFrom,
} from "../mods/meoworc/avatar-model.js";

const script = fileURLToPath(new URL("../mods/meoworc/avatars.py", import.meta.url));
const realPhoto = fileURLToPath(new URL("../mods/meoworc/icons/avatars/worker-5.jpg", import.meta.url));
const run = (...args) => {
  const r = python([script, ...args]);
  assert.equal(r.status, 0, `avatars.py ${args[0]} exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
};
const dir = () => mkdtempSync(join(tmpdir(), "bento avatars "));
let n = 0;
/** `add` does the checking and the copy: a fresh output folder each time, so nothing is `existed`. */
const add = (d, bytes, name = "pic") => { const f = join(d, `${++n} ${name}`); writeFileSync(f, bytes); return run("add", f, join(d, `out${n}`)); };

test("the model: the rule, the original ten, the shared list and paths", () => {
  assert.equal(PHOTO_RULE, "JPG or PNG, square, 128 to 1024 px, at most 500 KB.");
  assert.equal(PHOTO_NOTE, "Workers may get a different photo after a change.");
  assert.equal(KEEP_ONE, "At least one photo stays.");
  assert.equal(FULL_LIST, "The list has 30 photos; the most is 30.");
  assert.equal(MAX_PHOTOS, 30);
  assert.deepEqual([MIN_PX, MAX_PX, MAX_BYTES], [128, 1024, 500 * 1024]);
  assert.equal(WORKER_PHOTOS, 10);
  assert.deepEqual(ORIGINAL_PHOTOS, ["worker-1", "worker-2", "worker-3", "worker-4", "worker-5", "worker-6", "worker-7", "worker-8", "worker-9", "worker-10"]);
  for (const p of ORIGINAL_PHOTOS) assert.ok(isBuiltinPhoto(p));
  assert.equal(isBuiltinPhoto("cat"), false, "C.A.T is not in the worker list");
  for (const raw of [undefined, null, {}, { photos: [] }, { photos: "x" }]) assert.deepEqual(photosFrom(raw), ORIGINAL_PHOTOS, JSON.stringify(raw));
  assert.deepEqual(photosFrom({ photos: ["cat", "worker-2", "evil.js", 5] }), ["worker-2"], "only real photos are kept");
  const own = ownName("0123456789abcdef", "jpg"), ownPng = ownName("fedcba9876543210", "png");
  assert.equal(own, "meoworc-avatar-0123456789abcdef.jpg");
  assert.equal(ownPng, "meoworc-avatar-fedcba9876543210.png");
  assert.ok(OWN_NAME.test(own) && isOwnPhoto(own) && isOwnPhoto(ownPng));
  for (const bad of ["worker-1", "meoworc-avatar-xyz.jpg", "meoworc-avatar-0123456789abcdef.gif", "../x.jpg", "meoworc-needs-you-0123abcd.mp3"]) assert.equal(isOwnPhoto(bad), false, bad);
  assert.deepEqual(photosFrom({ photos: ["worker-3", own, "worker-3", "cat", "worker-1", own] }), ["worker-3", own, "worker-1"]);
  assert.deepEqual(stateFrom(["worker-3", own, "cat", "nope"]), { photos: ["worker-3", own] });
  assert.deepEqual(ownIn(["worker-3", own, ownPng]), [own, ownPng]);
  assert.equal(photoPath("worker-3"), "mods/meoworc/icons/avatars/worker-3.jpg");
  assert.equal(photoPath(own), `data/meoworc/avatars/${own}`);
  assert.equal(photoPath("cat"), "mods/meoworc/icons/avatars/cat.jpg");
  assert.equal(avatarsFolder("/app/"), "/app/data/meoworc/avatars");
  assert.equal(avatarsFolder("C:\\App"), "C:\\App/data/meoworc/avatars");
  assert.equal(photoProblem("photo.png", { problem: "too_big_px", width: 2048, height: 2048 }), "photo.png is 2048 x 2048 px; the most is 1024.");
  assert.equal(photoProblem("small.png", { problem: "too_small", width: 64, height: 64 }), "small.png is 64 x 64 px; the least is 128.");
  assert.equal(photoProblem("wide.jpg", { problem: "not_square", width: 800, height: 600 }), "wide.jpg is 800 x 600 px; it must be square.");
  assert.equal(photoProblem("big.jpg", { problem: "too_big" }), "big.jpg is larger than 500 KB; the most is 500 KB.");
  assert.equal(photoProblem("notes.txt", { problem: "not_image" }), "notes.txt is not a JPG or PNG.");
  assert.equal(photoProblem("anim.png", { problem: "animated_png" }), "anim.png is an animated PNG; choose a still picture.");
  assert.equal(photoProblem("print.jpg", { problem: "cmyk" }), "print.jpg is a CMYK JPEG; choose an RGB picture.");
  assert.equal(photoProblem("turned.jpg", { problem: "exif_turned" }), "turned.jpg is turned by its EXIF orientation; rotate it and choose it again.");
  assert.equal(photoProblem("cut.jpg", { problem: "cut" }), "cut.jpg is cut off or damaged; choose a whole picture.");
  assert.equal(photoProblem("x.jpg", { problem: "copy_failed" }), COPY_ERROR);
  assert.equal(photoProblem("x.jpg", { problem: "unreadable" }), "That file could not be read. Check it and choose it again.");
});

test("a picture must have its image data: JPEG reaches SOS and a scan ending in EOI, PNG a non-empty IDAT; else cut", () => {
  const d = dir();
  // A real JPEG cut right after its SOF segment (no SOS, no picture data).
  const real = readFileSync(realPhoto);
  const at = real.indexOf(Buffer.from([0xff, 0xc0]));
  const sofEnd = at + 2 + real.readUInt16BE(at + 2);
  assert.deepEqual(add(d, real.subarray(0, sofEnd), "cut after sof.jpg"), { ok: false, problem: "cut" });
  // SOI + SOF + EOI and nothing else: a header and an end, no picture.
  const sof = Buffer.alloc(6 + 9); sof[0] = 8; sof.writeUInt16BE(256, 1); sof.writeUInt16BE(256, 3); sof[5] = 3;
  const bodyless = Buffer.concat([Buffer.from([0xff, 0xd8]), jpegSegment(0xc0, sof), Buffer.from([0xff, 0xd9])]);
  assert.deepEqual(add(d, bodyless, "sof and eoi.jpg"), { ok: false, problem: "cut" });
  // PNG with IHDR and IEND but no IDAT; and one with an empty IDAT.
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(256, 0); ihdr.writeUInt32BE(256, 4); ihdr[8] = 8; ihdr[9] = 6;
  assert.deepEqual(add(d, Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IEND", Buffer.alloc(0))]), "no idat.png"), { ok: false, problem: "cut" });
  assert.deepEqual(add(d, Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), chunk("IDAT", Buffer.alloc(0)), chunk("IEND", Buffer.alloc(0))]), "empty idat.png"), { ok: false, problem: "cut" });
  // A JPEG whose scan does not end in EOI is cut; the good ones are taken.
  const okJpeg = jpeg({ w: 256 });
  assert.deepEqual(add(d, okJpeg.subarray(0, okJpeg.length - 2), "no eoi.jpg"), { ok: false, problem: "cut" });
  assert.equal(add(d, okJpeg, "good.jpg").ok, true);
  assert.equal(add(d, png({ w: 256 }), "good.png").ok, true);
});

test("by its content, not the ending: JPG or PNG, the size from the header, square 128 to 1024 px, at most 500 KB", () => {
  const d = dir();
  assert.deepEqual([add(d, png({ w: 256 })).kind, add(d, png({ w: 256 })).width], ["png", 256]);
  assert.equal(add(d, jpeg({ w: 512 })).kind, "jpg");
  assert.equal(add(d, png({ w: 128 })).ok, true, "128 px the least");
  assert.equal(add(d, png({ w: 1024 })).ok, true, "1024 px the most");
  assert.deepEqual(add(d, png({ w: 2048 })), { ok: false, problem: "too_big_px", width: 2048, height: 2048 });
  assert.deepEqual(add(d, png({ w: 64 })), { ok: false, problem: "too_small", width: 64, height: 64 });
  assert.deepEqual(add(d, jpeg({ w: 800, h: 600 })), { ok: false, problem: "not_square", width: 800, height: 600 });
  assert.deepEqual(add(d, jpeg({ w: 1500, h: 1500 })), { ok: false, problem: "too_big_px", width: 1500, height: 1500 });
  // The content decides, not the ending.
  assert.equal(add(d, png(), "named .jpg.png").kind, "png");
  assert.equal(add(d, jpeg(), "named .png.jpg").kind, "jpg");
  assert.equal(add(d, png({ extra: [["eXIf", tiff(1)]] })).ok, true, "orientation 1 is upright");
  // Refused for what the content is.
  assert.deepEqual(add(d, jpeg({ comps: 4 })), { ok: false, problem: "cmyk", width: 256, height: 256 });
  assert.deepEqual(add(d, jpeg({ orientation: 6 })), { ok: false, problem: "exif_turned", width: 256, height: 256 });
  assert.deepEqual(add(d, png({ extra: [["eXIf", tiff(3)]] })), { ok: false, problem: "exif_turned", width: 256, height: 256 });
  // A second EXIF with a turned orientation is not hidden by an upright one (and the other way round).
  const hidden = jpeg({ orientation: 1, app: [[0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff(6)])]] });
  assert.deepEqual(add(d, hidden), { ok: false, problem: "exif_turned", width: 256, height: 256 });
  assert.deepEqual(add(d, png({ extra: [["acTL", Buffer.alloc(8)]] })), { ok: false, problem: "animated_png", width: 256, height: 256 });
  assert.deepEqual(add(d, Buffer.from("just words")), { ok: false, problem: "not_image" });
  assert.deepEqual(add(d, Buffer.from("GIF89a\x01\x00\x01\x00", "latin1")), { ok: false, problem: "not_image" });
  assert.deepEqual(add(d, Buffer.alloc(0)), { ok: false, problem: "not_image" });
  // Cut or damaged files.
  const goodPng = png({ w: 256 });
  assert.equal(add(d, goodPng.subarray(0, goodPng.length - 10)).problem, "cut");
  assert.equal(add(d, goodPng.subarray(0, 20)).problem, "cut");
  assert.equal(add(d, goodPng.subarray(0, 30)).problem, "cut");
  const badCrc = png(); badCrc[badCrc.length - 5] ^= 0xff;
  assert.equal(add(d, badCrc).problem, "cut", "a damaged PNG chunk is refused");
  // Over 500 KB is too big, even before it is read as a picture.
  const f = join(d, "over-bytes.png"); writeFileSync(f, Buffer.concat([png({ w: 256 }), Buffer.alloc(MAX_BYTES)]));
  assert.deepEqual(run("add", f, join(d, "out-over")), { ok: false, problem: "too_big" });
  assert.deepEqual(run("add", join(d, "gone.jpg"), join(d, "out-gone")), { ok: false, problem: "unreadable" });
});

test("add: copies under meoworc-avatar-<hash>.<jpg|png>, metadata removed, ICC kept, the same picture once", () => {
  const d = dir(), folder = join(d, "avatars");
  const tagged = png({ w: 256, extra: [["tEXt", Buffer.from("Author\0Mia", "latin1")], ["iTXt", Buffer.from("Comment\0hi", "latin1")], ["tIME", Buffer.alloc(7)], ["eXIf", tiff(1)], ["iCCP", Buffer.from("profile\0", "latin1")]] });
  const src = join(d, "My photo with spaces.png"); writeFileSync(src, tagged);
  const res = run("add", src, folder);
  assert.equal(res.ok, true); assert.equal(res.kind, "png"); assert.equal(res.existed, false);
  assert.match(res.file, OWN_NAME);
  assert.equal(res.file, `meoworc-avatar-${res.hash}.png`);
  const copy = readFileSync(join(folder, res.file));
  assert.deepEqual(pngChunks(copy), ["IHDR", "iCCP", "IDAT", "IEND"], "text, time and EXIF chunks go; the ICC profile stays");
  assert.equal(res.width, 256);
  // The same picture again (another name, other metadata): the same copy, once.
  const again = join(d, "same again.png"); writeFileSync(again, png({ w: 256, extra: [["tEXt", Buffer.from("Other\0x", "latin1")], ["iCCP", Buffer.from("profile\0", "latin1")]] }));
  const dup = run("add", again, folder);
  assert.deepEqual([dup.ok, dup.file, dup.existed], [true, res.file, true]);
  assert.equal(readdirSync(folder).length, 1, "the same picture is one copy");
  // A JPEG keeps its scan data byte for byte, the ICC profile, and loses EXIF, Photoshop/IPTC and comments.
  const photo = jpeg({ w: 300, orientation: 1, app: [[0xe2, Buffer.from("ICC_PROFILE\0colours", "latin1")], [0xed, Buffer.from("Photoshop 3.0\0stuff", "latin1")], [0xfe, Buffer.from("made by a camera", "latin1")]] });
  const jsrc = join(d, "photo.jpg"); writeFileSync(jsrc, photo);
  const jr = run("add", jsrc, folder);
  assert.equal(jr.ok, true); assert.equal(jr.kind, "jpg");
  const jcopy = readFileSync(join(folder, jr.file));
  assert.deepEqual(segments(jcopy), ["e0", "e2", "c0", "SOS"], "JFIF, the ICC profile and the tables stay; EXIF, Photoshop and comments go");
  assert.ok(jcopy.includes(Buffer.from("ICC_PROFILE\0colours", "latin1")), "the colour profile is kept");
  assert.ok(!jcopy.includes(Buffer.from("Photoshop 3.0")), "the Photoshop part is gone");
  assert.deepEqual(jcopy.subarray(jcopy.indexOf(Buffer.from([0xff, 0xda]))), photo.subarray(photo.indexOf(Buffer.from([0xff, 0xda]))), "the picture's scan data is untouched");
  assert.equal(run("add", jsrc, folder).existed, true);
  // Refused files are not copied.
  const bad = join(d, "print.jpg"); writeFileSync(bad, jpeg({ comps: 4 }));
  assert.deepEqual(run("add", bad, folder), { ok: false, problem: "cmyk", width: 256, height: 256 });
  const notes = join(d, "notes.txt"); writeFileSync(notes, "words");
  assert.deepEqual(run("add", notes, folder), { ok: false, problem: "not_image" });
  assert.equal(readdirSync(folder).length, 2, "only the two good pictures are in the folder");
  const odd = join(d, "Mïa's photo (1).png"); writeFileSync(odd, png({ w: 129 }));
  assert.equal(run("add", odd, folder).ok, true);
});

test("prune: only our own copies and our leftover .part files, never a shipped file, a symlink or the person's own", () => {
  const d = dir(), folder = join(d, "avatars"); mkdirSync(folder);
  const a = ownName("aaaaaaaaaaaaaaaa", "jpg"), b = ownName("bbbbbbbbbbbbbbbb", "png");
  writeFileSync(join(folder, a), "a"); writeFileSync(join(folder, b), "b");
  const part = `.${ownName("eeeeeeeeeeeeeeee", "jpg")}.4321.part`;
  writeFileSync(join(folder, part), "half a copy");
  writeFileSync(join(folder, "worker-1.jpg"), "shipped, not ours to touch");
  writeFileSync(join(folder, "my own picture.jpg"), "the person's");
  writeFileSync(join(folder, "meoworc-needs-you-0123abcd.mp3"), "not an avatar");
  writeFileSync(join(folder, ".someone else.part"), "not our part");
  if (!WIN) { writeFileSync(join(d, "elsewhere"), "target"); symlinkSync(join(d, "elsewhere"), join(folder, ownName("cccccccccccccccc", "jpg"))); }
  assert.deepEqual(run("prune", folder, a), { ok: true, removed: [part, b] });
  assert.ok(existsSync(join(folder, a)));
  assert.ok(existsSync(join(folder, "worker-1.jpg")) && existsSync(join(folder, "my own picture.jpg")), "never a shipped or personal file");
  assert.ok(existsSync(join(folder, "meoworc-needs-you-0123abcd.mp3")), "never another mod's file");
  assert.ok(existsSync(join(folder, ".someone else.part")), "never another part file");
  if (!WIN) assert.ok(existsSync(join(folder, ownName("cccccccccccccccc", "jpg"))), "never a symlink");
  // Keep names compare without case (as sounds.py does for Windows); a copy with another case in its name is not ours.
  writeFileSync(join(folder, b), "b");
  const upperNamed = ownName("dddddddddddddddd", "jpg").toUpperCase();
  writeFileSync(join(folder, upperNamed), "odd");
  assert.deepEqual(run("prune", folder, a.toUpperCase()).removed, [b], "the keep name a, written in another case, still keeps a; b goes");
  assert.ok(existsSync(join(folder, upperNamed)), "a file whose name is not one of our names is never touched");
  assert.deepEqual(run("prune", join(d, "no such folder"), a), { ok: true, removed: [] });
});

test("copies.py works without the signal alarm, as on Windows, and reads a bounded head", () => {
  const r = python(["-c", `
import signal, sys
if hasattr(signal, "SIGALRM"): del signal.SIGALRM
sys.path.insert(0, ${JSON.stringify(dirname(script))})
import copies
print(copies.read_head(${JSON.stringify(realPhoto)}, 4).hex())
`]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), readFileSync(realPhoto).subarray(0, 5).toString("hex"), "at most max + 1 bytes");
});
