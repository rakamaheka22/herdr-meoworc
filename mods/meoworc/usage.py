"""Counts what the coding agents recorded about themselves: tokens, skills, limits. It only reads their
files, and passes over what people and agents wrote. Prints JSON.
  usage.py load <folder for saved totals> [<coordinator's folder>]"""
import sys
sys.dont_write_bytecode = True  # a new file in the mod's folder would make Herdr load it again
try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt
import glob, json, os, re, sqlite3, time
from datetime import datetime
from outside import LIMIT, folder_private, run

HOME = os.path.expanduser("~")
CLAUDE = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(HOME, ".claude")
CODEX = os.environ.get("CODEX_HOME") or os.path.join(HOME, ".codex")
OPENCODE = os.environ.get("OPENCODE_DB") or os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.join(HOME, ".local/share"), "opencode/opencode.db")
START = time.time()
END = START + LIMIT * 0.6  # after this no other file is opened, so that what was read is saved in time
KEEP, SHOW = 90 * 86400, 31 * 86400
COUNTS = ("replies", "input", "write5", "write1h", "cached", "output")
LONG = {"claude-code": 100_000, "codex": 272_000}  # input tokens above which some models cost more


def seconds(text):
    return datetime.fromisoformat(re.sub(r"\.\d+", "", text).replace("Z", "+00:00")).timestamp()


days = {}


def day_of(when):
    """The local day of a time: ISO text or seconds."""
    key = when[:16] if isinstance(when, str) else int(when // 60)
    if key not in days or (isinstance(when, str) and not when.endswith("Z")):
        days[key] = time.strftime("%Y-%m-%d", time.localtime(seconds(when) if isinstance(when, str) else when))
    return days[key]


def number(x):
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) and 0 <= x < 1e15 else 0


def word(x, most=200):
    return x[:most] if isinstance(x, str) else ""


repos = {}


def slashed(path):
    """Windows paths with / so that every folder in the answer reads alike."""
    return path.replace("\\", "/") if os.name == "nt" and isinstance(path, str) else path


def full(path):
    return path.startswith("/") or bool(re.match(r"^[A-Za-z]:/", path))


def repo_of(cwd):
    """The repository a folder belongs to, also for a worktree; else the folder itself."""
    if cwd not in repos:
        found, at = None, cwd
        while full(at) and not found:
            git = os.path.join(at, ".git")
            if os.path.isdir(git):
                found = at
            elif os.path.isfile(git):
                try:
                    with open(git, encoding="utf-8", errors="replace") as f:
                        text = f.read(4096)
                    if os.name == "nt":  # Git for Windows may write the path with backslashes
                        text = text.replace("\\", "/")
                    m = re.match(r"gitdir: ((?:/|[A-Za-z]:/).*?)/\.git/worktrees/", text)
                    found = m[1] if m else at
                except OSError:
                    found = at
            if at == os.path.dirname(at):
                break
            at = os.path.dirname(at)
        repos[cwd] = found or re.split(r"/(?:\.claude/worktrees|\.worktrees)(?:/|$)", cwd)[0] or cwd
    return repos[cwd]


ODD = (ValueError, TypeError, KeyError, AttributeError)  # what a line of an unknown form gives


class Source:
    """What one session gave."""
    def __init__(self, agent, session):
        self.agent, self.session, self.parent = agent, session, None
        self.rows, self.skills, self.limits, self.title_at, self.bad, self.copied = {}, {}, [], None, False, 0

    def add(self, when, model, cwd, counts, long=False, fast=False, cost=None):
        key = (day_of(when), word(model), bool(long), bool(fast), word(slashed(cwd), 1000))
        row = self.rows.setdefault(key, [0] * len(COUNTS) + [None])
        for i, n in enumerate(counts):
            row[i] += number(n)
        if cost is not None:
            row[-1] = (row[-1] or 0) + number(cost)

    def skill(self, when, name):
        if word(name):
            key = (day_of(when), word(name))
            self.skills[key] = self.skills.get(key, 0) + 1

    def saved(self, size, mtime):
        return {
            "size": size, "mtime": mtime, "parent": self.parent, "limits": self.limits, "titleAt": self.title_at, "bad": self.bad, "copied": self.copied,
            "rows": [{"day": k[0], "agent": self.agent, "session": self.session, "model": k[1], "long": k[2], "fast": k[3], "cwd": k[4], "repo": repo_of(k[4]), **dict(zip(COUNTS, v)), "cost": v[-1]} for k, v in self.rows.items()],
            "skills": [{"day": d, "agent": self.agent, "name": n, "count": c} for (d, n), c in self.skills.items()],
        }


