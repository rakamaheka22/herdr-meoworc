#!/usr/bin/env python3
"""Reads Jira, posts one comment, or makes one Confluence page, through the mcp-atlassian server in the person's OpenCode settings.

  jira.py search <pages> <fields> <jql>...    up to 50 tickets a page
  jira.py sprint <fields> <jql>                the same, with each ticket's sprints
  jira.py issue <KEY>                         its text and comments
  jira.py comment <KEY> <text>
  jira.py page <SPACE> <title> <file>          a new page from a Markdown file
  jira.py test                                 asks the site who the saved key belongs to; starts nothing

Prints JSON. The settings are read each time; the token is never printed, copied or put in a command.
A key of the person's own, kept in ~/.config/meoworc/jira.json, comes before the OpenCode settings.
"""
import base64, json, os, re, shutil, signal, socket, subprocess, sys, urllib.error, urllib.request
sys.dont_write_bytecode = True  # Herdr reloads the mod when a file appears in it
from outside import CONFIG, LIMIT, Problem, children, end_child, hide, late, merge, private, run, secrets

KEY = re.compile(r"[A-Z][A-Z0-9_]{0,30}-\d{1,9}", re.A)
UNSURE = re.compile(r"\b5\d\d\b|time[d ]*out|gateway|connection|remote end", re.I)
CERTAIN = re.compile(r"\b40[0134]\b|authenticat|unauthori[sz]ed|forbidden|permission|not found|does not exist|unknown tool", re.I)


def filled(value):
    """OpenCode fills {env:NAME} and {file:path} in its settings."""
    value = re.sub(r"\{env:(\w+)\}", lambda m: os.environ.get(m[1], ""), str(value))
    def read(m):
        with open(os.path.expanduser(m[1]), encoding="utf-8") as f:
            return f.read().strip()
    return re.sub(r"\{file:([^}]+)\}", read, value)


MEOWORC = os.path.join(CONFIG, "meoworc")
OWN, DRAFT = os.path.join(MEOWORC, "jira.json"), os.path.join(MEOWORC, "jira.draft.json")


def text(value):
    return value.strip() if isinstance(value, str) else ""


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


def key_fields(value):
    return text(value.get("url")).rstrip("/"), text(value.get("username")), text(value.get("token"))


def complete(value):
    """Whether a draft by itself holds all of Jira's key file: address, name and key."""
    url, username, token = key_fields(value)
    return bool(URL.fullmatch(url)) and bool(username) and bool(token)


def own_key(typed):
    """The person's own key file as (url, username, token), or None when there is none.
    With `typed`, a draft is laid over it first: what was typed now, over what was saved.
    A draft that is whole by itself takes the place of a saved file that is not valid JSON."""
    exists, typed_file = os.path.exists(OWN), typed and os.path.lexists(DRAFT)
    if not exists and not typed_file:
        return None
    saved, broken = {}, False
    if exists:
        private(OWN)
        value, broken = read_key(OWN)
        saved = value or {}
    added = None
    if typed_file:
        private(DRAFT)
        value, bad = read_key(DRAFT)
        if bad:
            raise Problem("draft")
        added = value
    if broken:
        if added is None or not complete(added):
            raise Problem("own-settings")
        saved = added
    elif added is not None:
        saved = merge(saved, added)
    url, username, token = key_fields(saved)
    if not URL.fullmatch(url) or not username:
        raise Problem("own-settings")
    if not token:
        raise Problem("token", "own")
    secrets.append(token)
    return url, username, token


def entry():
    own = own_key(False)
    if own:
        url, username, token = own
        return ["uvx", "mcp-atlassian"], {"JIRA_URL": url, "JIRA_USERNAME": username, "JIRA_API_TOKEN": token}, True
    path = os.path.join(CONFIG, "opencode", "opencode.json")
    try:
        with open(path, encoding="utf-8") as f:
            settings = json.load(f)
    except FileNotFoundError:
        raise Problem("none")
    except (OSError, ValueError):
        raise Problem("settings")
    servers = settings.get("mcp") if isinstance(settings, dict) else None
    for e in (servers.values() if isinstance(servers, dict) else []):
        env = e.get("environment") if isinstance(e, dict) else None
        if not isinstance(env, dict) or not env.get("JIRA_URL"):
            continue
        if e.get("enabled") is False:
            raise Problem("off")
        command = e.get("command")
        if not isinstance(command, list) or not command:
            raise Problem("command")
        try:
            env = {k: filled(v) for k, v in env.items()}
        except OSError:
            raise Problem("settings")
        secrets.extend(sorted((v for k, v in env.items() if k != "JIRA_URL" and len(v) > 5), key=len, reverse=True))
        return [filled(c) for c in command], env, False
    raise Problem("none")


def verdict(text):
    """What an error says: its code, and whether it is certain that nothing was posted."""
    said = re.sub(r"https?://\S+|\b[A-Z][A-Z0-9_]*-\d+\b", " ", text)  # a ticket's number is not an answer's: ABC-404
    if UNSURE.search(said):
        return "said", False
    return "auth" if re.search(r"\b401\b|authenticat|unauthori[sz]ed", said, re.I) else "said", bool(CERTAIN.search(said))


