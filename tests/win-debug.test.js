import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { python, WIN } from "./helpers.mjs";
const mods = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
test("debug rights (temporary)", () => {
  if (!WIN) { console.log("not windows"); return; }
  const dir = mkdtempSync(join(tmpdir(), "bento dbg "));
  const code = `import os, sys, subprocess, tempfile
sys.path.insert(0, sys.argv[1])
import outside
print("os.name", os.name, "SYS32", outside._SYS32, "icacls exists", os.path.exists(outside._ICACLS), "whoami exists", os.path.exists(outside._WHOAMI))
print("sid", repr(outside._current_sid()))
p = sys.argv[2]
r = outside._icacls(p, "/inheritance:r"); print("inh", r.returncode, r.stderr[:200])
sid = outside._current_sid()
r = outside._icacls(p, "/grant:r", "*" + sid + ":(OI)(CI)F", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"); print("grant", r.returncode, r.stdout[:300], r.stderr[:300])
d = tempfile.mkdtemp(); s = os.path.join(d, "acl.txt")
r = outside._icacls(p, "/save", s); print("save", r.returncode, r.stdout[:200], r.stderr[:200])
if os.path.exists(s):
    raw = open(s, "rb").read()
    print("raw", len(raw), raw[:160])
print("trustees", outside._acl_trustees(p))
print("private", outside._windows_private(p, True))
`;
  const r = python(["-c", code, mods, dir], { encoding: "utf8" });
  console.log("STDOUT", r.stdout); console.log("STDERR", r.stderr);
});
