"""What jira.py and slack.py share: problems, a time limit, and hiding what is secret."""
import json, os, re, shutil, signal, subprocess, sys, tempfile, threading
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except (OSError, ValueError):
            pass

LIMIT = float(os.environ.get("MEOWORC_LIMIT") or 40)  # seconds, for everything
CONFIG = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
secrets = []
children = []  # programs started that the time limit must end with us
_answer = threading.Lock()
_printed = False


class Problem(Exception):
    """`sure`: it is certain that nothing was posted."""
    def __init__(self, code, detail="", sure=True):
        super().__init__(code)
        self.code, self.detail, self.sure = code, detail, sure


late = Problem("time")  # raised when the time is up; who posts something sets `sure` to False first


_WIN_SID = None
_WINDIR = os.environ.get("SystemRoot") or os.environ.get("WINDIR") or ((os.environ.get("SystemDrive") or "C:") + "\\Windows")
_SYS32 = os.path.join(_WINDIR, "System32")
# The full paths: Git's own whoami would be found first on PATH and knows no /user.
_WHOAMI = os.path.join(_SYS32, "whoami.exe")
_ICACLS = os.path.join(_SYS32, "icacls.exe")


def _current_sid():
    global _WIN_SID
    if _WIN_SID is None:
        try:
            out = subprocess.run([_WHOAMI, "/user", "/fo", "csv", "/nh"], capture_output=True, text=True, errors="replace").stdout
            m = re.search(r"S-\d+(?:-\d+)+", out)
            _WIN_SID = m.group(0) if m else ""
        except OSError:
            _WIN_SID = ""
    return _WIN_SID


def _icacls(*args):
    try:
        return subprocess.run([_ICACLS, *args], capture_output=True)  # bytes: its words differ by language
    except OSError:
        return None


def _sddl_line(text):
    """The SDDL line of an icacls /save file, chosen by its shape: D:, flags, then "(" or the end.
    A saved path on drive D: also begins with D:, so it is not taken for the SDDL line."""
    for line in text.splitlines():
        line = line.strip()
        if re.match(r"^D:[A-Za-z]*(?:\(|$)", line):
            return line
    return ""


def _acl_trustees(path):
    """The trustees of a path's ACL, read back with icacls /save, or None when it cannot be read."""
    folder = tempfile.mkdtemp(suffix=".acl")
    saved = os.path.join(folder, "acl.txt")
    try:
        r = _icacls(path, "/save", saved)
        if r is None or r.returncode != 0:
            return None
        with open(saved, "rb") as f:
            raw = f.read()
    except OSError:
        return None
    finally:
        _remove(saved)
        try:
            os.rmdir(folder)
        except OSError:
            pass
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = raw.decode("utf-16", errors="replace")
    elif b"\x00" in raw[:40]:  # icacls writes UTF-16 LE without a byte order mark
        text = raw.decode("utf-16-le", errors="replace")
    else:
        text = raw.decode("utf-8", errors="replace")
    sddl = _sddl_line(text)
    if not sddl:
        return None
    trustees = []
    for ace in re.findall(r"\(([^()]*)\)", sddl):
        parts = ace.split(";")
        if len(parts) < 6 or parts[0].upper() != "A":
            return None
        trustees.append(parts[5].upper())
    return trustees


def _trustees_private(trustees, sid):
    """Whether these trustees are only the person, SYSTEM and Administrators."""
    if not trustees:
        return False
    # In SDDL the built-in Administrator (-500) is written LA, not its SID.
    # OW (Owner Rights) is no one else: it only ever applies to whoever owns the file, which is the person.
    me = sid.upper()
    aliases = [me] + (["LA"] if me.endswith("-500") else [])
    allowed = {*aliases, "S-1-5-18", "SY", "S-1-5-32-544", "BA", "OW", "S-1-3-4"}
    if any(t not in allowed for t in trustees):
        return False
    has = lambda *names: any(n in trustees for n in names)
    return has(*aliases) and has("S-1-5-18", "SY") and has("S-1-5-32-544", "BA")


