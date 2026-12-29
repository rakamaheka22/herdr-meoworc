#!/bin/sh
# unread.sh: prints messages the coordinator missed, then files them in Inbox/Archive.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
any=
for f in "$dir"/Inbox/Reports/*.md; do
  [ -f "$f" ] || continue
  any=1
  name=$(basename "$f" .md) n=2
  to=$dir/Inbox/Archive/$name.md
  while [ -e "$to" ]; do to=$dir/Inbox/Archive/$name-$n.md n=$((n + 1)); done
  cat "$f" && echo && mv -n "$f" "$to"
done
[ -n "$any" ] || { echo "Nothing unread."; exit; }

# The coordinator may not search without asking, so it gets the list.
echo "Project notes:"
for f in "$dir"/Projects/*.md; do
  [ -f "$f" ] || continue
  repo=$(sed -n 's/^[-* ]*Repository:[[:space:]]*//p' "$f" | head -n 1)
  echo "Projects/$(basename "$f"): ${repo:-no repository line}"
done