def objects(path, wanted):
    """(place in the file, object) for the lines that hold one of the marks. A line that is still being
    written does not parse and is left for the next time. The last value given is whether any line was sound."""
    sound, lines, at = False, 0, 0
    with open(path, "rb") as f:
        for line in f:
            lines += 1
            if lines < 4 or wanted.search(line):
                try:
                    o = json.loads(line)
                    if isinstance(o, dict):
                        sound = True
                        yield at, o, line
                except ValueError:
                    pass
            at += len(line)
    if lines and not sound:
        raise ValueError("no records")


CLAUDE_MARKS = re.compile(rb'"usage"|"(?:ai|custom)-title"')


def read_claude(path, src):
    seen, tools, own_title = set(), set(), False
    for at, o, line in objects(path, CLAUDE_MARKS):
        try:
            kind = o.get("type")
            if kind == "custom-title" or (kind == "ai-title" and not own_title):
                src.title_at, own_title = at, kind == "custom-title"
            m = o.get("message")
            if kind != "assistant" or not isinstance(m, dict) or not isinstance(m.get("usage"), dict) or o.get("forkedFrom") or not isinstance(o.get("timestamp"), str):
                continue
            if b'"Skill"' in line:
                for part in m.get("content") or []:
                    if isinstance(part, dict) and part.get("type") == "tool_use" and part.get("name") == "Skill" and part.get("id") not in tools:
                        tools.add(part.get("id"))
                        src.skill(o["timestamp"], (part.get("input") or {}).get("skill"))
            if m.get("id") in seen:
                continue
            u = m["usage"]
            write, hour = number(u.get("cache_creation_input_tokens")), number((u.get("cache_creation") or {}).get("ephemeral_1h_input_tokens"))
            counts = [1, number(u.get("input_tokens")), max(0, write - hour), hour, number(u.get("cache_read_input_tokens")), number(u.get("output_tokens"))]
            if any(counts[1:]):
                src.add(o["timestamp"], m.get("model"), o.get("cwd"), counts, sum(counts[1:5]) > LONG["claude-code"], u.get("speed") == "fast")
            seen.add(m.get("id"))
        except ODD:
            src.bad = True


CODEX_MARKS = re.compile(rb'"type":\s*"(?:session_meta|turn_context|token_count|token_usage_record|thread_settings_applied)"|<skill>')
SKILL = re.compile(r"\s*<skill>\s*<name>([^<]{1,200})</name>")


def codex_counts(u):
    cached, write = number(u.get("cached_input_tokens")), number(u.get("cache_write_input_tokens"))
    return [1, max(0, number(u.get("input_tokens")) - cached - write), write, 0, cached, number(u.get("output_tokens"))]


def totals_of(path):
    """The running totals of a Codex session, in order."""
    found = []
    try:
        for _, o, _ in objects(path, CODEX_MARKS):
            info = (o.get("payload") or {}).get("info") if o.get("type") == "event_msg" else None
            if isinstance(info, dict):
                found.append(info.get("total_token_usage"))
    except (OSError, ValueError):
        pass
    return found


