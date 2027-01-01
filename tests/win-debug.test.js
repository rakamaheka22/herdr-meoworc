import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { homeEnv, python, WIN } from "./helpers.mjs";
const mods = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
test("debug usage folder (temporary)", () => {
  if (!WIN) { console.log("not windows"); return; }
  const home = mkdtempSync(join(tmpdir(), "bento dbg usage "));
  const folder = join(home, "saved");
  const code = `import os, sys, subprocess, tempfile
sys.path.insert(0, sys.argv[1])
import outside
p = sys.argv[2]
os.makedirs(p, mode=0o700, exist_ok=True)
os.chmod(p, 0o700)
print("cwd", os.getcwd(), "tempdir?", end=" ")
try:
    print(tempfile.gettempdir())
except Exception as e:
    print("ERR", repr(e))
print("sid", repr(outside._current_sid()))
r = outside._icacls(p, "/inheritance:r"); print("inh", r.returncode)
sid = outside._current_sid()
r = outside._icacls(p, "/grant:r", "*" + sid + ":(OI)(CI)F", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"); print("grant", r.returncode)
print("trustees", outside._acl_trustees(p))
d = tempfile.mkdtemp(suffix=".acl"); saved = os.path.join(d, "acl.txt")
outside._icacls(p, "/save", saved)
print("sddl bytes", repr(open(saved, "rb").read()))
q = os.path.join(os.path.dirname(p), "nomode")
os.makedirs(q, exist_ok=True)
print("nomode private", outside._windows_private(q, True))
d2 = tempfile.mkdtemp(suffix=".acl"); s2 = os.path.join(d2, "acl.txt")
outside._icacls(q, "/save", s2)
print("nomode sddl", repr(open(s2, "rb").read()))
print("private", outside._windows_private(p, True))
`;
  const r = python(["-c", code, mods, folder], { env: { ...homeEnv(home), XDG_CONFIG_HOME: home }, encoding: "utf8" });
  console.log("STDOUT", r.stdout); console.log("STDERR", r.stderr);
});
