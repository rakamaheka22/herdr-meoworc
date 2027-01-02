#!/usr/bin/env python3
"""Worker photos for the Appearance dialog: checking a JPG or PNG by its content (the size from its header),
copying it under a name from its hash with its metadata removed, and tidying our old copies.

  avatars.py check <file>
  avatars.py add <file> <avatars folder>
  avatars.py discard <avatars folder> <name>...
  avatars.py prune <avatars folder> <keep name>...

Prints JSON. A path is always an argument, never part of a command string. Nothing leaves the computer.
"""
import hashlib, json, os, re, struct, sys, zlib
sys.dont_write_bytecode = True

MAX_BYTES = 500 * 1024
MIN_PX, MAX_PX = 128, 1024
OWN_NAME = re.compile(r"^meoworc-avatar-[0-9a-f]{16}\.(?:jpg|png)$")
PNG_META = {b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"tIME"}
SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


def exif_orientation(tiff):
    """The EXIF orientation (IFD0 tag 0x0112) of a TIFF block, or None when it does not say."""
    try:
        if tiff[:2] == b"II":
            bo = "<"
        elif tiff[:2] == b"MM":
            bo = ">"
        else:
            return None
        offset = struct.unpack(bo + "I", tiff[4:8])[0]
        count = struct.unpack(bo + "H", tiff[offset:offset + 2])[0]
        for k in range(count):
            e = offset + 2 + k * 12
            tag, typ, n = struct.unpack(bo + "HHI", tiff[e:e + 8])
            if tag == 0x0112 and n == 1:
                if typ == 3:
                    return struct.unpack(bo + "H", tiff[e + 8:e + 10])[0]
                if typ == 4:
                    return struct.unpack(bo + "I", tiff[e + 8:e + 12])[0]
    except (struct.error, IndexError):
        return None
    return None


def png_info(data):
    """{width, height, animated, orientation, stripped} or {problem}."""
    i, kept, width, height, animated, orientation, first, ended = 8, bytearray(data[:8]), None, None, False, None, True, False
    while i < len(data):
        if i + 12 > len(data):
            return {"problem": "cut"}
        length = struct.unpack(">I", data[i:i + 4])[0]
        if length > 0x7FFFFFFF or i + 12 + length > len(data):
            return {"problem": "cut"}
        tag = data[i + 4:i + 8]
        body = data[i + 8:i + 8 + length]
        raw = data[i:i + 12 + length]
        crc = struct.unpack(">I", data[i + 8 + length:i + 12 + length])[0]
        if zlib.crc32(tag + body) & 0xFFFFFFFF != crc:
            return {"problem": "cut"}
        if first:
            if tag != b"IHDR" or length != 13:
                return {"problem": "not_image"}
            first = False
            width, height = struct.unpack(">II", body[:8])
        if tag == b"acTL":
            animated = True
        if tag == b"eXIf":
            found = exif_orientation(body)
            if found is not None:
                orientation = found
        if tag not in PNG_META:
            kept += raw
        i += 12 + length
        if tag == b"IEND":
            ended = True
            break
    if width is None or not ended:
        return {"problem": "cut"}
    return {"width": width, "height": height, "animated": animated, "orientation": orientation, "stripped": bytes(kept)}


def jpeg_info(data):
    """{width, height, components, orientation, stripped} or {problem}."""
    i, kept, width, height, components, orientation = 2, bytearray(data[:2]), None, None, None, None
    while i < len(data):
        if data[i] != 0xFF:
            return {"problem": "cut"}
        start = i
        while i < len(data) and data[i] == 0xFF:
            i += 1
        if i >= len(data):
            return {"problem": "cut"}
        m = data[i]
        if m == 0xD9:  # end of image
            kept += data[start:i + 1]
            i += 1
            break
        if m == 0xD8 or 0xD0 <= m <= 0xD7 or m == 0x01:  # standalone markers
            kept += data[start:i + 1]
            i += 1
            continue
        if i + 3 > len(data):
            return {"problem": "cut"}
        length = struct.unpack(">H", data[i + 1:i + 3])[0]
        if length < 2 or i + 1 + length > len(data):
            return {"problem": "cut"}
        seg = data[i + 3:i + 1 + length]
        raw = data[start:i + 1 + length]
        if m == 0xE1 and seg[:6] == b"Exif\x00\x00":
            found = exif_orientation(seg[6:])
            if found is not None:
                orientation = found
        if m in SOF:
            if len(seg) < 6:
                return {"problem": "cut"}
            height, width = struct.unpack(">HH", seg[1:5])
            components = seg[5]
        if m == 0xDA:  # start of scan: its header, then the picture, ending in EOI
            rest = data[i + 1 + length:]
            if b"\xff\xd9" not in rest:
                return {"problem": "cut"}
            kept += raw + rest
            i = len(data)
            break
        if not (0xE1 <= m <= 0xEF or m == 0xFE):  # keep JFIF (APP0) and the image's own tables; drop EXIF/XMP/IPTC/text
            kept += raw
        i = i + 1 + length
    if width is None or i < len(data):
        return {"problem": "cut"}
    return {"width": width, "height": height, "components": components, "orientation": orientation, "stripped": bytes(kept)}