def _windows_private(path, folder, fix=True):
    """Only the current user, SYSTEM and Administrators (by SID: names differ by language) may read this.
    Read back; False when it is not so. With fix=False it only reads the rights, changing nothing."""
    sid = _current_sid()
    if not sid:
        return False
    if fix:
        grant = "(OI)(CI)F" if folder else "F"
        r = _icacls(path, "/inheritance:r")
        if r is None or r.returncode != 0:
            return False
        r = _icacls(path, "/grant:r", f"*{sid}:{grant}", f"*S-1-5-18:{grant}", f"*S-1-5-32-544:{grant}")
        if r is None or r.returncode != 0:
            return False
    return _trustees_private(_acl_trustees(path), sid)


def private_ok(path):
    """Read-only: whether only the person can read this file right now. Windows checks its ACL; elsewhere its mode."""
    if os.name == "nt":
        return _windows_private(path, False, fix=False)
    try:
        return (os.stat(path).st_mode & 0o777) == 0o600
    except OSError:
        return False


def folder_private(path):
    """The key folder: 0700 on POSIX; on Windows, only the person, SYSTEM and Administrators, handed down to new files."""
    if os.name == "nt":
        if not _windows_private(path, True):
            raise Problem("private")
        return
    try:
        os.chmod(path, 0o700)
    except OSError:
        raise Problem("private")


def private(path):
    """Hands a key file back only when only the person can read it. Corrects a wrong mode once;
    when that fails, the file is removed and the person is told."""
    if os.name == "nt":
        if not _windows_private(path, False):
            _remove(path)
            raise Problem("private")
        return path
    try:
        mode = os.stat(path).st_mode & 0o777
    except OSError:
        _remove(path)
        raise Problem("private")
    if mode != 0o600:
        try:
            os.chmod(path, 0o600)
        except OSError:
            _remove(path)
            raise Problem("private")
    return path


def _remove(path):
    try:
        os.remove(path)
    except OSError:
        pass


def merge(saved, draft):
    """The draft laid over the saved settings. Objects are merged, so words change and the rest stays."""
    out = dict(saved)
    for key, value in draft.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = merge(out[key], value)
        else:
            out[key] = value
    return out


def hide(text):
    for s in secrets:
        text = text.replace(s, "***")
    return " ".join(str(text).split())[:300]


def finish(answer):
    """Prints the one answer. False when an answer was printed already."""
    global _printed
    with _answer:
        if _printed:
            return False
        _printed = True
        print(json.dumps(answer), flush=True)
        return True


def end_child(process):
    """Ends a child program and what it started."""
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            os.killpg(process.pid, signal.SIGKILL)
    except Exception:
        pass


def end_children():
    for process in list(children):
        end_child(process)


def answer_of(work, args):
    try:
        return {"ok": True, **work(args)}
    except Problem as p:
        return {"ok": False, "problem": p.code, "detail": hide(p.detail), "sure": p.sure}
    except Exception as e:  # of an odd answer: only its kind is said, as its text may hold anything
        return {"ok": False, "problem": "odd", "detail": type(e).__name__, "sure": late.sure}


def run(work, args):
    """Prints what `work` gives, or its problem, as JSON. Always ends in time."""
    if hasattr(signal, "SIGALRM") and hasattr(signal, "setitimer"):
        def ring(*_):
            raise late
        signal.signal(signal.SIGALRM, ring)
        signal.setitimer(signal.ITIMER_REAL, LIMIT)
        answer = answer_of(work, args)
        signal.setitimer(signal.ITIMER_REAL, 0)
        finish(answer)
        os._exit(0)  # without waiting for calls that are still open

    # Without an alarm (Windows): a thread prints the same answer once, ends what we started, and ends us.
    def expired():
        finish({"ok": False, "problem": "time", "detail": hide(late.detail), "sure": late.sure})
        end_children()
        os._exit(0)

    timer = threading.Timer(LIMIT, expired)
    timer.daemon = True
    timer.start()
    answer = answer_of(work, args)
    timer.cancel()
    finish(answer)
    os._exit(0)