def confluence(env):
    """Fills in Confluence's settings. On Atlassian Cloud it stands beside Jira, with the same account."""
    url = env["JIRA_URL"].rstrip("/")
    if not env.get("CONFLUENCE_URL"):
        if not re.fullmatch(r"https://[a-z0-9-]+\.atlassian\.net", url):
            raise Problem("said", "Confluence is not set up: add CONFLUENCE_URL and its token beside JIRA_URL in your OpenCode settings.")
        env.update(CONFLUENCE_URL=url + "/wiki", CONFLUENCE_USERNAME=env.get("JIRA_USERNAME", ""), CONFLUENCE_API_TOKEN=env.get("JIRA_API_TOKEN", ""))
    env["CONFLUENCE_URL"] = env["CONFLUENCE_URL"].rstrip("/")
    return env["CONFLUENCE_URL"]


class Server:
    def __init__(self, tool, writes, wiki=False):
        self.command, env, self.own = entry()
        if os.name == "nt" and self.command:
            found = shutil.which(self.command[0])  # npm's and uv's shims are .cmd/.exe files there
            if found:
                self.command = [found, *self.command[1:]]
        if self.own:
            late.detail = "own"  # a timeout here is likely uvx still downloading
        self.wiki = confluence(env) if wiki else None
        self.site = env["JIRA_URL"].rstrip("/")
        self.count = 0
        env = {**os.environ, **env, "READ_ONLY_MODE": "false" if writes else "true", "ENABLED_TOOLS": tool, "TZ": "UTC"}
        try:
            # Its own group, so that the server and what it started can be stopped together.
            own_group = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
            self.process = subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, **own_group)
        except OSError:
            raise Problem("program", (self.command[0].split() or [""])[0])  # the rest may hold a token
        children.append(self.process)
        self.tool = tool

    def send(self, message):
        try:
            self.process.stdin.write((json.dumps({"jsonrpc": "2.0", **message}) + "\n").encode())
            self.process.stdin.flush()
        except OSError:
            raise Problem("odd", "the server stopped")

    def ask(self, method, params):
        self.count += 1
        self.send({"id": self.count, "method": method, "params": params})
        for line in self.process.stdout:
            try:
                answer = json.loads(line)
            except ValueError:
                continue
            if isinstance(answer, dict) and answer.get("id") == self.count:
                if "error" in answer:
                    return {"isError": True, "content": [{"text": json.dumps(answer["error"])}]}
                return answer.get("result") or {}
        raise Problem("odd", "the server stopped")

    def open(self):
        self.ask("initialize", {"protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": {"name": "meoworc", "version": "1"}})
        self.send({"method": "notifications/initialized"})

    def call(self, arguments, tool=None):
        result = self.ask("tools/call", {"name": tool or self.tool, "arguments": arguments})
        text = "".join(c.get("text", "") for c in result.get("content", []) if isinstance(c, dict))
        if result.get("isError"):
            code, sure = verdict(text)
            raise Problem(code, "own" if code == "auth" and self.own else text, sure)
        return text

    def stop(self):
        end_child(self.process)
        try:
            children.remove(self.process)
        except ValueError:
            pass


def search(server, pages, fields, jql):
    issues, token = [], None
    for _ in range(pages):
        text = server.call({"jql": jql, "fields": fields, "limit": 50, **({"page_token": token} if token else {})})
        try:
            answer = json.loads(text)
            issues += answer["issues"]
            token = answer.get("next_page_token")
        except (ValueError, KeyError, TypeError, AttributeError):
            raise Problem("odd", "it was not a list of tickets")
        if not token:
            break
    return {"issues": issues, "more": bool(token)}


def sprint_field(server):
    """Each Jira has its own number for the field that holds a ticket's sprints."""
    try:
        for f in json.loads(server.call({"keyword": "sprint", "limit": 20}, "jira_search_fields")):
            if str((f.get("schema") or {}).get("custom")).endswith(":gh-sprint") and re.fullmatch(r"customfield_\d+", f["id"]):
                return f["id"]
    except Problem as p:
        if p is late or p.code != "said":
            raise
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return None  # the tickets come without it


