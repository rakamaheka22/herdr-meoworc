#!/usr/bin/env python3
"""Worker photos for the Appearance dialog: checking a JPG or PNG by its content (the size from its header),
copying it under a name from its hash with its metadata removed, and tidying our old copies.

  avatars.py add <file> <avatars folder>
  avatars.py prune <avatars folder> <keep name>...

Prints JSON. A path is always an argument, never part of a command string. Nothing leaves the computer.
"""
import hashlib, json, os, re, struct, sys, zlib
sys.dont_write_bytecode = True  # Herdr reloads the mod when a file appears in it
from copies import prune as prune_ours, read_head

MAX_BYTES = 500 * 1024
MIN_PX, MAX_PX = 128, 1024
OWN_NAME = re.compile(r"^meoworc-avatar-[0-9a-f]{16}\.(?:jpg|png)$")
OWN_PART = re.compile(r"^\.meoworc-avatar-[0-9a-f]{16}\.(?:jpg|png)\.\d+\.part$")
PNG_META = {b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"tIME"}
KEEP_APP = {0xE0, 0xE2}  # JFIF and the ICC colour profile stay; EXIF, XMP, IPTC, ICC-less APPn and text go
SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


def exif_orientations(tiff):
    """Every EXIF orientation (IFD0 tag 0x0112) in a TIFF block."""
    out = []
    try:
        if tiff[:2] == b"II":
            bo = "<"
        elif tiff[:2] == b"MM":
            bo = ">"
        else:
            return out
        offset = struct.unpack(bo + "I", tiff[4:8])[0]
        count = struct.unpack(bo + "H", tiff[offset:offset + 2])[0]
        for k in range(count):
            e = offset + 2 + k * 12
            tag, typ, n = struct.unpack(bo + "HHI", tiff[e:e + 8])
            if tag == 0x0112 and n == 1:
                if typ == 3:
                    out.append(struct.unpack(bo + "H", tiff[e + 8:e + 10])[0])
                elif typ == 4:
                    out.append(struct.unpack(bo + "I", tiff[e + 8:e + 12])[0])
    except (struct.error, IndexError):
        return out
    return out


def png_info(data):
    """{width, height, animated, orientations, stripped} or {problem}."""
    i, kept, width, height, animated, orientations, first, ended, idat = 8, bytearray(data[:8]), None, None, False, [], True, False, False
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
            orientations += exif_orientations(body)
        if tag == b"IDAT" and length > 0:
            idat = True
        if tag not in PNG_META:
            kept += raw
        i += 12 + length
        if tag == b"IEND":
            ended = True
            break
    if width is None or not ended or not idat:
        return {"problem": "cut"}
    return {"width": width, "height": height, "animated": animated, "orientations": orientations, "stripped": bytes(kept)}


def jpeg_info(data):
    """{width, height, components, orientations, stripped} or {problem}."""
    i, kept, width, height, components, orientations = 2, bytearray(data[:2]), None, None, None, []
    saw_sos = saw_eoi = False
    while i < len(data):
        if data[i] != 0xFF:
            return {"problem": "cut"}
        start = i
        while i < len(data) and data[i] == 0xFF:
            i += 1
        if i >= len(data):
            return {"problem": "cut"}
        m = data[i]
        if m == 0xD9:  # end of image before any scan: no picture
            kept += data[start:i + 1]
            i += 1
            saw_eoi = True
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
            orientations += exif_orientations(seg[6:])
        if m in SOF:
            if len(seg) < 6:
                return {"problem": "cut"}
            height, width = struct.unpack(">HH", seg[1:5])
            components = seg[5]
        if m == 0xDA:  # start of scan: its header, then the picture, which must end in EOI
            rest = data[i + 1 + length:]
            if not rest.rstrip(b"\x00").endswith(b"\xff\xd9"):
                return {"problem": "cut"}
            kept += raw + rest
            saw_sos = saw_eoi = True
            i = len(data)
            break
        if m in KEEP_APP or not (0xE1 <= m <= 0xEF or m == 0xFE):  # keep JFIF, ICC and the image's own tables; drop EXIF/XMP/IPTC/text
            kept += raw
        i = i + 1 + length
    if width is None or not saw_sos or not saw_eoi or i < len(data):
        return {"problem": "cut"}
    return {"width": width, "height": height, "components": components, "orientations": orientations, "stripped": bytes(kept)}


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
    if any(o not in (None, 1) for o in info["orientations"]):
        return {**base, "problem": "exif_turned"}
    if w != h:
        return {**base, "problem": "not_square"}
    if w < MIN_PX:
        return {**base, "problem": "too_small"}
    if w > MAX_PX:
        return {**base, "problem": "too_big_px"}
    stripped = info["stripped"]
    return {"ok": True, "kind": kind, "width": w, "height": h, "hash": hashlib.sha256(stripped).hexdigest()[:16], "data": stripped}


def add(path, folder):
    """Copy the picture into `folder` as meoworc-avatar-<hash>.<jpg|png>, metadata removed and the ICC profile
    kept. An existing copy of the same content is kept as it is and reported `existed`."""
    try:
        data = read_head(path, MAX_BYTES)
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


def prune(folder, keep):
    """Remove only our own meoworc-avatar-... copies in `folder` whose names are not in `keep`, and leftover
    `.part` files of a killed copy. Never a symlink, a folder, a shipped photo or the person's own files."""
    return {"ok": True, "removed": prune_ours(folder, keep, OWN_NAME, OWN_PART)}


def main(argv):
    if len(argv) < 2:
        return {"ok": False, "problem": "usage"}
    command = argv[1]
    try:
        if command == "add" and len(argv) == 4:
            return add(argv[2], argv[3])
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
