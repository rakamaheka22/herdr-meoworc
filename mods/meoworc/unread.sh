#!/bin/sh
# unread.sh: prints messages the coordinator missed, then files them in Inbox/Archive.
# Git Bash's pwd says /c/...; a folder we print or store is C:/... there. Elsewhere nothing changes.
full_path() {
  case $1 in /[A-Za-z] | /[A-Za-z]/*) ;; *) printf '%s\n' "$1"; return ;; esac
  case $(uname -s 2> /dev/null) in MINGW* | MSYS* | CYGWIN*) ;; *) printf '%s\n' "$1"; return ;; esac
  letter=$(printf %s "${1#/}" | cut -c1 | tr 'a-z' 'A-Z')
  rest=${1#/?}
  if [ -n "$rest" ]; then printf '%s:%s\n' "$letter" "$rest"; else printf '%s:/\n' "$letter"; fi
}
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
dir=$(full_path "$dir")
any=
for f in "$dir"/Inbox/Reports/*.md; do
  [ -f "$f" ] || continue
  any=1
  name=$(basename "$f" .md) n=2
  to=$dir/Inbox/Archive/$name.md
  while [ -e "$to" ]; do to=$dir/Inbox/Archive/$name-$n.md n=$((n + 1)); done
  # Indented, so that a line quoted inside a message cannot pass for another message.
  echo "=== Message $name"
  tr '\r' '\n' < "$f" | sed 's/^/  /' && echo && mv -n "$f" "$to"
done
[ -n "$any" ] || { echo "Nothing unread."; exit; }

# The coordinator may not search without asking, so it gets the list.
echo "Project notes:"
for f in "$dir"/Projects/*.md; do
  [ -f "$f" ] || continue
  repo=$(sed -n 's/^[-* ]*Repository:[[:space:]]*//p' "$f" | head -n 1)
  jira=$(sed -n 's/^[-* ]*Jira:[[:space:]]*//p' "$f" | head -n 1)
  echo "Projects/$(basename "$f"): ${repo:-no repository line}${jira:+, Jira $jira}"
done
