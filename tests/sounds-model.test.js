import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COPY_ERROR, MISSING_NOTE, NOT_MP3, READ_ERROR, SAVE_ERROR, SOUND_ROLES, TOO_BIG, baseName, problemSentence,
  relativeToHome, resolveSound, soundFolder,
} from "../mods/meoworc/sounds-model.js";

test("the two sounds are Herdr's blocked and done, named app-kit-like for their rows", () => {
  assert.deepEqual(SOUND_ROLES, [["blocked", "Needs you", "needs-you"], ["done", "Done", "done"]]);
});

test("problem sentences are clear and single, one per failure", () => {
  assert.equal(problemSentence("too_big"), TOO_BIG);
  assert.equal(problemSentence("not_mp3"), NOT_MP3);
  assert.equal(problemSentence("copy_failed"), COPY_ERROR);
  assert.equal(problemSentence("unreadable"), READ_ERROR);
  assert.equal(problemSentence(undefined), READ_ERROR);
  assert.match(TOO_BIG, /5 MB/);
  assert.match(NOT_MP3, /MP3/);
  assert.match(SAVE_ERROR, /settings\.json/);
  assert.match(MISSING_NOTE, /missing/);
  for (const s of [TOO_BIG, NOT_MP3, READ_ERROR, COPY_ERROR, SAVE_ERROR]) {
    assert.equal(s.includes("\n"), false, "one sentence");
  }
});

test("names and paths for macOS, Linux and Windows (spaces, quotes, non-Latin)", () => {
  assert.equal(soundFolder("/Users/mia/.config/herdr-app"), "/Users/mia/.config/herdr-app/sounds");
  assert.equal(soundFolder("C:/Users/Mia/AppData/Roaming/herdr-app/"), "C:/Users/Mia/AppData/Roaming/herdr-app/sounds");
  assert.equal(baseName("/Users/mia/My Sounds/My chime '1' – 钟.mp3"), "My chime '1' – 钟.mp3");
  assert.equal(baseName("C:\\Users\\Mia\\Sounds\\chime 2.mp3"), "chime 2.mp3");
  assert.equal(baseName("plain.mp3"), "plain.mp3");
  const home = "/Users/mia/.config/herdr-app";
  assert.equal(resolveSound(home, "sounds/a.mp3"), `${home}/sounds/a.mp3`, "relative sits in the app's folder, as Herdr reads it");
  assert.equal(resolveSound(home, "/opt/sounds/a.mp3"), "/opt/sounds/a.mp3", "an absolute path stays as written");
  assert.equal(resolveSound("C:/Users/Mia/AppData/Roaming/herdr-app", "sounds/x.mp3"), "C:/Users/Mia/AppData/Roaming/herdr-app/sounds/x.mp3");
  assert.equal(resolveSound(home, "C:\\Users\\Mia\\zap.mp3"), "C:\\Users\\Mia\\zap.mp3", "a Windows path stays a Windows path");
  assert.equal(resolveSound(home, "\\\\server\\share\\zap.mp3"), "\\\\server\\share\\zap.mp3");
  assert.equal(relativeToHome(home, `${home}/sounds/x.mp3`), "sounds/x.mp3");
  assert.equal(relativeToHome("C:/Users/Mia/App/", "C:\\Users\\Mia\\App\\sounds\\x.mp3"), "sounds/x.mp3");
  assert.equal(relativeToHome("C:/Users/Mia/App", "c:\\users\\mia\\app\\SOUNDS\\X.MP3"), "SOUNDS/X.MP3", "Windows paths are compared without case, and the name keeps its case");
  assert.equal(relativeToHome("C:/Users/Mia/App", "D:\\Users\\Mia\\App\\sounds\\x.mp3"), null, "another drive is outside");
  assert.equal(relativeToHome(home, "/users/mia/.config/herdr-app/sounds/x.mp3"), null, "elsewhere paths are compared with case");
  assert.equal(relativeToHome(home, "/elsewhere/sounds/x.mp3"), null, "a file outside the app's folder is not ours");
});
