#!/bin/sh
# report.sh <text>: a worker's report to the coordinator, kept as a file when it cannot be told now.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
[ -n "$(printf %s "${1:-}" | tr -d '[:space:]')" ] || { echo "Say what happened: report.sh \"web: tests pass\"" >&2; exit 2; }
text="Report from ${HC_TERMINAL_ID:-a worker}: $1"
to=$(cat "$dir/.coordinator" 2> /dev/null)
if sh "$dir/tell.sh" "$to" "$text" > /dev/null 2>&1; then
  echo "The coordinator has it."
else
  at=$(date +%s) n=1
  # Numbered, so reports of one second stay in order; -C never writes over another worker's.
  until (set -C; printf '%s\n' "$text" > "$dir/Inbox/Reports/$at-$(printf %03d "$n").md") 2> /dev/null; do
    n=$((n + 1))
    [ "$n" -lt 1000 ] || { echo "The report could not be kept in $dir/Inbox/Reports." >&2; exit 1; }
  done
  echo "The coordinator is not free. Your report is kept for it."
fi
