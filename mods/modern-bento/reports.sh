#!/bin/sh
# reports.sh <harness folder> <address>: the newest 10 files of the last 7 days that hold a report of that worker.
# Prints their names within Inbox, newest first. Changes nothing.
dir=${1:-} address=${2:-}
[ -f "$dir/.modern-bento" ] || { echo "That is not a Modern Bento folder." >&2; exit 2; }
printf '%s' "$address" | grep -Eqx '([A-Za-z0-9_-]+/)?t[0-9][0-9a-z]*' || { echo "That is not a terminal's address." >&2; exit 2; }
cd "$dir/Inbox" || exit 1
find Reports Archive -maxdepth 1 -type f -name '[0-9]*-[0-9]*.md' -mtime -7 -exec grep -l "^Report from $address: " {} + 2> /dev/null |
  grep -E '/[0-9]{9,11}-[0-9]+(-[0-9]+)?\.md$' | sort -t / -k 2,2r | head -n 10
exit 0
