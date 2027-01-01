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

win=no
case $(uname -s 2>/dev/null) in MINGW* | MSYS* | CYGWIN*) win=yes ;; esac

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
sysdir=
if [ "$win" = yes ]; then
  # Windows' own programs, where Git's look-alikes on PATH cannot be found first.
  sysroot=$(cygpath -u "${SystemRoot:-C:/Windows}" 2>/dev/null || printf '%s' /c/Windows)
  sysdir=$sysroot/System32
fi
# Windows has no ps that reads a command line: ask Windows which process holds our profile folder.
win_pids() {
  quoted=$(printf %s "$dir" | sed "s/'/''/g")
  MSYS_NO_PATHCONV=1 "$sysdir/WindowsPowerShell/v1.0/powershell.exe" -NoProfile -Command \
    "Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -and \$_.CommandLine.Contains('--user-data-dir=$quoted') } | ForEach-Object { \$_.ProcessId }" 2>/dev/null | tr -d '\r'
}
# The number may belong to another program by now; only a process with our profile folder is ours.
ours() {
  if [ "$win" = yes ]; then [ -n "$(win_pids)" ]; return; fi
  [ -n "$pid" ] && ps -p "$pid" -o command= 2>/dev/null | grep -F -q -- "--user-data-dir=$dir"
}
port() { sed -n '1s/^\([0-9][0-9]*\)$/\1/p' "$dir/DevToolsActivePort" 2>/dev/null; }
ask() { curl -s -m 1 "http://127.0.0.1:$(port)$1" 2>/dev/null; }
# On Windows the port answers for the profile that wrote it, and ps cannot ask about it on every step of the start.
up() { [ -n "$(port)" ] && ask /json/version | grep -q Browser && { [ "$win" = yes ] || ours; }; }
end() {
  if [ "$win" = yes ]; then
    for p in $(win_pids); do MSYS_NO_PATHCONV=1 "$sysdir/taskkill.exe" /F /T /PID "$p" >/dev/null 2>&1 || true; done
    n=0
    while [ $n -lt 10 ] && ours; do sleep 0.3; n=$((n + 1)); done
    return 0
  fi
  ours || return 0
  kill "$pid" 2>/dev/null
  n=0
  while [ $n -lt 30 ] && ours; do sleep 0.1; n=$((n + 1)); done
}

case $what in
start)
  up && { port; exit 0; }
  bin=
  if [ "$win" = yes ]; then
    pf=$(cygpath -u "${PROGRAMFILES:-C:/Program Files}" 2>/dev/null || printf '%s' "C:/Program Files")
    pf86=$(cygpath -u "C:/Program Files (x86)" 2>/dev/null || printf '%s' "C:/Program Files (x86)")
    lad=$(cygpath -u "${LOCALAPPDATA:-$HOME/AppData/Local}" 2>/dev/null || printf '%s' "$HOME/AppData/Local")
    for b in "${PREVIEW_BROWSER:-}" \
      "$pf/Google/Chrome/Application/chrome.exe" "$pf86/Google/Chrome/Application/chrome.exe" "$lad/Google/Chrome/Application/chrome.exe" \
      "$pf86/Microsoft/Edge/Application/msedge.exe" "$pf/Microsoft/Edge/Application/msedge.exe" \
      "$lad/BraveSoftware/Brave-Browser/Application/brave.exe" "$pf/BraveSoftware/Brave-Browser/Application/brave.exe" \
      "$pf86/BraveSoftware/Brave-Browser/Application/brave.exe" \
      google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge; do
      [ -n "$b" ] && bin=$(command -v "$b" 2>/dev/null) && break
    done
  else
    for b in "${PREVIEW_BROWSER:-}" "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
      "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" /Applications/Chromium.app/Contents/MacOS/Chromium \
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
      google-chrome google-chrome-stable chromium chromium-browser brave-browser microsoft-edge; do
      [ -n "$b" ] && bin=$(command -v "$b" 2>/dev/null) && break
    done
  fi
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
