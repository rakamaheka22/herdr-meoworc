#!/bin/sh
# tell.sh <terminal> <text>: messages an agent. Types nothing when no agent runs there,
# because a shell would run the text as a command.
case ${1:-} in '' | *[!A-Za-z0-9/._-]* | -*) echo "Not sent: that is not a terminal's address." >&2; exit 2 ;; esac
[ -n "$(printf %s "${2:-}" | tr -d '[:space:]')" ] || { echo "Not sent: the message is empty." >&2; exit 2; }
# An agent that finished, and that nobody looked at yet, is "done". --if does not know that status.
finished() { hc get "$1" --json 2> /dev/null | grep -Eq '"status": *\{"app": *"[^"]*", *"state": *"done"'; }
hc send --if idle "$1" "$2" > /dev/null 2>&1 || hc send --if working "$1" "$2" > /dev/null 2>&1 ||
  { finished "$1" && hc send "$1" "$2" > /dev/null 2>&1; } || {
  echo "Not sent: no agent is ready at $1. It ended, or it waits for the person." >&2
  exit 1
}
echo "Sent to $1."
