"""The newest messages between the person and one agent, for the open panel in Tasks. It only reads, keeps nothing,
and leaves out tool calls, thinking and what programs wrote. Prints JSON.
  talk.py <claude-code | codex | opencode> <session> [<seen>]    <seen>: from the last answer; unchanged gives {"same": true}"""
import sys
sys.dont_write_bytecode = True  # a new file in the mod's folder would make Herdr load it again
import glob, json, os, re, sqlite3
from outside import Problem, run
from usage import CLAUDE, codex_id, jsonl_files, open_opencode, seconds

MOST, LONGEST = 20, 4000  # messages, and characters of one
STEP, BACK = 1 << 20, 16 << 20  # bytes read at once, and in all, from the end of a file
NOTE = re.compile(r"\s*(?:<(?:local-command|system-reminder|task-notification|bash-|user-prompt|environment_context|user_instructions|skill|turn_aborted|permissions)|\[Request interrupted|# AGENTS|Another Claude session|This session is being continued)")
REMINDER = re.compile(r"<system-reminder>.*?</system-reminder>", re.S)
COMMAND = re.compile(r"\s*<command-(?:name|message|args)>")


def typed(text):
    """What the person typed, or "" for what a program wrote in their place."""
    if COMMAND.match(text):
        part = {k: v.strip() for k, v in re.findall(r"<command-(name|args)>(.*?)</command-\1>", text, re.S)}
        return f"{part.get('name', '')} {part.get('args', '')}".strip()
    return "" if NOTE.match(text) else REMINDER.sub("", text).strip()


def texts(content, kind):
    if isinstance(content, str):
        return [content]
    return [b["text"] for b in content if isinstance(b, dict) and b.get("type") == kind and isinstance(b.get("text"), str)] if isinstance(content, list) else []


def claude(o):
    m = o.get("message")
    if not isinstance(m, dict) or o.get("isMeta") or o.get("isCompactSummary") or o.get("isSidechain"):
        return None
    if o.get("type") == "assistant":
        return "agent", m.get("id"), "\n\n".join(texts(m.get("content"), "text")).strip()
    origin = o.get("origin")
    if o.get("type") != "user" or (isinstance(origin, dict) and origin.get("kind") != "human"):
        return None
    return "you", None, "\n\n".join(filter(None, map(typed, texts(m.get("content"), "text"))))


def codex(o):
    p = o.get("payload")
    if o.get("type") != "response_item" or not isinstance(p, dict) or p.get("type") != "message":
        return None
    if p.get("role") == "assistant":
        return "agent", None, "\n\n".join(texts(p.get("content"), "output_text")).strip()
    return ("you", None, "\n\n".join(filter(None, map(typed, texts(p.get("content"), "input_text"))))) if p.get("role") == "user" else None


def message(who, at, text):
    return {"who": who, "at": int(at), "text": text[:LONGEST].rstrip(), **({"cut": True} if len(text) > LONGEST else {})}


def lines_back(path):
    """The whole lines of a file, the last one first. What is still being written has no end yet."""
    with open(path, "rb") as f:
        at, rest = f.seek(0, 2), b""
        stop, ended = max(0, at - BACK), False
        while at > stop:
            size = min(STEP, at - stop)
            at -= size
            f.seek(at)
            parts = (f.read(size) + rest).split(b"\n")
            if not ended:  # behind the last line's end stands nothing, or half a line
                if len(parts) == 1:
                    rest = parts[0]
                    continue
                parts.pop()
                ended = True
            rest = parts[0]
            yield from reversed(parts[1:])
        if at == 0 and ended:
            yield rest


def from_file(path, read, seen):
    s = os.stat(path)
    now = f"{s.st_size}-{s.st_mtime_ns}"
    if now == seen:
        return {"same": True}
    found, last = [], None  # newest first
    for line in lines_back(path):
        try:
            o = json.loads(line)
            got = read(o) if isinstance(o, dict) else None
            at = seconds(o["timestamp"]) * 1000 if got and got[2] else 0
        except (ValueError, TypeError, KeyError, AttributeError):
            continue
        if not got or not got[2]:
            continue
        who, key, text = got
        if key and key == last:  # one reply, written on several lines
            found[-1] = (who, found[-1][1], f"{text}\n\n{found[-1][2]}")
            continue
        if len(found) == MOST:
            break
        found.append((who, at, text))
        last = key
    return {"messages": [message(*m) for m in reversed(found)], "seen": now}


def from_opencode(session, seen):
    try:
        db = open_opencode()
    except sqlite3.OperationalError:
        raise Problem("none")
    tables = {n for (n,) in db.execute("select name from sqlite_master where type = 'table'")}
    text, J = "json_extract(data, '$.text')", "json_valid(data) and json_extract(data, '$.%s')"
    for new in (True, False):
        messages, parts = ("session_message", "session_part") if new else ("message", "part")
        if messages not in tables:
            continue
        count, *last = db.execute(f"select count(*), max(time_updated) from {messages} where session_id = ?", (session,)).fetchone()
        if not count:
            continue
        if parts in tables:
            last += db.execute(f"select count(*), max(time_updated) from {parts} where session_id = ?", (session,)).fetchone()
        now = "-".join(map(str, [count, *last]))
        if now == seen:
            return {"same": True}
        found = []
        role = "type" if new else "case when json_valid(data) then json_extract(data, '$.role') end"
        own = f"case when json_valid(data) then {text} end" if new else "null"
        spoken = "type = 'text' and json_valid(data)" if new else (J % "type") + " = 'text' and json_extract(data, '$.synthetic') is not 1"
        order = "ordinal" if new else "time_created, id"
        for mid, kind, at, words in db.execute(f"select id, {role}, time_created, {own} from {messages} where session_id = ? order by {'seq' if new else 'time_created'} desc limit 1000", (session,)):
            if kind not in ("user", "assistant"):
                continue
            if words is None and parts in tables:
                words = "\n\n".join(t for (t,) in db.execute(f"select {text} from {parts} where session_id = ? and message_id = ? and {spoken} order by {order}", (session, mid)) if isinstance(t, str) and t.strip())
            words = words.strip() if isinstance(words, str) else ""
            if kind == "user":
                words = typed(words)
            if words:
                found.append(message("you" if kind == "user" else "agent", at, words))
            if len(found) == MOST:
                break
        return {"messages": found[::-1], "seen": now}
    raise Problem("none")


def load(args):
    if len(args) not in (2, 3) or args[0] not in ("claude-code", "codex", "opencode") or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,99}", args[1]):
        raise Problem("said", "Use: talk.py <agent> <session> [<seen>]")
    agent, session, seen = args[0], args[1], args[2] if len(args) == 3 else None
    if agent == "opencode":
        return from_opencode(session, seen)
    if agent == "claude-code":
        files = glob.glob(os.path.join(glob.escape(CLAUDE), "projects", "*", f"{session}.jsonl"))
    else:
        files = [f for f in jsonl_files(agent) if codex_id(f) == session]
    if not files:
        raise Problem("none")
    return from_file(max(files, key=os.path.getmtime), claude if agent == "claude-code" else codex, seen)


if __name__ == "__main__":
    run(load, sys.argv[1:])
