#!/bin/sh
# Makes and tidies the coordinator's folder inside a notes vault. Never deletes a file, and
# replaces only its own scripts.
#   harness.sh init <vault> <folder name> [<picked>]  prints the folder's path; exit 2: the name is taken
#   harness.sh tidy <picked>                 makes the folder for picked entries, removes those older than 7 days
#   harness.sh archive <folder> <card>       moves Inbox/<card> to Inbox/Archive, prints its name there
#   harness.sh coordinator <folder> <address>  remembers where report.sh finds the coordinator
set -eu
fail() { code=$1; shift; printf '%s\n' "$*" >&2; exit "$code"; }
marker=.modern-bento # the name this had first: folders made then keep working

plain_name() {
  case $1 in '' | .* | -* | */*) return 1 ;; esac
}

case ${1:-} in
init)
  vault=${2:-} name=${3:-}
  [ -d "$vault" ] || fail 1 "There is no folder at $vault."
  plain_name "$name" || fail 1 "Choose a folder name without / that does not start with a dot or dash."
  dir=$vault/$name
  if [ -L "$dir" ] || { [ -e "$dir" ] && [ ! -f "$dir/$marker" ]; }; then
    fail 2 "$name already exists in this vault and was not made by Meoworc."
  fi
  mkdir -p "$dir"
  : >> "$dir/$marker"
  mkdir -p "$dir/Inbox/Archive" "$dir/Inbox/Reports" "$dir/Inbox/Summaries" "$dir/Investigations" "$dir/Projects" "$dir/Decisions" "$dir/Daily"
  here=$(cd "$(dirname "$0")" && pwd)
  for f in tell.sh report.sh progress.sh unread.sh picked.sh; do cp "$here/$f" "$dir/$f"; done
  [ -e "$dir/Preferences.md" ] || cat > "$dir/Preferences.md" <<'TEXT'
# How I like to work

Agents read this before they start. Only you change it. For example:

- Language to answer in:
- Before calling something done:
- Never:
TEXT
  [ -z "${4:-}" ] || printf '%s\n' "$4" > "$dir/.picked"
  printf '%s\n' "$dir"
  ;;
archive)
  dir=${2:-} card=${3:-}
  [ -f "$dir/$marker" ] || fail 1 "$dir is not a Meoworc folder."
  plain_name "$card" && [ -f "$dir/Inbox/$card" ] || fail 1 "There is no such card."
  to=$dir/Inbox/Archive/$card n=2
  while [ -e "$to" ]; do to=$dir/Inbox/Archive/${card%.md}-$n.md n=$((n + 1)); done
  mv -n "$dir/Inbox/$card" "$to"
  [ ! -e "$dir/Inbox/$card" ] || fail 1 "The card could not be moved."
  basename "$to"
  ;;
tidy)
  dir=${2:-}
  case $dir in /*/picked) ;; *) fail 1 "That is not the folder for picked entries." ;; esac
  mkdir -p "$dir"
  chmod 700 "$dir"
  find "$dir" -maxdepth 1 -type f -name '*.md' -mtime +7 -exec rm -f {} +
  ;;
coordinator)
  dir=${2:-} address=${3:-}
  [ -f "$dir/$marker" ] || fail 1 "$dir is not a Meoworc folder."
  printf '%s\n' "$address" > "$dir/.coordinator"
  ;;
*) fail 1 "Use: harness.sh init <vault> <folder name> [<picked>] | tidy <picked> | archive <folder> <card> | coordinator <folder> <address>" ;;
esac