class Same(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # a redirect would take the key elsewhere


OPENER = urllib.request.build_opener(Same)


def myself(url, username, token, own):
    """Asks the site who this key belongs to, read-only and directly. Never starts uvx."""
    base = os.environ.get("MEOWORC_JIRA")
    if base is not None:
        if not re.fullmatch(r"http://127\.0\.0\.1:\d+", base):
            raise Problem("address")
        url = base
    auth = base64.b64encode(f"{username}:{token}".encode()).decode()
    request = urllib.request.Request(f"{url.rstrip('/')}/rest/api/3/myself", headers={"Authorization": f"Basic {auth}", "Accept": "application/json"})
    try:
        with OPENER.open(request, timeout=min(10, LIMIT / 4)) as r:
            answer = json.load(r)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Problem("auth", "own" if own else "")
        if e.code == 429:
            raise Problem("limit")
        raise Problem("odd", f"it answered {e.code}")
    except ValueError:
        raise Problem("odd", "it was not an answer from Jira")
    except OSError as e:
        slow = any(isinstance(x, socket.timeout) for x in (e, getattr(e, "reason", None)))
        raise Problem("time" if slow else "offline")
    if not isinstance(answer, dict):
        raise Problem("odd", "it was not an answer from Jira")
    who = next((answer.get(k) for k in ("displayName", "emailAddress", "name", "accountId") if isinstance(answer.get(k), str) and answer.get(k)), "")
    return {"who": who}


def test():
    """What the saved key, or the typed draft over it, says it belongs to."""
    own = own_key(True)
    if own:
        url, username, token = own
        return myself(url, username, token, True)
    _command, env, _own = entry()
    url, username, token = text(env.get("JIRA_URL")).rstrip("/"), text(env.get("JIRA_USERNAME")), text(env.get("JIRA_API_TOKEN"))
    if not url or not username:
        raise Problem("settings")
    if not token:
        raise Problem("token")
    return myself(url, username, token, False)


def main(args):
    server = None
    try:
        if args == ["test"]:
            return test()
        if args[:1] == ["search"] and len(args) > 3:
            server = Server("jira_search", False)
            server.open()
            lists, wrong = [], None
            for jql in args[3:]:
                try:
                    lists.append(search(server, int(args[1]), args[2], jql))
                except Problem as p:
                    if p is late:
                        raise
                    lists.append(None)
                    wrong = wrong or p
            if wrong and not any(lists):
                raise wrong
            return {"site": server.site, "lists": lists, **({"problem": wrong.code, "detail": hide(wrong.detail)} if wrong else {})}
        if args[:1] == ["sprint"] and len(args) == 3:
            server = Server("jira_search,jira_search_fields", False)
            server.tool = "jira_search"
            server.open()
            field = sprint_field(server)
            found = search(server, 4, ",".join([args[1], *([field] if field else [])]), args[2])
            for issue in found["issues"]:
                value = issue.pop(field, None) if field and isinstance(issue, dict) else None
                if isinstance(value, dict) and isinstance(value.get("value"), list):
                    issue["sprint"] = [{k: s.get(k) for k in ("name", "state", "startDate", "endDate")} for s in value["value"] if isinstance(s, dict)]
            return {"site": server.site, "lists": [found]}
        if args[:1] == ["issue"] and len(args) == 2 and KEY.fullmatch(args[1]):
            server = Server("jira_get_issue", False)
            server.open()
            # update_history: looking here must not count as the person having looked in Jira.
            text = server.call({"issue_key": args[1], "fields": "summary,description,comment", "comment_limit": 100, "update_history": False})
            try:
                issue = json.loads(text)
            except ValueError:
                issue = None
            if not isinstance(issue, dict) or issue.get("key") != args[1]:
                raise Problem("odd", "it was not that ticket")
            return {"site": server.site, "issue": {k: issue.get(k) for k in ("key", "description", "comments")}}
        if args[:1] == ["comment"] and len(args) == 3:
            if not KEY.fullmatch(args[1]) or not args[2].strip():
                raise Problem("said", "That is not one ticket and a text.")
            server = Server("jira_add_comment", True)
            server.open()
            late.sure = False  # from here on it may arrive
            try:
                server.call({"issue_key": args[1], "body": args[2]})
            except Problem as p:
                if p.code == "odd":  # it stopped after it was asked
                    p.sure = False
                raise
            return {}
        if args[:1] == ["page"] and len(args) == 4:
            _, space, title, path = args
            try:
                with open(path, encoding="utf-8") as f:
                    body = f.read()
            except (OSError, ValueError):
                raise Problem("said", "The report's file cannot be read.")
            if not re.fullmatch(r"~?[A-Za-z0-9][A-Za-z0-9_.-]{0,99}", space) or not title.strip() or not body.strip():
                raise Problem("said", "That is not one space, a title and a text.")
            server = Server("confluence_create_page", True, wiki=True)
            server.open()
            late.sure = False  # from here on it may be made
            try:
                text = server.call({"space_key": space, "title": title, "content": body, "content_format": "markdown"})
            except Problem as p:
                if p.code == "odd":
                    p.sure = False
                raise
            try:
                url = str(json.loads(text)["page"]["url"])
            except (ValueError, KeyError, TypeError):
                url = ""
            return {"url": url if url.startswith(server.wiki + "/") else None}
        raise Problem("said", "Use: jira.py search <pages> <fields> <jql>... | sprint <fields> <jql> | issue <KEY> | comment <KEY> <text> | page <SPACE> <title> <file> | test")
    finally:
        if server:
            server.stop()


if __name__ == "__main__":
    run(main, sys.argv[1:])
