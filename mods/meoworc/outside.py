"""What jira.py and slack.py share: problems, a time limit, and hiding what is secret."""
import json, os, signal

LIMIT = float(os.environ.get("MEOWORC_LIMIT") or 40)  # seconds, for everything
CONFIG = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
secrets = []


class Problem(Exception):
    """`sure`: it is certain that nothing was posted."""
    def __init__(self, code, detail="", sure=True):
        super().__init__(code)
        self.code, self.detail, self.sure = code, detail, sure


late = Problem("time")  # raised when the time is up; who posts something sets `sure` to False first


def private(path):
    """Hands a key file back only when only the person can read it. Corrects a wrong mode once;
    when that fails, the file is removed and the person is told."""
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


def run(work, args):
    """Prints what `work` gives, or its problem, as JSON. Always ends in time."""
    def ring(*_):
        raise late
    signal.signal(signal.SIGALRM, ring)
    signal.setitimer(signal.ITIMER_REAL, LIMIT)
    try:
        answer = {"ok": True, **work(args)}
    except Problem as p:
        answer = {"ok": False, "problem": p.code, "detail": hide(p.detail), "sure": p.sure}
    except Exception as e:  # of an odd answer: only its kind is said, as its text may hold anything
        answer = {"ok": False, "problem": "odd", "detail": type(e).__name__, "sure": late.sure}
    signal.setitimer(signal.ITIMER_REAL, 0)
    print(json.dumps(answer), flush=True)
    os._exit(0)  # without waiting for calls that are still open