def read_codex(path, src, find, known):
    """`known`: how many events of its parent a fork held at the last load, as the parent may be gone now."""
    me, model, cwd, before, seen, copied, start, fast = None, "", "", None, set(), [], None, False
    records, events, skills, forked, orphan = [], [], [], False, False
    for _, o, _ in objects(path, CODEX_MARKS):
        try:
            p, when, kind = o.get("payload"), o.get("timestamp"), o.get("type")
            if not isinstance(p, dict) or not isinstance(when, str):
                continue
            if kind == "session_meta" and me is None:
                me, cwd, start = p.get("id"), p.get("cwd"), seconds(when)
                source = p.get("source")
                if isinstance(source, dict) and isinstance(source.get("subagent"), dict):
                    spawn = source["subagent"].get("thread_spawn")
                    src.parent = word(spawn.get("parent_thread_id")) or None if isinstance(spawn, dict) else None
                if p.get("forked_from_id"):
                    copied, forked = totals_of(find(p["forked_from_id"]) or ""), True
                    orphan = not copied and known is None
            elif kind == "turn_context":
                model, cwd = p.get("model") or model, p.get("cwd") or cwd
            elif kind == "token_usage_record" and isinstance(p.get("usage"), dict):
                if p.get("thread_id") == me and p.get("response_id") not in seen:
                    seen.add(p.get("response_id"))
                    records.append((when, p.get("model") or model, cwd, p["usage"], fast))
            elif kind == "event_msg" and p.get("type") == "thread_settings_applied" and isinstance(p.get("thread_settings"), dict):
                fast = p["thread_settings"].get("service_tier") in ("priority", "fast")  # two names for the same
            elif kind == "event_msg" and p.get("type") == "token_count":
                if isinstance(p.get("rate_limits"), dict):
                    at = seconds(when) * 1000
                    main = p["rate_limits"].get("limit_id") in (None, "codex")  # others are for single models
                    if main or not (src.limits and src.limits[0]["main"]):
                        src.limits = [{"main": main, "agent": "codex", "minutes": w["window_minutes"], "percent": number(w.get("used_percent")), "resets": number(w.get("resets_at")) * 1000 or None, "at": at}
                                      for w in (p["rate_limits"].get("primary"), p["rate_limits"].get("secondary")) if isinstance(w, dict) and number(w.get("window_minutes"))]
                info = p.get("info")
                if not isinstance(info, dict) or not isinstance(info.get("last_token_usage"), dict):
                    continue
                total = info.get("total_token_usage")
                if copied and total == copied[0]:  # a fork begins with its parent's history
                    copied.pop(0)
                elif forked and (src.copied < (known or 0) or (orphan and seconds(when) - start < 2)):
                    pass
                else:
                    copied = orphan = None
                if copied is not None:
                    src.copied += 1
                    before = total
                    continue
                if total != before:
                    events.append((when, model, cwd, info["last_token_usage"], fast))
                before = total
            elif kind == "response_item" and p.get("type") == "message" and p.get("role") == "user":
                for part in p.get("content") or []:
                    m = SKILL.match(part.get("text") or "") if isinstance(part, dict) and isinstance(part.get("text"), str) else None
                    if m:
                        skills.append((when, m[1].strip()))
        except ODD:
            src.bad = True
    # Older versions had no records; a session that was continued by a newer one has them only for its later part.
    first = records[0][0] if records else "~"
    for when, model, cwd, u, fast in [e for e in events if e[0] < first] + records:
        try:
            src.add(when, model, cwd, codex_counts(u), number(u.get("input_tokens")) > LONG["codex"], fast)
        except ODD:
            src.bad = True
    for when, name in skills:
        try:
            if not (forked and seconds(when) - start < 2):
                src.skill(when, name)
        except ODD:
            src.bad = True


def jsonl_files(agent):
    if agent == "claude-code":
        return glob.glob(os.path.join(glob.escape(CLAUDE), "projects", "**", "*.jsonl"), recursive=True)
    return [f for d in ("sessions", "archived_sessions") for f in glob.glob(os.path.join(glob.escape(CODEX), d, "**", "rollout-*.jsonl"), recursive=True)]


def codex_id(path):
    m = re.search(r"([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$", path)
    return m[1] if m else os.path.basename(path)[:-6]


def replies(source):
    return sum(r["replies"] for r in source["rows"])


