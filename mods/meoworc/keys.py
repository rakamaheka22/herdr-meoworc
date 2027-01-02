#!/usr/bin/env python3
"""Keeps Jira's and Slack's keys in private files, and says where each source is.

  keys.py status                    where each service's source is, and whether uvx is installed
  keys.py draft <jira|slack>        makes an empty private draft, replacing an old one
  keys.py keep <jira|slack>         merges the draft over the saved file, then deletes the draft
  keys.py drop [jira|slack]         deletes both drafts, or only that service's draft
  keys.py sweep [seconds]           deletes drafts older than that (300 s by default): leftovers of a crash
  keys.py remove <jira|slack>       deletes that service's saved file and draft

Prints JSON. A token is never printed, kept in an argument or left readable by others.
"""
import json, os, re, shutil, sys, tempfile, time
sys.dont_write_bytecode = True  # Herdr reloads the mod when a file appears in it
from outside import CONFIG, Problem, folder_private, merge, private, private_ok, run

FOLDER = os.path.join(CONFIG, "meoworc")
SERVICES = ("jira", "slack")


def saved_path(service):
    return os.path.join(FOLDER, f"{service}.json")


def draft_path(service):
    return os.path.join(FOLDER, f"{service}.draft.json")


def make_folder():
    try:
        os.makedirs(FOLDER, exist_ok=True)
    except OSError:
        raise Problem("private")
    folder_private(FOLDER)


URL = re.compile(r"https://[a-z0-9.-]+(:\d+)?(/[^\s@]*)?", re.I)


def read_key(path):
    """(value, broken): the JSON object, or broken when it is not one.
    A file that cannot be read at all (an OSError) stays a problem: it is never replaced silently."""
    try:
        with open(path, encoding="utf-8") as f:
            value = json.load(f)
    except OSError:
        raise Problem("unreadable")
    except ValueError:
        return None, True
    if not isinstance(value, dict):
        return None, True
    return value, False


def complete(service, added):
    """Whether the draft by itself is a whole key file: Jira's address, name and key, or Slack's key."""
    token = added.get("token")
    if not isinstance(token, str) or not token.strip():
        return False
    if service == "jira":
        url, username = added.get("url"), added.get("username")
        return isinstance(url, str) and bool(URL.fullmatch(url.strip().rstrip("/"))) and isinstance(username, str) and bool(username.strip())
    return True


def opencode_jira():
    """Where the OpenCode settings point Jira to, or None. Broken settings still count as a source."""
    path = os.path.join(CONFIG, "opencode", "opencode.json")
    try:
        with open(path, encoding="utf-8") as f:
            settings = json.load(f)
    except FileNotFoundError:
        return None
    except OSError:
        return "opencode"
    except ValueError:
        return "opencode"
    servers = settings.get("mcp") if isinstance(settings, dict) else None
    for e in (servers.values() if isinstance(servers, dict) else []):
        env = e.get("environment") if isinstance(e, dict) else None
        if not isinstance(env, dict) or not env.get("JIRA_URL"):
            continue
        return None if e.get("enabled") is False else "opencode"
    return None


def keywords(c):
    """Whether a watcher has something to watch for: keywords, or groups in mentionGroups."""
    watch = c.get("watch") if isinstance(c, dict) else None
    if not isinstance(watch, dict):
        return False
    return any(isinstance(watch.get(key), list) and any(isinstance(w, str) and w.strip() for w in watch[key]) for key in ("keywords", "mentionGroups"))


