#!/bin/sh
# tell.sh <terminal> [text]: messages an agent; without text it reads it from standard input.
# tell.sh <terminal> --file <path>: reads the text from a file instead (PowerShell has no heredoc or <).
# Types nothing when no agent runs there, because a shell would run the text as a command.
case ${1:-} in '' | *[!A-Za-z0-9/._-]* | -*) echo "Not sent: that is not a terminal's address." >&2; exit 2 ;; esac
if [ "${2:-}" = --file ]; then
  [ $# -eq 3 ] || { echo "Use: tell.sh <terminal> --file <path>" >&2; exit 2; }
  [ -f "$3" ] || { echo "Not sent: there is no file at $3." >&2; exit 2; }
  text=$(cat "$3")
elif [ $# -ge 2 ]; then text=$2; elif [ -t 0 ]; then text=; else text=$(cat); fi
[ -n "$(printf %s "$text" | tr -d '[:space:]')" ] || { echo "Not sent: the message is empty." >&2; exit 2; }

# An agent that finished, and that nobody looked at yet, is "done". --if does not know that status.
finished() { hc get "$1" --json 2> /dev/null | grep -Eq '"status": *\{"app": *"[^"]*", *"state": *"done"'; }

# Git Bash rewrites arguments that start with / for programs outside it; a message such as /compact must arrive as it is.
hc() { MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' command hc "$@"; }

# Only exit code 10 (another status) means that nothing was typed and another way may be tried.
hc send --if idle "$1" -- "$text" > /dev/null 2>&1; code=$?
[ $code -ne 10 ] || { hc send --if working "$1" -- "$text" > /dev/null 2>&1; code=$?; }
if [ $code -eq 10 ] && finished "$1"; then hc send -- "$1" "$text" > /dev/null 2>&1; code=$?; fi
case $code in
0) echo "Sent to $1." ;;
3 | 9 | 10 | 11) echo "Not sent: no agent is ready at $1. It ended, or it waits for the person." >&2; exit 1 ;;
*) echo "Not sure: the message may have arrived at $1. Read its screen before you send it again." >&2; exit 3 ;;
esac