def read_files(agent, sources, paths, refused):
    """Reads the files that changed. Gives whether all were. `refused`: gets those that may not be read."""
    name = codex_id if agent == "codex" else lambda f: os.path.basename(f)[:-6]
    found = {}
    for f in jsonl_files(agent):
        try:
            s = os.stat(f)
        except OSError:
            continue
        if agent == "codex":
            paths[name(f)] = f
        if s.st_mtime > START - KEEP and s.st_size >= found.get(name(f), (-1,))[0]:
            found[name(f)] = (s.st_size, s.st_mtime, f)
    for session, (size, mtime, path) in sorted(found.items(), key=lambda x: -x[1][1]):
        key = f"{agent}:{session}"
        old = sources.get(key)
        paths[key] = path
        if old and (old["size"], old["mtime"]) == (size, mtime):
            continue
        if time.time() > END:
            return found, False
        src = Source(agent, session)
        try:
            if agent == "codex":
                read_codex(path, src, paths.get, (old or {}).get("copied"))
            else:
                read_claude(path, src)
                helper = re.search(r"/([^/]+)/subagents/", slashed(path))
                src.parent = helper[1] if helper else None
        except FileNotFoundError:
            continue  # it went away: what was known stays
        except OSError:
            refused.add(key)
            continue
        except ODD:
            src.bad = True
        new = src.saved(size, mtime)
        if old and replies(new) < replies(old):  # emptied or damaged: these files only ever grow
            new = {**old, "size": size, "mtime": mtime, "bad": src.bad}
        sources[key] = new
    return found, True


def open_opencode():
    uri = "file:" + OPENCODE.replace("%", "%25").replace("?", "%3f").replace("#", "%23")
    try:
        db = sqlite3.connect(uri + "?mode=ro", uri=True, timeout=2)
        db.execute("select 1 from sqlite_master").fetchone()
        return db
    except sqlite3.OperationalError:
        if os.path.exists(OPENCODE + "-wal"):
            raise
        return sqlite3.connect(uri + "?mode=ro&immutable=1", uri=True)  # closed cleanly: nobody writes to it


def read_opencode(sources):
    """The same for OpenCode, which keeps a database. Gives its titles too."""
    db = open_opencode()
    tables = {n for (n,) in db.execute("select name from sqlite_master where type = 'table'")}
    since, titles, have = (START - KEEP) * 1000, {}, set()
    J = "json_extract(case when json_valid(data) then data end, '$.%s')"
    for new in (True, False):
        table, messages, parts = ("session_v2", "session_message", "session_part") if new else ("session", "message", "part")
        if not {table, messages} <= tables:
            continue
        fork = "fork_session_id" if "fork_session_id" in {r[1] for r in db.execute(f"pragma table_info({table})")} else "null"
        counted = {s: (n, t) for s, n, t in db.execute(f"select session_id, count(*), max(time_updated) from {messages} group by 1")}
        for sid, parent, cwd, title, cost, born, updated, forked in db.execute(f"select id, parent_id, directory, title, cost, time_created, time_updated, {fork} from {table} order by time_updated desc").fetchall():
            size, last = counted.get(sid, (0, 0))
            mtime = max(updated or 0, last or 0)
            if sid in have or (new and not size) or mtime < since:
                continue
            have.add(sid)
            key = f"opencode:{sid}"
            titles[key] = title
            old = sources.get(key)
            if old and (old["size"], old["mtime"]) == (size, mtime):
                continue
            if time.time() > END:
                return titles, False
            src = Source("opencode", sid)
            src.parent = parent
            which = "type in ('assistant', 'compaction')" if new else J % "role" + " = 'assistant'"
            model = J % ("model.id" if new else "modelID")
            left = number(cost)
            fields = ", ".join(J % f"tokens.{f}" for f in ("input", "cache.write", "cache.read", "output", "reasoning"))
            for at, name, paid, i, w, r, o, t in db.execute(f"select time_created, {model}, {J % 'cost'}, {fields} from {messages} where session_id = ? and {which} and json_valid(data) order by time_created", (sid,)):
                if forked and at < born:
                    continue  # its parent's
                counts = [1, number(i), number(w), 0, number(r), number(o) + number(t)]
                left -= number(paid)
                if any(counts[1:]) or number(paid):
                    src.add(at / 1000, name, cwd, counts, cost=number(paid))
            if new and not forked and left > 1e-6:  # small calls that are in the session's sum only
                src.add(born / 1000, "", cwd, [0] * 6, cost=left)
            if parts in tables:
                tool = f"type = 'tool' and {J % 'name'} = 'skill'" if new else f"{J % 'type'} = 'tool' and {J % 'tool'} = 'skill'"
                for at, a, b in db.execute(f"select time_created, {J % 'state.input.id'}, {J % 'state.input.name'} from {parts} where session_id = ? and data like '%skill%' and json_valid(data) and {tool}", (sid,)):
                    if not (forked and at < born):
                        src.skill(at / 1000, a or b)
            sources[key] = src.saved(size, mtime)
    return titles, True


