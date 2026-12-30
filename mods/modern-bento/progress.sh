#!/bin/sh
# progress.sh <steps done> <steps in all>: how far this worker is, for its row in the sidebar.
# One short line is added to .progress; the newest of a terminal counts. Nobody is told or disturbed.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
bad() { echo "Say how many steps are done, and how many there are, such as: progress.sh 3 7" >&2; exit 2; }
[ $# -eq 2 ] || bad
for n in "$1" "$2"; do case $n in '' | *[!0-9]* | ????*) bad ;; esac; done
{ [ "$2" -gt 0 ] && [ "$1" -le "$2" ]; } || bad
case ${HC_TERMINAL_ID:-} in '' | *[!A-Za-z0-9]*) bad ;; esac
printf '%s %s %s %s\n' "$(date +%s)" "$HC_TERMINAL_ID" "$1" "$2" >> "$dir/.progress"