def inspect(data):
    """{ok, kind, width, height, hash, data} for a picture that keeps the rule, else {problem, width?, height?}."""
    if len(data) > MAX_BYTES:
        return {"problem": "too_big"}
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        kind, info = "png", png_info(data)
    elif data.startswith(b"\xff\xd8"):
        kind, info = "jpg", jpeg_info(data)
    else:
        return {"problem": "not_image"}
    if "problem" in info:
        return info
    w, h = info["width"], info["height"]
    base = {"width": w, "height": h}
    if kind == "png" and info["animated"]:
        return {**base, "problem": "animated_png"}
    if kind == "jpg" and info["components"] == 4:
        return {**base, "problem": "cmyk"}
    if info.get("orientation") not in (None, 1):
        return {**base, "problem": "exif_turned"}
    if w != h:
        return {**base, "problem": "not_square"}
    if w < MIN_PX:
        return {**base, "problem": "too_small"}
    if w > MAX_PX:
        return {**base, "problem": "too_big_px"}
    stripped = info["stripped"]
    return {"ok": True, "kind": kind, "width": w, "height": h, "hash": hashlib.sha256(stripped).hexdigest()[:16], "data": stripped}


def read_head(path):
    """Up to MAX_BYTES + 1 bytes (so an over-long file is known by its size, not read whole)."""
    with open(path, "rb") as f:
        return f.read(MAX_BYTES + 1)


def check(path):
    try:
        data = read_head(path)
    except OSError:
        return {"ok": False, "problem": "unreadable"}
    res = inspect(data)
    if "problem" in res:
        return {"ok": False, **{k: v for k, v in res.items() if k != "data"}}
    return {"ok": True, **{k: v for k, v in res.items() if k != "data"}}


def add(path, folder):
    """Copy the picture into `folder` as meoworc-avatar-<hash>.<jpg|png>, metadata removed. An existing copy of
    the same content is kept as it is and reported `existed`."""
    try:
        data = read_head(path)
    except OSError:
        return {"ok": False, "problem": "unreadable"}
    res = inspect(data)
    if "problem" in res:
        return {"ok": False, **{k: v for k, v in res.items() if k != "data"}}
    name = f"meoworc-avatar-{res['hash']}.{res['kind']}"
    dest = os.path.join(folder, name)
    info = {"ok": True, "file": name, "kind": res["kind"], "width": res["width"], "height": res["height"], "hash": res["hash"]}
    if os.path.exists(dest) or os.path.islink(dest):
        if os.path.islink(dest) or not os.path.isfile(dest):
            return {"ok": False, "problem": "copy_failed"}
        return {**info, "existed": True}
    temp = os.path.join(folder, f".{name}.{os.getpid()}.part")
    try:
        os.makedirs(folder, mode=0o700, exist_ok=True)
        with open(temp, "wb") as f:
            f.write(res["data"])
        os.replace(temp, dest)
    except OSError:
        return {"ok": False, "problem": "copy_failed"}
    finally:
        try:
            if os.path.exists(temp):
                os.remove(temp)
        except OSError:
            pass
    return {**info, "existed": False}


def _own_file(folder, name):
    """The full path when `name` is one of our own copies in `folder` (a regular file, not a symlink), else None."""
    if not OWN_NAME.match(name):
        return None
    full = os.path.join(folder, name)
    if os.path.islink(full) or not os.path.isfile(full):
        return None
    return full


def discard(folder, names):
    """Delete exactly the named copies of ours (a Save or a choose that did not finish). Nothing else."""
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
    """Delete only our own meoworc-avatar-... copies in `folder` whose names are not in `keep` (compared without
    case, for Windows). Never a symlink, a folder or anything that is not our own name."""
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
        if command == "add" and len(argv) == 4:
            return add(argv[2], argv[3])
        if command == "discard" and len(argv) >= 3:
            return discard(argv[2], argv[3:])
        if command == "prune" and len(argv) >= 3:
            return prune(argv[2], argv[3:])
    except (OSError, ValueError):
        return {"ok": False, "problem": "copy_failed" if command == "add" else "unreadable"}
    return {"ok": False, "problem": "usage"}


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass
    print(json.dumps(main(sys.argv)))