def claude_limits():
    paths = [os.path.join(CLAUDE, ".claude.json")] if os.environ.get("CLAUDE_CONFIG_DIR") else [os.path.join(HOME, ".claude.json")]
    try:
        with open(paths[0], encoding="utf-8") as f:
            saved = json.load(f)["cachedUsageUtilization"]
        out = []
        for name, minutes in (("five_hour", 300), ("seven_day", 10080)):
            w = saved["utilization"].get(name)
            if isinstance(w, dict) and w.get("utilization") is not None:
                exact = w.get("utilization_precise")
                out.append({"agent": "claude-code", "minutes": minutes, "percent": number(w["utilization"] if exact is None else exact),
                            "resets": milliseconds(w.get("resets_at")), "at": number(saved.get("fetchedAtMs"))})
        return out
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def milliseconds(text):
    if not isinstance(text, str):
        return None
    m = re.search(r"\.(\d{1,3})", text)
    return int(seconds(text) * 1000) + (int(m[1].ljust(3, "0")) if m else 0)


def claude_title(path, at):
    try:
        with open(path, "rb") as f:
            f.seek(at)
            o = json.loads(f.readline())
        return o.get("customTitle") or o.get("aiTitle")
    except (OSError, ValueError, AttributeError):
        return None


def codex_titles():
    names = {}
    try:
        with open(os.path.join(CODEX, "session_index.jsonl"), encoding="utf-8", errors="replace") as f:
            for line in f:
                try:
                    o = json.loads(line)
                    names[o["id"]] = o["thread_name"]
                except (ValueError, KeyError, TypeError):
                    continue
    except OSError:
        pass
    return names


def tasks(folder):
    """How many cards and plans reached the Inbox on each day, and how many plans were reported as done."""
    out = {"plans": {}, "cards": {}, "done": {}}
    def one(what, day):
        out[what][day] = out[what].get(day, 0) + 1
    for path in [f for d in ("Inbox", "Inbox/Archive") for f in glob.glob(os.path.join(glob.escape(folder), d, "*.md"))] if folder else []:
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                head = f.read(4096).split("\n---")[0]
            kind, created = (re.search(rf"^{k}:[ \t]*[\"']?([^\s\"']+)", head, re.M) for k in ("kind", "created"))
            if head.startswith("---") and kind and created:
                day = day_of(created[1])
                one("cards", day)
                if kind[1] == "plan":
                    one("plans", day)
        except (OSError, ValueError):
            continue
    told = {}  # card -> the workers that said they are done; the last of them finishes the plan
    try:
        with open(os.path.join(folder, ".done") if folder else os.devnull, encoding="utf-8", errors="replace") as f:
            for line in f:
                m = re.match(r"(\d{9,11}) (\d{1,2}) (\S+) (.+)$", line.strip())
                if m and m[3] not in told.setdefault(m[4], set()) and len(told[m[4]]) < int(m[2]):
                    told[m[4]].add(m[3])
                    if len(told[m[4]]) == int(m[2]):
                        one("done", day_of(int(m[1])))
    except OSError:
        pass
    return out


