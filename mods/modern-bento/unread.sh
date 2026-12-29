#!/bin/sh
# unread.sh: prints messages the coordinator missed, then files them in Inbox/Archive.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
any=
for f in "$dir"/Inbox/Reports/*.md; do
  [ -f "$f" ] || continue
  any=1
  cat "$f" && echo && mv -n "$f" "$dir/Inbox/Archive/"
done
[ -n "$any" ] || echo "Nothing unread."