def status_json():
    """Only where a source is, never what is in it. A broken source is still named.
    `rights` says, for an own file, whether only the person can read it right now (read only, nothing changed)."""
    jira_rights = slack_rights = None
    if os.path.exists(saved_path("jira")):
        jira = "own"
        jira_rights = private_ok(saved_path("jira"))
    else:
        jira = opencode_jira()

    words = False
    if os.path.exists(saved_path("slack")):
        slack = "own"
        slack_rights = private_ok(saved_path("slack"))
        try:
            with open(saved_path("slack"), encoding="utf-8") as f:
                words = keywords(json.load(f))
        except (OSError, ValueError):
            words = False
    elif os.path.exists(os.path.join(CONFIG, "slack-watch", "config.json")):
        slack = "watch"
        try:
            with open(os.path.join(CONFIG, "slack-watch", "config.json"), encoding="utf-8") as f:
                words = keywords(json.load(f))
        except (OSError, ValueError):
            words = False
    else:
        slack = None
    return {"jira": jira, "slack": slack, "rights": {"jira": jira_rights, "slack": slack_rights}, "words": words, "tools": {"uvx": shutil.which("uvx") is not None}}


def make_draft(service):
    make_folder()
    path = draft_path(service)
    try:
        if os.path.lexists(path):
            os.remove(path)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        os.close(fd)
        private(path)
    except OSError:
        raise Problem("private")
    return {"path": path}


def keep(service):
    draft = draft_path(service)
    if not os.path.lexists(draft):
        raise Problem("draft")
    private(draft)
    added, bad = read_key(draft)
    if bad:
        raise Problem("draft")
    saved = saved_path(service)
    old, broken = {}, False
    if os.path.lexists(saved):
        private(saved)
        old, broken = read_key(saved)
        old = old or {}
    if broken:
        # A broken file is no use: only a draft that is whole by itself may take its place.
        if not complete(service, added):
            raise Problem("own-settings")
        merged = dict(added)
    else:
        merged = merge(old, added)
    token = merged.get("token")
    if isinstance(token, str):
        token = merged["token"] = token.strip()
    if not isinstance(token, str) or not token:
        raise Problem("token", "own")
    make_folder()
    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(dir=FOLDER, prefix=".tmp-")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(merged, f)
        private(tmp)
        os.replace(tmp, saved)
        tmp = None
    except OSError:
        raise Problem("odd", "The file could not be saved.")
    finally:
        if tmp:
            try:
                os.remove(tmp)
            except OSError:
                pass
    try:
        os.remove(draft)
    except OSError:
        pass
    return {"path": saved}


def drop(service=None):
    """Deletes the drafts: one service's when named, else both. Never touches a saved key."""
    for name in (SERVICES if service is None else (service,)):
        path = draft_path(name)
        if os.path.lexists(path):
            try:
                os.remove(path)
            except OSError:
                raise Problem("private")
    return {}


def sweep(seconds):
    """Deletes drafts older than `seconds`: left behind by a crash or a power loss. A Setup open in another
    copy has just written its draft, so a young draft stays. Never touches a saved key, and a failure
    is silent at the start: it must not stop anything."""
    cutoff = time.time() - seconds
    for name in SERVICES:
        path = draft_path(name)
        try:
            if os.lstat(path).st_mtime < cutoff:
                os.remove(path)
        except OSError:
            pass
    return {"swept": True}


def remove(service):
    for path in (saved_path(service), draft_path(service)):
        if os.path.lexists(path):
            try:
                os.remove(path)
            except OSError:
                raise Problem("private")
    return {"removed": service}


def main(args):
    if args == ["status"]:
        return status_json()
    if len(args) == 2 and args[0] == "draft" and args[1] in SERVICES:
        return make_draft(args[1])
    if len(args) == 2 and args[0] == "keep" and args[1] in SERVICES:
        return keep(args[1])
    if args == ["sweep"]:
        return sweep(300)
    if len(args) == 2 and args[0] == "sweep" and args[1].isdigit() and int(args[1]) > 0:
        return sweep(int(args[1]))
    if args == ["drop"]:
        return drop()
    if len(args) == 2 and args[0] == "drop" and args[1] in SERVICES:
        return drop(args[1])
    if len(args) == 2 and args[0] == "remove" and args[1] in SERVICES:
        return remove(args[1])
    raise Problem("said", "Use: keys.py status | draft <jira|slack> | keep <jira|slack> | drop [jira|slack] | sweep [seconds] | remove <jira|slack>")


if __name__ == "__main__":
    run(main, sys.argv[1:])
