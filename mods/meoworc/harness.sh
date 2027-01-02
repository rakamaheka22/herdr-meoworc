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

# Git Bash's pwd says /c/...; a folder we print or store is C:/... there. Elsewhere nothing changes.
full_path() {
  case $1 in /[A-Za-z] | /[A-Za-z]/*) ;; *) printf '%s\n' "$1"; return ;; esac
  case $(uname -s 2> /dev/null) in MINGW* | MSYS* | CYGWIN*) ;; *) printf '%s\n' "$1"; return ;; esac
  letter=$(printf %s "${1#/}" | cut -c1 | tr 'a-z' 'A-Z')
  rest=${1#/?}
  if [ -n "$rest" ]; then printf '%s:%s\n' "$letter" "$rest"; else printf '%s:/\n' "$letter"; fi
}

# Git Bash's chmod does not stop another user; on Windows only the person, SYSTEM and Administrators may read it.
private_folder() {
  case $(uname -s 2> /dev/null) in MINGW* | MSYS* | CYGWIN*) ;; *) chmod 700 "$1" 2> /dev/null || true; return ;; esac
  # Windows' own programs: Git's whoami knows no /user and would be found first on PATH.
  sys=$(cygpath -u "${SystemRoot:-C:/Windows}" 2> /dev/null || printf '%s' /c/Windows)
  sid=$(MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' "$sys/System32/whoami.exe" /user /fo csv /nh 2> /dev/null | sed -n 's/.*\(S-[0-9][0-9-]*\).*/\1/p')
  [ -n "$sid" ] || return 1
  at=$(cygpath -w "$1" 2> /dev/null || printf '%s' "$1")
  MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' "$sys/System32/icacls.exe" "$at" /inheritance:r > /dev/null || return 1
  MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' "$sys/System32/icacls.exe" "$at" /grant:r "*$sid:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" > /dev/null || return 1
}

case ${1:-} in
init)
  vault=${2:-} name=${3:-}
  case $vault in \\\\* | //*) fail 1 "Network folders such as //server/share are not supported yet. Use a folder on this computer." ;; esac
  [ -d "$vault" ] || fail 1 "There is no folder at $vault."
  plain_name "$name" || fail 1 "Choose a folder name without / that does not start with a dot or dash."
  vault=$(full_path "$vault")
  case $vault in //*) fail 1 "Network folders such as //server/share are not supported yet. Use a folder on this computer." ;; esac
  vault=${vault%/}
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
  [ -z "${4:-}" ] || printf '%s\n' "$(full_path "${4%/}")" > "$dir/.picked"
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
  dir=$(full_path "${2:-}")
  case $dir in
    /*/picked | [A-Za-z]:/*/picked) ;;
    *) fail 1 "That is not the folder for picked entries." ;;
  esac
  case $dir in
    *//* | */../* | */.. | */./* | */.) fail 1 "That is not the folder for picked entries." ;;
  esac
  mkdir -p "$dir"
  private_folder "$dir" || fail 1 "The folder for picked entries could not be given rights for you only. Check the folder and its disk."
  find "$dir" -maxdepth 1 -type f -name '*.md' -mtime +7 -exec rm -f {} +
  ;;
coordinator)
  dir=${2:-} address=${3:-}
  [ -f "$dir/$marker" ] || fail 1 "$dir is not a Meoworc folder."
  printf '%s\n' "$address" > "$dir/.coordinator"
  ;;
*) fail 1 "Use: harness.sh init <vault> <folder name> [<picked>] | tidy <picked> | archive <folder> <card> | coordinator <folder> <address>" ;;
esac
