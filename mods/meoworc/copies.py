#!/usr/bin/env python3
"""Shared pieces for our own copies of the person's files, used by sounds.py and avatars.py: reading a bounded
head of a file, recognising our own copies from a name pattern given by the caller, deleting named ones
(discard) and sweeping our old ones and leftover temp parts (prune). Never follows a symlink, deletes a folder
or touches a name that is not one of ours.
"""
import os


def read_head(path, max_bytes):
    """Up to max_bytes + 1 bytes of a file (so an over-long one is known by its size, not read whole)."""
    with open(path, "rb") as f:
        return f.read(max_bytes + 1)


def own_file(folder, name, pattern):
    """The full path when `name` is one of our own copies in `folder` (a regular file, not a symlink), else None."""
    if not pattern.match(name):
        return None
    full = os.path.join(folder, name)
    if os.path.islink(full) or not os.path.isfile(full):
        return None
    return full


def discard(folder, names, pattern):
    """Delete exactly the named copies of ours (a Save or a choose that did not finish). Nothing else."""
    removed = []
    for name in names:
        full = own_file(folder, name, pattern)
        if not full:
            continue
        try:
            os.remove(full)
            removed.append(name)
        except OSError:
            pass
    return removed


def prune(folder, keep, pattern, parts=None):
    """Delete our own copies in `folder` whose names are not in `keep` (compared without case, for Windows), and
    leftover temp parts of ours when a pattern for them is given (e.g. a copy whose run was killed). Never a
    symlink, a folder or anything that is not our own name."""
    kept = {name.lower() for name in keep}
    removed = []
    try:
        names = sorted(os.listdir(folder))
    except OSError:
        names = []
    for name in names:
        if name.lower() in kept:
            continue
        full = own_file(folder, name, pattern)
        if not full and parts is not None and parts.match(name):
            full = os.path.join(folder, name)
            if os.path.islink(full) or not os.path.isfile(full):
                full = None
        if not full:
            continue
        try:
            os.remove(full)
            removed.append(name)
        except OSError:
            pass
    return removed
