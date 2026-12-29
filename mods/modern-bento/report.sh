#!/bin/sh
# report.sh [text]: a worker's report to the coordinator; without text it reads it from standard input.
# The report is saved first. The coordinator is then only told to look, so nothing is lost or doubled.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
if [ $# -ge 1 ]; then text=$1; elif [ -t 0 ]; then text=; else text=$(cat); fi
[ -n "$(printf %s "$text" | tr -d '[:space:]')" ] || { echo "Say what happened: report.sh \"web: tests pass\"" >&2; exit 2; }
at=$(date +%s) n=1
# Numbered, so reports of one second stay in order; -C never writes over another worker's.
until (set -C; printf 'Report from %s: %s\n' "${HC_TERMINAL_ID:-a worker}" "$text" > "$dir/Inbox/Reports/$at-$(printf %03d "$n").md") 2> /dev/null; do
  n=$((n + 1))
  [ "$n" -lt 1000 ] || { echo "The report could not be kept in $dir/Inbox/Reports." >&2; exit 1; }
done
if sh "$dir/tell.sh" "$(cat "$dir/.coordinator" 2> /dev/null)" "Run sh unread.sh: a message is waiting." > /dev/null 2>&1; then
  echo "The coordinator has it."
else
  echo "The coordinator is not free. Your report is kept for it."
fi
