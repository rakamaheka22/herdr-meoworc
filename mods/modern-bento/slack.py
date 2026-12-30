#!/usr/bin/env python3
"""Reads Slack, or posts one reply, with the settings and token of the person's own watcher.

  slack.py load                              mentions of the person, and the watched channels
  slack.py thread <channel> <ts>             one thread
  slack.py send <channel> <ts> <text>        a reply, only in the channel the settings allow

Prints JSON. ~/.config/slack-watch is read each time and never changed; the token is never printed.
"""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
sys.dont_write_bytecode = True  # Herdr reloads the mod when a file appears in it
from outside import CONFIG, Problem, late, run, secrets

MOST = 20  # channels, and threads, per load: Slack allows about 50 calls a minute of each kind
WEEK = 7 * 86400
UNSURE = {"internal_error", "fatal_error", "request_timeout", "service_unavailable"}
SLACK = os.environ.get("MODERN_BENTO_SLACK")  # tests use a pretend Slack on this computer


class Same(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # a redirect would take the token elsewhere


opener = urllib.request.build_opener(Same)


def settings():
    if SLACK and not re.fullmatch(r"http://127\.0\.0\.1:\d+", SLACK):
        raise Problem("address")
    folder = os.path.join(CONFIG, "slack-watch")
    try:
        with open(os.path.join(folder, "config.json"), encoding="utf-8") as f:
            c = json.load(f)
    except FileNotFoundError:
        raise Problem("none")
    except (OSError, ValueError):
        raise Problem("settings")
    part = lambda name: c[name] if isinstance(c.get(name), dict) else {}
    if not isinstance(c, dict):
        raise Problem("settings")
    watch = part("watch")
    me = part("user").get("id") or watch.get("mentionUserId")
    if not isinstance(me, str) or not re.fullmatch(r"[UW][A-Z0-9]{4,20}", me):
        raise Problem("settings")
    try:
        with open(os.path.join(folder, ".env"), encoding="utf-8") as f:
            m = re.search(r"^\s*(?:export\s+)?SLACK_USER_TOKEN\s*=[ \t]*[\"']?([^\s\"']+)", f.read(), re.M)
    except OSError:
        m = None
    if not m:
        raise Problem("token")
    secrets.append(m[1])
    words = lambda x: [str(w).strip() for w in x if isinstance(w, str) and w.strip()] if isinstance(x, list) else []
    path = lambda x: os.path.expanduser(x) if isinstance(x, str) and x else None
    return {
        "token": m[1], "me": me, "source": c.get("channelSource", "starred"),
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
        with opener.open(request, timeout=20) as r:
            answer = json.load(r)
    except urllib.error.HTTPError as e:
        raise Problem("limit") if e.code == 429 else Problem("odd", f"it answered {e.code}", post is None)
    except TimeoutError:
        raise Problem("time", sure=post is None)
    except ValueError:
        raise Problem("odd", "it was not an answer from Slack", post is None)
    except OSError:
        raise Problem("offline", sure=post is None)
    if not isinstance(answer, dict) or not answer.get("ok"):
        error = str(answer.get("error", "") if isinstance(answer, dict) else "")
        if error == "missing_scope":
            raise Problem("scope", str(answer.get("needed", "")))
        if error == "ratelimited":
            raise Problem("limit")
        if error in ("invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive"):
            raise Problem("auth")
        raise Problem("said", error, error not in UNSURE)
    return answer


def short(s, m):
    """The parts of a message that are needed. `mine`: the person wrote it; `reacted`: they put a reaction on it."""
    return {
        "user": m.get("user"), "ts": m.get("ts"), "text": m.get("text") or "", "mine": m.get("user") == s["me"], "replies": m.get("reply_count", 0),
        "reacted": any(s["me"] in (r.get("users") or []) for r in m.get("reactions") or []), "bot": bool(m.get("bot_id")), "kind": m.get("subtype"),
    }


def messages(s, method, **params):
    return [short(s, m) for m in call(s, method, limit=200, **params).get("messages", []) if isinstance(m, dict)]


def names(s, texts, users):
    """Names for the people in these texts. None at all when the token may not ask."""
    ids = list(dict.fromkeys([*[u for u in users if u], *re.findall(r"<@([UW][A-Z0-9]+)", " ".join(texts))]))[:40]
    out = {}
    for i in ids:
        if i == s["me"]:
            continue
        try:
            u = call(s, "users.info", user=i).get("user", {})
        except Problem as p:
            if p is late:
                raise
            if p.code == "said":
                continue
            break
        profile = u.get("profile") or {}
        out[i] = profile.get("display_name") or profile.get("real_name") or u.get("name")
    return out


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

    def mentions():
        found = call(s, "search.messages", query=f"<@{s['me']}> after:{day}", sort="timestamp", sort_dir="desc", count=100)
        threads = {}
        for m in found.get("messages", {}).get("matches", []):
            if m.get("user") == s["me"] or f"<@{s['me']}" not in (m.get("text") or "") or float(m["ts"]) < now - WEEK:
                continue
            channel, link = m["channel"]["id"], m.get("permalink", "")
            thread = urllib.parse.parse_qs(urllib.parse.urlparse(link).query).get("thread_ts", [m["ts"]])[0]
            one = {"channel": channel, "name": m["channel"].get("name", ""), "ts": m["ts"], "thread": thread, "user": m.get("user"), "username": m.get("username"), "text": m["text"], "url": link, "checked": False, "answered": False}
            if float(threads.get((channel, thread), one)["ts"]) <= float(m["ts"]):
                threads[(channel, thread)] = one
        newest = sorted(threads.values(), key=lambda t: float(t["ts"]), reverse=True)
        stopped = False
        for t in newest[:MOST]:
            if stopped:
                break
            try:
                seen = messages(s, "conversations.replies", channel=t["channel"], ts=t["thread"], oldest=t["ts"], inclusive="true")
                if t["channel"].startswith("D"):  # people answer there without a thread
                    seen += messages(s, "conversations.history", channel=t["channel"], oldest=t["ts"])
            except Problem as p:
                if p is late:
                    raise
                wrong.append(p)
                stopped = p.code in ("limit", "offline", "auth")
                continue
            t["checked"] = True
            t["answered"] = any((m["mine"] and float(m["ts"]) > float(t["ts"])) or (m["reacted"] and m["ts"] == t["ts"]) for m in seen)
        return newest

    def channels():
        if s["source"] == "config":
            return s["channels"]
        stars = [{"id": i["channel"], "name": ""} for i in call(s, "stars.list", limit=200).get("items", []) if i.get("type") == "channel"]
        return stars or s["channels"]

    found = attempt(mentions)
    watched = (attempt(channels) or s["channels"]) if s["keywords"] or s["groups"] else []
    groups = {}
    if s["groups"] and watched:
        groups = {g["id"]: g.get("handle", "") for g in (attempt(lambda: call(s, "usergroups.list")) or {}).get("usergroups", [])}
    lists = []
    for c in watched[:MOST]:
        got = attempt(lambda: messages(s, "conversations.history", channel=c["id"], oldest=f"{now - WEEK:.6f}"))
        if got is None and wrong[-1].code in ("limit", "offline", "auth"):
            break
        if got is not None:
            lists.append({"id": c["id"], "name": c.get("name") or "", "messages": [m for m in got if not (m["mine"] or m["bot"] or m["kind"] or m["replies"] or m["reacted"])]})
    open_ones = [m for m in found or [] if not m["answered"]]
    people = names(s, [m["text"] for m in open_ones], [m["user"] for m in open_ones] + [m["user"] for c in lists for m in c["messages"]])
    return {
        **{k: s[k] for k in ("me", "keywords", "groups", "routing", "folder", "allowed")}, "site": site.rstrip("/"), "handles": groups, "names": people,
        "mentions": found, "watched": lists if lists or not watched else None, "channelsLeft": max(0, len(watched) - MOST),
        **({"problem": wrong[0].code, "detail": wrong[0].detail} if wrong else {}),
    }


def thread(s, channel, ts):
    got = messages(s, "conversations.replies", channel=channel, ts=ts)
    if channel.startswith("D") and len(got) < 2:  # what was said around it
        near = messages(s, "conversations.history", channel=channel, latest=f"{float(ts) + 86400:.6f}")[:30]
        got = sorted({m["ts"]: m for m in near + got}.values(), key=lambda m: float(m["ts"]))
    style = ""
    if s["persona"]:
        try:
            with open(s["persona"], encoding="utf-8") as f:
                style = f.read(20000)
        except (OSError, ValueError):
            pass
    return {"me": s["me"], "messages": got, "names": names(s, [m["text"] for m in got], [m["user"] for m in got]), "style": style}


def main(args):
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
    raise Problem("said", "Use: slack.py load | thread <channel> <ts> | send <channel> <ts> <text>")


if __name__ == "__main__":
    run(main, sys.argv[1:])
