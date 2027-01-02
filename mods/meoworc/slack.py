#!/usr/bin/env python3
"""Reads Slack, or posts one reply, with the settings and token of the person's own watcher.

  slack.py load                              mentions of the person, and the watched channels
  slack.py thread <channel> <ts>             one thread
  slack.py send <channel> <ts> <text>        a reply, only in the channel the settings allow
  slack.py test                              asks Slack who the saved key belongs to, and nothing else

Prints JSON. ~/.config/slack-watch is read each time and never changed; the token is never printed.
A key of the person's own, kept in ~/.config/meoworc/slack.json, comes before slack-watch.
"""
import json, os, re, socket, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.dont_write_bytecode = True  # Herdr reloads the mod when a file appears in it
from outside import CONFIG, LIMIT, Problem, late, merge, private, run, secrets

MOST = 20  # channels, and threads, per load: Slack allows about 50 calls a minute of each kind
WEEK = 7 * 86400
PAGE = 900  # messages: internal apps may ask for 999
END = time.time() + LIMIT * 0.6  # nothing new is asked after this, so that what came is given in time
UNSURE = {"internal_error", "fatal_error", "request_timeout", "service_unavailable"}
SLACK = os.environ.get("MEOWORC_SLACK")  # tests use a pretend Slack on this computer


class Same(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # a redirect would take the token elsewhere


opener = urllib.request.build_opener(Same)


MEOWORC = os.path.join(CONFIG, "meoworc")
OWN, DRAFT = os.path.join(MEOWORC, "slack.json"), os.path.join(MEOWORC, "slack.draft.json")
ME = re.compile(r"[UW][A-Z0-9]{4,20}")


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


def read_own(typed):
    """(config, token) from the person's own slack.json, with a typed draft laid over it when `typed`.
    None when there is no own file (and no draft, when `typed`). A draft that is whole by itself
    (it holds a token) takes the place of a saved file that is not valid JSON."""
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
        token = added.get("token") if added else None
        if not isinstance(token, str) or not token.strip():
            raise Problem("own-settings")
        saved = added
    elif added is not None:
        saved = merge(saved, added)
    token = saved.get("token")
    token = token.strip() if isinstance(token, str) else ""
    if not token:
        raise Problem("token", "own")
    secrets.append(token)
    return saved, token


def settings(typed=False):
    if SLACK and not re.fullmatch(r"http://127\.0\.0\.1:\d+", SLACK):
        raise Problem("address")
    own_form = read_own(typed)
    if own_form:
        c, token = own_form
    else:
        folder = os.path.join(CONFIG, "slack-watch")
        try:
            with open(os.path.join(folder, "config.json"), encoding="utf-8") as f:
                c = json.load(f)
        except FileNotFoundError:
            raise Problem("none")
        except (OSError, ValueError):
            raise Problem("settings")
        if not isinstance(c, dict):
            raise Problem("settings")
        try:
            with open(os.path.join(folder, ".env"), encoding="utf-8") as f:
                m = re.search(r"^\s*(?:export\s+)?SLACK_USER_TOKEN\s*=[ \t]*[\"']?([^\s\"']+)", f.read(), re.M)
        except OSError:
            m = None
        if not m:
            raise Problem("token")
        token = m[1]
        secrets.append(token)
    part = lambda name: c[name] if isinstance(c.get(name), dict) else {}
    watch = part("watch")
    me = part("user").get("id") or watch.get("mentionUserId")
    good_me = lambda x: isinstance(x, str) and bool(ME.fullmatch(x))
    asked = ""
    if not good_me(me) and own_form:
        # A key of its own may not know the user id yet: Slack says whose it is.
        try:
            answer = call({"token": token}, "auth.test")
        except Problem as p:
            if p.code == "auth":
                raise Problem("auth", "own")
            raise
        me, asked = answer.get("user_id"), str(answer.get("user") or "")
    if not good_me(me):
        raise Problem("own-settings" if own_form else "settings")
    words = lambda x: [str(w).strip() for w in x if isinstance(w, str) and w.strip()] if isinstance(x, list) else []
    def path(x):
        if not isinstance(x, str) or not x:
            return None
        full = os.path.expanduser(x)
        return full.replace("\\", "/") if os.name == "nt" else full
    return {
        "token": token, "me": me, "own": own_form is not None, "who": asked, "source": c.get("channelSource", "starred"),
        "channels": [x for x in c["channels"] if isinstance(x, dict) and isinstance(x.get("id"), str)] if isinstance(c.get("channels"), list) else [],
        "keywords": words(watch.get("keywords")), "groups": words(watch.get("mentionGroups")),
        "routing": [{"keywords": words(r.get("keywords")), "folder": path(r.get("repo"))} for r in c["routing"] if isinstance(r, dict)] if isinstance(c.get("routing"), list) else [],
        "folder": path(c.get("defaultRepo")), "persona": path(c.get("persona")),
        "allowed": part("delivery").get("onlyChannelId") or None,
    }


def call(s, method, post=None, **params):
    """One call. Raises a Problem unless Slack says ok."""
    url = f"{SLACK or 'https://slack.com/api'}/{method}"
    head = {"Authorization": f"Bearer {s['token']}"}
    if post is None:
        request = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers=head)
    else:
        request = urllib.request.Request(url, data=json.dumps(post).encode(), headers={**head, "Content-Type": "application/json; charset=utf-8"})
    try:
        with opener.open(request, timeout=min(10, LIMIT / 4)) as r:
            answer = json.load(r)
    except urllib.error.HTTPError as e:
        raise Problem("limit") if e.code == 429 else Problem("odd", f"it answered {e.code}", post is None)
    except ValueError:
        raise Problem("odd", "it was not an answer from Slack", post is None)
    except OSError as e:
        slow = any(isinstance(x, socket.timeout) for x in (e, getattr(e, "reason", None)))
        raise Problem("time" if slow else "offline", sure=post is None)
    if not isinstance(answer, dict) or not answer.get("ok"):
        error = str(answer.get("error", "") if isinstance(answer, dict) else "")
        if error == "missing_scope":
            raise Problem("scope", str(answer.get("needed", "")))
        if error == "ratelimited":
            raise Problem("limit")
        if error in ("invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive"):
            raise Problem("auth", "own" if s.get("own") else "")
        raise Problem("said", error, error not in UNSURE)
    return answer


