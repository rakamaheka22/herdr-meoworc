#!/bin/sh
# report.sh [text]: a worker's report to the coordinator; without text it reads it from standard input.
# report.sh done <card> <workers>: the same, and notes that this worker finished its part of the plan on that card.
# --file <path>: reads the text from a file instead of an argument (PowerShell has no heredoc or <); the file is left as it is.
# The report is saved first. The coordinator is then only told to look, so nothing is lost or doubled.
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
card= workers=
if [ "${1:-}" = done ] && [ $# -ge 2 ]; then
  card=$2 workers=${3:-1}
  case $card in '' | .* | -* | */* | *'
'*) card=/ ;; esac
  case $workers in '' | *[!0-9]* | ???*) workers=0 ;; esac
  { [ "$workers" -gt 0 ] && { [ -f "$dir/Inbox/$card" ] || [ -f "$dir/Inbox/Archive/$card" ]; }; } || { echo "There is no such plan. Report without \"done\" instead." >&2; exit 2; }
  # --file may follow; any other extra words are ignored as before (they never became the report).
  if [ "${4:-}" = --file ] && [ $# -ge 5 ]; then shift 3; else shift $#; fi
fi
file=
if [ "${1:-}" = --file ]; then
  [ $# -eq 2 ] || { echo "Use: report.sh --file <path>" >&2; exit 2; }
  file=$2
  [ -f "$file" ] || { echo "There is no file at $file." >&2; exit 2; }
  text=$(cat "$file")
elif [ $# -ge 1 ]; then text=$1; elif [ -t 0 ]; then text=; else text=$(cat); fi
[ -n "$(printf %s "$text" | tr -d '[:space:]')" ] || { echo "Say what happened: report.sh \"web: tests pass\"" >&2; exit 2; }
at=$(date +%s) n=1
# Numbered, so reports of one second stay in order; -C never writes over another worker's.
until (set -C; printf 'Report from %s: %s\n' "${HC_TERMINAL_ID:-a worker}" "$text" > "$dir/Inbox/Reports/$at-$(printf %03d "$n").md") 2> /dev/null; do
  n=$((n + 1))
  [ "$n" -lt 1000 ] || { echo "The report could not be kept in $dir/Inbox/Reports." >&2; exit 1; }
done
[ -z "$card" ] || printf '%s %s %s %s\n' "$at" "$workers" "$(printf %s "${HC_TERMINAL_ID:-worker}" | tr -d '[:space:]')" "$card" >> "$dir/.done"
if [ -n "$card" ]; then # its row shows 100%
  all=$(sed -n "s/^[0-9]* ${HC_TERMINAL_ID:-none} [0-9]* //p" "$dir/.progress" 2> /dev/null | tail -n 1)
  sh "$dir/progress.sh" "${all:-1}" "${all:-1}" 2> /dev/null
fi
if sh "$dir/tell.sh" "$(cat "$dir/.coordinator" 2> /dev/null)" "Run sh unread.sh: a message is waiting." > /dev/null 2>&1; then
  echo "The coordinator has it."
else
  echo "The coordinator is not free. Your report is kept for it."
fi
