"""What jira.py and slack.py share: problems, a time limit, and hiding what is secret."""
import json, os, signal

LIMIT = float(os.environ.get("MODERN_BENTO_LIMIT") or 40)  # seconds, for everything
CONFIG = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
secrets = []


class Problem(Exception):
    """`sure`: it is certain that nothing was posted."""
    def __init__(self, code, detail="", sure=True):
        super().__init__(code)
        self.code, self.detail, self.sure = code, detail, sure


late = Problem("time")  # raised when the time is up; who posts something sets `sure` to False first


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