def short(s, m):
    """The parts of a message that are needed. `mine`: the person wrote it; `reacted`: they put a reaction on it."""
    return {
        "user": m.get("user"), "ts": m.get("ts"), "text": m.get("text") or "", "mine": m.get("user") == s["me"], "replies": m.get("reply_count", 0),
        "reacted": any(s["me"] in (r.get("users") or []) for r in m.get("reactions") or []), "bot": bool(m.get("bot_id")), "kind": m.get("subtype"),
    }


def page(s, method, **params):
    """Messages, and whether there are more."""
    got = call(s, method, limit=PAGE, **params)
    return [short(s, m) for m in got.get("messages", []) if isinstance(m, dict) and m.get("ts")], bool(got.get("has_more"))


def each(work, items):
    """Runs `work` for the items, five at a time. Gives a list of (item, result or Problem or None when there was no time)."""
    stopped = []
    def one(item):
        if stopped or time.time() > END:
            return None
        try:
            return work(item)
        except Problem as p:
            if p.code in ("limit", "offline", "auth", "scope"):
                stopped.append(p)  # the next ones would fail the same way
            return p
        except (KeyError, TypeError, ValueError, AttributeError) as e:
            return Problem("odd", type(e).__name__)
    pool = ThreadPoolExecutor(5)
    return list(zip(items, pool.map(one, items)))


def names(s, texts, users):
    """Names for the people in these texts, as far as the token may ask."""
    ids = list(dict.fromkeys([*[u for u in users if u], *re.findall(r"<@([UW][A-Z0-9]+)", " ".join(texts))]))[:40]
    def name(i):
        u = call(s, "users.info", user=i).get("user") or {}
        profile = u.get("profile") or {}
        return profile.get("display_name") or profile.get("real_name") or u.get("name")
    ids = [i for i in ids if i != s["me"]]
    first = each(name, ids[:1])  # alone: a token without the permission is then refused once, not five times
    if first and isinstance(first[0][1], Problem) and first[0][1].code == "scope":
        return {}
    return {i: n for i, n in first + each(name, ids[1:]) if isinstance(n, str)}


