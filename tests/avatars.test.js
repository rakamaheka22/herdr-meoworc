// avatars.py (worker photos checked by their content, copied under a name from their hash with metadata removed,
// sweeping only our own copies) and avatar-model.js (the list, its paths and the refusal sentences).
// No Herdr window is opened.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { python, WIN } from "./helpers.mjs";
import { jpeg, jpegSegment, png, pngChunks, SCAN, segments, tiff } from "./stand-ins/pictures.mjs";
import { ORIGINAL_PHOTOS, WORKER_PHOTOS } from "../mods/meoworc/names.js";
import {
  COPY_ERROR, FULL_LIST, KEEP_ONE, MAX_BYTES, MAX_PHOTOS, MAX_PX, MIN_PX, OWN_NAME, PHOTO_NOTE, PHOTO_RULE, avatarsFolder,
  isBuiltinPhoto, isOwnPhoto, ownIn, ownName, photoPath, photoProblem, photosFrom, stateFrom,
} from "../mods/meoworc/avatar-model.js";

const script = fileURLToPath(new URL("../mods/meoworc/avatars.py", import.meta.url));
const run = (...args) => {
  const r = python([script, ...args]);
  assert.equal(r.status, 0, `avatars.py ${args[0]} exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
};
const dir = () => mkdtempSync(join(tmpdir(), "bento avatars "));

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
  // No saved list (or a broken one): the original ten.
  for (const raw of [undefined, null, {}, { photos: [] }, { photos: "x" }]) assert.deepEqual(photosFrom(raw), ORIGINAL_PHOTOS, JSON.stringify(raw));
  assert.deepEqual(photosFrom({ photos: ["cat", "worker-2", "evil.js", 5] }), ["worker-2"], "only real photos are kept");
  const own = ownName("0123456789abcdef", "jpg"), ownPng = ownName("fedcba9876543210", "png");
  assert.equal(own, "meoworc-avatar-0123456789abcdef.jpg");
  assert.equal(ownPng, "meoworc-avatar-fedcba9876543210.png");
  assert.ok(OWN_NAME.test(own) && isOwnPhoto(own) && isOwnPhoto(ownPng));
  for (const bad of ["worker-1", "meoworc-avatar-xyz.jpg", "meoworc-avatar-0123456789abcdef.gif", "../x.jpg", "meoworc-needs-you-0123abcd.mp3"]) assert.equal(isOwnPhoto(bad), false, bad);
  // The list from shared state: valid photos in order, once each.
  assert.deepEqual(photosFrom({ photos: ["worker-3", own, "worker-3", "cat", "worker-1", own] }), ["worker-3", own, "worker-1"]);
  assert.deepEqual(stateFrom(["worker-3", own, "cat", "nope"]), { photos: ["worker-3", own] });
  assert.deepEqual(ownIn(["worker-3", own, ownPng]), [own, ownPng]);
  // Paths for image(): shipped in the mod, own in the app's data, C.A.T's own.
  assert.equal(photoPath("worker-3"), "mods/meoworc/icons/avatars/worker-3.jpg");
  assert.equal(photoPath(own), `data/meoworc/avatars/${own}`);
  assert.equal(photoPath("cat"), "mods/meoworc/icons/avatars/cat.jpg");
  assert.equal(avatarsFolder("/app/"), "/app/data/meoworc/avatars");
  assert.equal(avatarsFolder("C:\\App"), "C:\\App/data/meoworc/avatars");
  // Refusals say the file's name and the reason in plain words.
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

test("check: JPG or PNG by its content, the size from its header, square 128 to 1024 px, at most 500 KB", () => {
  const d = dir();
  const check = (name, bytes) => { const f = join(d, name); writeFileSync(f, bytes); return run("check", f); };
  assert.equal(check("a.png", png({ w: 256 })).ok, true);
  assert.deepEqual([check("a.png", png({ w: 256 })).kind, check("a.png", png({ w: 256 })).width], ["png", 256]);
  assert.equal(check("a.jpg", jpeg({ w: 512 })).kind, "jpg");
  assert.equal(check("edge 128.png", png({ w: 128 })).ok, true, "128 px the least");
  assert.equal(check("edge 1024.png", png({ w: 1024 })).ok, true, "1024 px the most");
  // Size from the header, not from the file's bytes.
  assert.deepEqual(check("big.png", png({ w: 2048 })), { ok: false, problem: "too_big_px", width: 2048, height: 2048 });
  assert.deepEqual(check("small.png", png({ w: 64 })), { ok: false, problem: "too_small", width: 64, height: 64 });
  assert.deepEqual(check("wide.jpg", jpeg({ w: 800, h: 600 })), { ok: false, problem: "not_square", width: 800, height: 600 });
  assert.deepEqual(check("over 1024.jpg", jpeg({ w: 1500, h: 1500 })), { ok: false, problem: "too_big_px", width: 1500, height: 1500 });
  // The content decides, not the ending: a PNG named .jpg and a JPEG named .png are taken, by their real kind.
  assert.equal(check("named .jpg.png", png()).kind, "png");
  assert.equal(check("named .png.jpg", jpeg()).kind, "jpg");
  assert.equal(check("upside.png", png({ extra: [["eXIf", tiff(1)]] })).ok, true, "orientation 1 is upright");
  // Refused for what the content is.
  assert.deepEqual(check("print.jpg", jpeg({ comps: 4 })), { ok: false, problem: "cmyk", width: 256, height: 256 });
  assert.deepEqual(check("turned.jpg", jpeg({ orientation: 6 })), { ok: false, problem: "exif_turned", width: 256, height: 256 });
  assert.deepEqual(check("turned.png", png({ extra: [["eXIf", tiff(3)]] })), { ok: false, problem: "exif_turned", width: 256, height: 256 });
  assert.deepEqual(check("anim.png", png({ extra: [["acTL", Buffer.alloc(8)]] })), { ok: false, problem: "animated_png", width: 256, height: 256 });
  assert.deepEqual(check("notes.txt", Buffer.from("just words")), { ok: false, problem: "not_image" });
  assert.deepEqual(check("gif.gif", Buffer.from("GIF89a\x01\x00\x01\x00", "latin1")), { ok: false, problem: "not_image" });
  assert.deepEqual(check("empty.png", Buffer.alloc(0)), { ok: false, problem: "not_image" });
  // Cut or damaged files.
  const goodPng = png({ w: 256 }), goodJpeg = jpeg({ w: 256 });
  assert.equal(check("cut-png.png", goodPng.subarray(0, goodPng.length - 10)).problem, "cut");
  assert.equal(check("cut-png-header.png", goodPng.subarray(0, 20)).problem, "cut", "cut in the header");
  assert.equal(check("cut-jpeg.jpg", goodJpeg.subarray(0, goodJpeg.length - 2)).problem, "cut");
  assert.equal(check("cut-jpeg-mid.jpg", goodJpeg.subarray(0, 30)).problem, "cut");
  const badCrc = png(); badCrc[badCrc.length - 5] ^= 0xff;
  assert.equal(check("damaged.png", badCrc).problem, "cut", "a damaged PNG chunk is refused");
  // Over 500 KB is too big, even before it is read as a picture.
  const big = join(d, "over-bytes.png"); writeFileSync(big, Buffer.concat([png({ w: 256 }), Buffer.alloc(MAX_BYTES)]));
  assert.deepEqual(run("check", big), { ok: false, problem: "too_big" });
  assert.deepEqual(run("check", join(d, "gone.jpg")), { ok: false, problem: "unreadable" });
});

test("add: copies under meoworc-avatar-<hash>.<jpg|png>, metadata removed, the same picture once", () => {
  const d = dir(), folder = join(d, "avatars");
  const tagged = png({ w: 256, extra: [["tEXt", Buffer.from("Author\0Mia", "latin1")], ["iTXt", Buffer.from("Comment\0hi", "latin1")], ["tIME", Buffer.alloc(7)], ["eXIf", tiff(1)]] });
  const src = join(d, "My photo with spaces.png"); writeFileSync(src, tagged);
  const res = run("add", src, folder);
  assert.equal(res.ok, true); assert.equal(res.kind, "png"); assert.equal(res.existed, false);
  assert.match(res.file, OWN_NAME);
  assert.equal(res.file, `meoworc-avatar-${res.hash}.png`);
  const copy = readFileSync(join(folder, res.file));
  assert.deepEqual(pngChunks(copy), ["IHDR", "IDAT", "IEND"], "text, time and EXIF chunks are removed from the copy");
  assert.equal(res.width, 256);
  // The same picture again (another name, other metadata): the same copy, once.
  const again = join(d, "same again.png"); writeFileSync(again, png({ w: 256, extra: [["tEXt", Buffer.from("Other\0x", "latin1")]] }));
  const dup = run("add", again, folder);
  assert.deepEqual([dup.ok, dup.file, dup.existed], [true, res.file, true]);
  assert.equal(readdirSync(folder).length, 1, "the same picture is one copy");
  // A JPEG keeps its scan data byte for byte and loses EXIF, Photoshop/IPTC and comments.
  const photo = jpeg({ w: 300, orientation: 1, app: [[0xed, Buffer.from("Photoshop 3.0\0stuff", "latin1")], [0xfe, Buffer.from("made by a camera", "latin1")], [0xe2, Buffer.alloc(20)]] });
  const jsrc = join(d, "photo.jpg"); writeFileSync(jsrc, photo);
  const jr = run("add", jsrc, folder);
  assert.equal(jr.ok, true); assert.equal(jr.kind, "jpg");
  const jcopy = readFileSync(join(folder, jr.file));
  assert.deepEqual(segments(jcopy), ["e0", "c0", "SOS"], "JFIF and the tables stay; EXIF, Photoshop, ICC and comments go");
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

test("prune and discard: only our own copies, never a shipped file, a symlink or the person's own", () => {
  const d = dir(), folder = join(d, "avatars"); mkdirSync(folder);
  const a = ownName("aaaaaaaaaaaaaaaa", "jpg"), b = ownName("bbbbbbbbbbbbbbbb", "png");
  writeFileSync(join(folder, a), "a"); writeFileSync(join(folder, b), "b");
  writeFileSync(join(folder, "worker-1.jpg"), "shipped, not ours to touch");
  writeFileSync(join(folder, "my own picture.jpg"), "the person's");
  writeFileSync(join(folder, "meoworc-needs-you-0123abcd.mp3"), "not an avatar");
  if (!WIN) { writeFileSync(join(d, "elsewhere"), "target"); symlinkSync(join(d, "elsewhere"), join(folder, ownName("cccccccccccccccc", "jpg"))); }
  assert.deepEqual(run("prune", folder, a), { ok: true, removed: [b] });
  assert.ok(existsSync(join(folder, a)));
  assert.ok(existsSync(join(folder, "worker-1.jpg")) && existsSync(join(folder, "my own picture.jpg")), "never a shipped or personal file");
  assert.ok(existsSync(join(folder, "meoworc-needs-you-0123abcd.mp3")), "never another mod's file");
  if (!WIN) assert.ok(existsSync(join(folder, ownName("cccccccccccccccc", "jpg"))), "never a symlink");
  // Keep names compare without case (as sounds.py does for Windows); a copy with another case in its name is not ours.
  writeFileSync(join(folder, b), "b");
  const upperNamed = ownName("dddddddddddddddd", "jpg").toUpperCase();
  writeFileSync(join(folder, upperNamed), "odd");
  const kept = run("prune", folder, a.toUpperCase());
  assert.deepEqual(kept.removed, [b], "the keep name a, written in another case, still keeps a; b goes");
  assert.ok(existsSync(join(folder, upperNamed)), "a file whose name is not one of our names is never touched");
  // discard deletes exactly the named own copies.
  writeFileSync(join(folder, b), "b"); writeFileSync(join(folder, "keep me.jpg"), "x");
  assert.deepEqual(run("discard", folder, a, b, "worker-1.jpg", "nope.jpg"), { ok: true, removed: [a, b] });
  assert.ok(existsSync(join(folder, "keep me.jpg")) && existsSync(join(folder, "worker-1.jpg")));
  // A missing folder is fine.
  assert.deepEqual(run("prune", join(d, "no such folder"), a), { ok: true, removed: [] });
});