def load(args):
    if len(args) < 2 or args[0] != "load":
        raise ValueError("args")
    folder, harness = args[1], args[2] if len(args) > 2 else None
    os.makedirs(folder, mode=0o700, exist_ok=True)
    os.chmod(folder, 0o700)
    if os.name == "nt":
        folder_private(folder)  # Windows ignores the mode: only the person, SYSTEM and Administrators
    path = os.path.join(folder, "totals.json")
    with open(os.path.join(folder, "lock"), "w" if fcntl else "a+b", **({"encoding": "utf-8"} if fcntl else {})) as lock:
        if fcntl:
            fcntl.flock(lock, fcntl.LOCK_EX)  # let go when the program ends, however it ends
        else:
            # msvcrt.locking gives up after about ten seconds; wait as long as the other load runs.
            lock.seek(0)
            while True:
                try:
                    msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
                    break
                except OSError:
                    time.sleep(0.05)
        try:
            with open(path, encoding="utf-8") as f:
                kept = json.load(f)
            if kept["version"] != 1 or not isinstance(kept["sources"], dict):
                raise ValueError
            sources = kept["sources"]
        except FileNotFoundError:
            sources = {}
        except (ValueError, KeyError, TypeError):
            os.replace(path, os.path.join(folder, "totals.bad.json"))
            sources = {}
        before = dict(sources)
        return count(path, sources, before, harness)


def count(path, sources, before, harness):
    agents, whole, paths, refused, titles = {}, True, {}, set(), {}
    for agent in ("claude-code", "codex"):
        found, all_read = read_files(agent, sources, paths, refused)
        whole = whole and all_read
        refused |= {f"{agent}:{s}" for s in found if (sources.get(f"{agent}:{s}") or {}).get("bad")}
        agents[agent] = "ok" if found else "none"
    if os.path.exists(OPENCODE):
        try:
            titles, all_read = read_opencode(sources)
            whole, agents["opencode"] = whole and all_read, "ok"
        except sqlite3.Error:
            agents["opencode"] = "unreadable"
    else:
        agents["opencode"] = "none"

    oldest, shown = day_of(START - KEEP), day_of(START - SHOW)
    for key, s in list(sources.items()):
        if s["rows"] and all(r["day"] < oldest for r in s["rows"]) and key not in paths and key not in titles:
            del sources[key]
    if sources != before:
        temporary = f"{path}.{os.getpid()}"
        with open(temporary, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "sources": sources}, f, separators=(",", ":"))
        os.replace(temporary, path)

    rows = [r for s in sources.values() for r in s["rows"] if r["day"] >= shown]
    names, sessions = codex_titles(), {}
    for key in sorted({f"{r['agent']}:{r['session']}" for r in rows}):
        s, (agent, session) = sources[key], key.split(":", 1)
        title = names.get(session) if agent == "codex" else titles.get(key) if agent == "opencode" else claude_title(paths[key], s["titleAt"]) if key in paths and s["titleAt"] is not None else None
        sessions[key] = {"title": word(title) or None, "parent": s["parent"]}
    # A parent may have no numbers of its own in these days, but its helpers need its name.
    for key in {f"{k.split(':', 1)[0]}:{s['parent']}" for k, s in sessions.items() if s["parent"]} - set(sessions):
        s, (agent, session) = sources.get(key), key.split(":", 1)
        title = names.get(session) if agent == "codex" else titles.get(key) if agent == "opencode" else claude_title(paths[key], s["titleAt"]) if s and key in paths and s["titleAt"] is not None else None
        sessions[key] = {"title": word(title) or None, "parent": s["parent"] if s else None}
    latest = {}
    for s in sources.values():
        for w in s["limits"]:
            rank = (w["main"], w["at"])
            if rank > latest.get("rank", (False, 0)):
                latest = {"rank": rank, "all": [{k: v for k, v in l.items() if k != "main"} for l in s["limits"]]}
    return {
        "rows": sorted(rows, key=lambda r: (r["day"], r["agent"], r["session"], r["model"], r["long"], r["fast"], r["cwd"])), "sessions": dict(sorted(sessions.items())),
        "skills": sorted((k for s in sources.values() for k in s["skills"] if k["day"] >= shown), key=lambda k: (k["day"], k["agent"], k["name"])),
        "limits": claude_limits() + latest.get("all", []), "tasks": tasks(harness), "skipped": len(refused), "agents": agents, **({} if whole else {"partial": True}),
    }


if __name__ == "__main__":
    run(load, sys.argv[1:])