def load(s):
    wrong, now = [], time.time()
    def attempt(work):
        try:
            return work()
        except Problem as p:
            if p is late:
                raise
            wrong.append(p)
            return None
    site = call(s, "auth.test").get("url", "")
    day = time.strftime("%Y-%m-%d", time.localtime(now - WEEK - 86400))  # "after" leaves that day out

    def search():
        found = call(s, "search.messages", query=f"<@{s['me']}> after:{day}", sort="timestamp", sort_dir="desc", count=100).get("messages") or {}
        matches, threads = found.get("matches") or [], {}
        for m in matches:
            try:
                if m.get("user") == s["me"] or f"<@{s['me']}" not in (m.get("text") or "") or float(m["ts"]) < now - WEEK:
                    continue
                channel, link = m["channel"]["id"], m.get("permalink") or ""
                thread = urllib.parse.parse_qs(urllib.parse.urlparse(link).query).get("thread_ts", [m["ts"]])[0]
                one = {"channel": channel, "name": m["channel"].get("name") or "", "ts": m["ts"], "thread": thread, "user": m.get("user"), "username": m.get("username"), "text": m["text"], "url": link, "checked": False, "answered": False}
                if float(threads.get((channel, thread), one)["ts"]) <= float(m["ts"]):
                    threads[(channel, thread)] = one
            except (KeyError, TypeError, ValueError, AttributeError):
                continue  # one odd message must not take the others away
        return sorted(threads.values(), key=lambda t: float(t["ts"]), reverse=True), max(0, int(found.get("total") or 0) - len(matches))

    def answered(t):
        seen = page(s, "conversations.replies", channel=t["channel"], ts=t["thread"], oldest=t["ts"], inclusive="true")[0]
        if t["channel"].startswith("D"):  # people answer there without a thread
            seen += page(s, "conversations.history", channel=t["channel"], oldest=t["ts"])[0]
        return any((m["mine"] and float(m["ts"]) > float(t["ts"])) or (m["reacted"] and m["ts"] == t["ts"]) for m in seen)

    def channels():
        if s["source"] == "config":
            return s["channels"]
        stars = [{"id": i["channel"], "name": ""} for i in call(s, "stars.list", limit=999).get("items", []) if i.get("type") == "channel"]
        return stars or s["channels"]

    def may_match(text):
        """A first, wide sieve; slack-model.js decides. The rest need not travel."""
        low = str(text).lower()
        return "<!subteam^" in low or any(k.lower() in low for k in s["keywords"])

    found, more = attempt(search) or (None, 0)
    for t, r in each(answered, (found or [])[:MOST]):
        if isinstance(r, Problem):
            wrong.append(r)
        elif r is not None:
            t["checked"], t["answered"] = True, r
    watched = (attempt(channels) or s["channels"]) if s["keywords"] or s["groups"] else []
    groups = {}
    if s["groups"] and watched:
        groups = {g["id"]: g.get("handle", "") for g in (attempt(lambda: call(s, "usergroups.list")) or {}).get("usergroups", [])}
    lists, left, long = [], max(0, len(watched) - MOST), 0
    for c, r in each(lambda c: page(s, "conversations.history", channel=c["id"], oldest=f"{now - WEEK:.6f}"), watched[:MOST]):
        if isinstance(r, Problem):
            wrong.append(r)
        elif r is None:
            left += 1
        else:
            long += r[1]
            lists.append({"id": c["id"], "name": c.get("name") or "", "messages": [m for m in r[0] if not (m["mine"] or m["bot"] or m["kind"] or m["replies"] or m["reacted"]) and may_match(m["text"])]})
    open_ones = [m for m in found or [] if not m["answered"]]
    shown = open_ones + [m for c in lists for m in c["messages"]]
    return {
        **{k: s[k] for k in ("me", "keywords", "groups", "routing", "folder", "allowed")}, "site": site.rstrip("/"), "handles": groups,
        "names": names(s, [str(m["text"]) for m in shown], [m["user"] for m in shown]),
        "mentions": found, "watched": lists if lists or not watched else None, "channelsLeft": left, "channelsLong": long, "mentionsMore": more,
        **({"problem": wrong[0].code, "detail": wrong[0].detail} if wrong else {}),
    }


def thread(s, channel, ts):
    got, more = page(s, "conversations.replies", channel=channel, ts=ts)
    if channel.startswith("D") and len(got) < 2:  # what was said around it
        near = page(s, "conversations.history", channel=channel, latest=f"{float(ts) + 86400:.6f}")[0][:30]
        got = sorted({m["ts"]: m for m in near + got}.values(), key=lambda m: float(m["ts"]))
    style = ""
    if s["persona"]:
        try:
            with open(s["persona"], encoding="utf-8") as f:
                style = f.read(20000)
        except (OSError, ValueError):
            pass
    return {"me": s["me"], "messages": got, "more": more, "names": names(s, [str(m["text"]) for m in got], [m["user"] for m in got]), "style": style}


def test():
    """Whose key the saved file, or the typed draft over it, holds. Only asks auth.test."""
    s = settings(True)
    if s.get("who"):
        return {"who": s["who"]}  # the same auth.test that found the user id
    answer = call(s, "auth.test")
    who = answer.get("user") or answer.get("user_id") or ""
    return {"who": str(who)}


def main(args):
    if args == ["test"]:
        return test()
    s = settings()
    if args == ["load"]:
        return load(s)
    if len(args) < 3 or not re.fullmatch(r"[CDG][A-Z0-9]{5,20}", args[1]) or not re.fullmatch(r"\d{9,11}\.\d{6}", args[2]):
        raise Problem("said", "That is not one Slack thread.")
    if args[0] == "thread" and len(args) == 3:
        return thread(s, args[1], args[2])
    if args[0] == "send" and len(args) == 4 and args[3].strip():
        if args[1] != s["allowed"]:
            raise Problem("channel")
        late.sure = False  # from here on it may arrive
        call(s, "chat.postMessage", post={"channel": args[1], "thread_ts": args[2], "text": args[3]})
        return {}
    raise Problem("said", "Use: slack.py load | thread <channel> <ts> | send <channel> <ts> <text> | test")


if __name__ == "__main__":
    run(main, sys.argv[1:])
