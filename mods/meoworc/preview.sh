#!/bin/sh
# The hidden browser of the preview. It has a profile of its own and listens on this computer only, on a port it picks.
#   preview.sh start <profile>        starts it unless it runs; prints its port. 3: there is no browser to start
#   preview.sh quit <profile>         ends it
#   preview.sh servers <folder>...    prints "port program" for what listens from inside these folders
# PREVIEW_BROWSER names another browser program. Adapted from Over9k (MIT, see LICENSE-over9k.txt).
set -u
what=${1:-}
[ $# -ge 2 ] || exit 2
shift

if [ "$what" = servers ]; then
  command -v lsof >/dev/null 2>&1 || exit 0
  lsof -nP -iTCP -sTCP:LISTEN -a -u "$(id -u)" -Fpcn 2>/dev/null |
    awk '/^p/{p=substr($0,2)} /^c/{c=substr($0,2)} /^n/{n=$0; sub(/.*:/,"",n); print p, n, c}' | sort -u |
    while read -r pid port program; do
      at=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
      for f in "$@"; do case "$at/" in "${f%/}"/*) echo "$port $program"; break ;; esac; done
    done | sort -n -u
  exit 0
fi

dir=$1
pid=$(cat "$dir/pid" 2>/dev/null)
case $pid in '' | *[!0-9]*) pid= ;; esac
# The number may belong to another program by now.
ours() { [ -n "$pid" ] && ps -p "$pid" -o command= 2>/dev/null | grep -F -q -- "--user-data-dir=$dir"; }
port() { sed -n '1s/^\([0-9][0-9]*\)$/\1/p' "$dir/DevToolsActivePort" 2>/dev/null; }
ask() { curl -s -m 1 "http://127.0.0.1:$(port)$1" 2>/dev/null; }
up() { ours && [ -n "$(port)" ] && ask /json/version | grep -q Browser; }
end() {
  ours || return 0
  kill "$pid" 2>/dev/null
  n=0
  while [ $n -lt 30 ] && ours; do sleep 0.1; n=$((n + 1)); done
}

case $what in
start)
  up && { port; exit 0; }
  bin=
  for b in "${PREVIEW_BROWSER:-}" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" /Applications/Chromium.app/Contents/MacOS/Chromium \
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
    google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge; do
    [ -n "$b" ] && bin=$(command -v "$b" 2>/dev/null) && break
  done
  [ -n "$bin" ] || exit 3
  end
  mkdir -p "$dir" && chmod 700 "$dir" || exit 1
  rm -f "$dir/DevToolsActivePort"
  nohup "$bin" --headless=new --remote-debugging-port=0 "--user-data-dir=$dir" --no-first-run --no-default-browser-check \
    --force-device-scale-factor=2 --mute-audio about:blank >/dev/null 2>&1 &
  pid=$!
  echo "$pid" > "$dir/pid"
  n=0
  while [ $n -lt 100 ]; do up && { port; exit 0; }; sleep 0.1; n=$((n + 1)); done
  exit 1
  ;;
quit) end; exit 0 ;;
*) exit 2 ;;
esac
