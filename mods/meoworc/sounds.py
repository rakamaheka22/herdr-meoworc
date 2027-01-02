#!/usr/bin/env python3
"""Herdr's attention sounds, for the Appearance dialog: checking an MP3, copying it under our own name,
and tidying our old copies. Herdr plays the sounds itself.

  sounds.py check <file>
  sounds.py copy <file> <sounds folder> <blocked|done>
  sounds.py discard <sounds folder> <name>...
  sounds.py exists <path>...
  sounds.py prune <sounds folder> <keep name>...

Prints JSON. A path is always an argument, never part of a command string. Nothing leaves the computer.
"""
import json, os, re, sys
sys.dont_write_bytecode = True

MAX_BYTES = 5 * 1024 * 1024
MIN_FRAMES = 2  # the start frame and a following one: enough to know it is a playable MP3
PREFIX = {"blocked": "needs-you", "done": "done"}
OWN_NAME = re.compile(r"^meoworc-(?:needs-you|done)-[0-9a-f]{8}\.mp3$")

_BITRATES = {
    1: {1: (0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448),
        2: (0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384),
        3: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)},
    2: {1: (0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256),
        2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
        3: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)},
}
_RATES = {1: (44100, 48000, 32000), 2: (22050, 24000, 16000), 25: (11025, 12000, 8000)}


def frame_length(b, at):
    """The length in bytes of the MPEG audio frame whose header starts at `at`, or 0 when it is not one."""
    if at + 4 > len(b):
        return 0
    b0, b1, b2 = b[at], b[at + 1], b[at + 2]
    if b0 != 0xFF or (b1 & 0xE0) != 0xE0:
        return 0
    v, l = (b1 >> 3) & 3, (b1 >> 1) & 3
    if v == 1 or l == 0:
        return 0
    version = 1 if v == 3 else (2 if v == 2 else 25)
    layer = 4 - l
    bitrate_index = (b2 >> 4) & 0xF
    rate_index = (b2 >> 2) & 3
    if bitrate_index in (0, 15) or rate_index == 3:
        return 0
    bitrate = _BITRATES[1 if version == 1 else 2][layer][bitrate_index]
    rate = _RATES[version][rate_index]
    pad = (b2 >> 1) & 1
    if layer == 1:  # Layer I: 32 samples a frame, each in a 4-byte slot; padding is a whole slot
        return ((12 * bitrate * 1000) // rate + pad) * 4
    factor = 144 if version == 1 or layer == 2 else 72  # Layer II: 144; Layer III: 144 on MPEG 1, 72 on MPEG 2/2.5
    return (factor * bitrate * 1000) // rate + pad


def is_mp3(b):
    """True when `b` starts with an ID3v2 tag or an MPEG frame and at least two valid frames follow. What comes
    after them is not checked (ID3v1, APEv2, zero padding or other trailing bytes are all fine)."""
    if len(b) < 4:
        return False
    i = 0
    if b[0:3] == b"ID3":
        if len(b) < 10:
            return False
        size = ((b[6] & 0x7F) << 21) | ((b[7] & 0x7F) << 14) | ((b[8] & 0x7F) << 7) | (b[9] & 0x7F)
        i = 10 + size + (10 if (b[5] & 0x10) else 0)
        if i >= len(b):
            return False  # a tag alone is no sound
    for _ in range(MIN_FRAMES):
        length = frame_length(b, i)
        if not length or i + length > len(b):
            return False
        i += length
    return True


def read_head(path):
    """Up to MAX_BYTES + 1 bytes of the file (so an over-long one is known by its size, not read whole)."""
    with open(path, "rb") as f:
        return f.read(MAX_BYTES + 1)


def inspect(path):
    """(problem, data): None and the bytes when it is a fine MP3; else a problem and None."""
    try:
        data = read_head(path)
    except OSError:
        return "unreadable", None
    if len(data) > MAX_BYTES:
        return "too_big", None
    if not is_mp3(data):
        return "not_mp3", None
    return None, data


def short_hash(data):
    h = 0x811C9DC5
    for byte in data:
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def check(path):
    problem, _ = inspect(path)
    if problem:
        return {"ok": False, "problem": problem}
    return {"ok": True, "name": os.path.basename(path)}


def copy(path, folder, role):
    if role not in PREFIX:
        return {"ok": False, "problem": "copy_failed"}
    problem, data = inspect(path)
    if problem:
        return {"ok": False, "problem": problem}
    name = f"meoworc-{PREFIX[role]}-{short_hash(data)}.mp3"
    dest = os.path.join(folder, name)
    if os.path.exists(dest) or os.path.islink(dest):
        # Same name means the same bytes were copied before: it existed before this Save, so keep it as it is.
        if os.path.islink(dest) or not os.path.isfile(dest):
            return {"ok": False, "problem": "copy_failed"}
        return {"ok": True, "file": name, "existed": True}
    temp = os.path.join(folder, f".{name}.{os.getpid()}.part")
    try:
        os.makedirs(folder, exist_ok=True)
        with open(temp, "wb") as f:
            f.write(data)
        os.replace(temp, dest)
    except OSError:
        return {"ok": False, "problem": "copy_failed"}
    finally:
        try:
            if os.path.exists(temp):
                os.remove(temp)
        except OSError:
            pass
    return {"ok": True, "file": name, "existed": False}


def exists(paths):
    return [os.path.exists(p) for p in paths]


def _own_file(folder, name):
    """The full path when `name` is one of our own copies in `folder` (a regular file, not a symlink), else None."""
    if not OWN_NAME.match(name):
        return None
    full = os.path.join(folder, name)
    if os.path.islink(full) or not os.path.isfile(full):
        return None
    return full


def discard(folder, names):
    """Delete exactly the named copies of ours (fresh copies of a Save that did not finish). Nothing else."""
    removed = []
    for name in names:
        full = _own_file(folder, name)
        if not full:
            continue
        try:
            os.remove(full)
            removed.append(name)
        except OSError:
            pass
    return {"ok": True, "removed": removed}


def prune(folder, keep):
    """Delete only our own meoworc-... copies in `folder` whose names are not in `keep` (compared without case,
    for Windows). Never a symlink, a folder or anything that is not our own name."""
    kept = {name.lower() for name in keep}
    removed = []
    try:
        names = sorted(os.listdir(folder))
    except OSError:
        names = []
    for name in names:
        if name.lower() in kept:
            continue
        full = _own_file(folder, name)
        if not full:
            continue
        try:
            os.remove(full)
            removed.append(name)
        except OSError:
            pass
    return {"ok": True, "removed": removed}


def main(argv):
    if len(argv) < 2:
        return {"ok": False, "problem": "usage"}
    command = argv[1]
    try:
        if command == "check" and len(argv) == 3:
            return check(argv[2])
        if command == "copy" and len(argv) == 5:
            return copy(argv[2], argv[3], argv[4])
        if command == "exists":
            return {"exists": exists(argv[2:])}
        if command == "discard" and len(argv) >= 3:
            return discard(argv[2], argv[3:])
        if command == "prune" and len(argv) >= 3:
            return prune(argv[2], argv[3:])
    except (OSError, ValueError):
        return {"ok": False, "problem": "copy_failed" if command == "copy" else "unreadable"}
    return {"ok": False, "problem": "usage"}


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass
    print(json.dumps(main(sys.argv)))
