#!/bin/sh
# report.sh <text>: a worker's report to the coordinator, kept as a file when it cannot be told now.
dir=$(cd "$(dirname "$0")" && pwd) || exit 1
[ -n "$(printf %s "${1:-}" | tr -d '[:space:]')" ] || { echo "Say what happened: report.sh \"web: tests pass\"" >&2; exit 2; }
text="Report from ${HC_TERMINAL_ID:-a worker}: $1"
to=$(cat "$dir/.coordinator" 2> /dev/null)
if sh "$dir/tell.sh" "$to" "$text" > /dev/null 2>&1; then
  echo "The coordinator has it."
else
  file=$(mktemp "$dir/Inbox/Reports/$(date +%s)-XXXXXX") && printf '%s\n' "$text" > "$file" && mv "$file" "$file.md" || exit 1
  echo "The coordinator is not free. Your report is kept for it."
fi
