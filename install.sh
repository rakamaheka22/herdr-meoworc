#!/bin/sh
# Copies the Meoworc layout into the Herdr app's folder, or removes it.
#   sh install.sh [--uninstall]
# A copy from when it was called modern-bento gives way; what it kept moves along.
# HERDR_APP_HOME picks another folder than ~/.config/herdr-app.
set -eu

fail() { printf '%s\n' "$*" >&2; exit 1; }

src=$(cd "$(dirname "$0")" && pwd)
home=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
# Git for Windows: a Windows path such as C:\Users\... works as C:/Users/... everywhere below.
if command -v cygpath > /dev/null 2>&1; then home=$(cygpath -m "$home"); fi
name=meoworc
mod=$home/mods/$name
screen=$home/mods/$name-screen # the preview's pictures
layout=$home/layouts/$name
marker=.installed-by-$name

case ${1:-} in '' | --uninstall) ;; *) fail "Unknown option: $1. Use: sh install.sh [--uninstall]" ;; esac
[ -d "$home/layouts" ] && [ -d "$home/mods" ] || fail "No Herdr app folder at $home. Open Herdr once, then try again."

# Check everything before changing anything.
exists() { [ -e "$1" ] || [ -L "$1" ]; }
ours=no
if [ ! -L "$mod" ] && [ -f "$mod/$marker" ]; then ours=yes; fi

if [ "${1:-}" = --uninstall ]; then
  [ $ours = yes ] || fail "Nothing removed: $mod was not installed by this script."
  # Herdr keeps the last good copy of a layout that vanishes, and would be stuck on it.
  if grep -Eq "\"layout\"[[:space:]]*:[[:space:]]*\"$name\"" "$home/shared.json" 2>/dev/null; then
    fail "Nothing removed: Meoworc is showing. Switch to another layout first: herdr-app do layout.switch '{\"name\":\"main\"}'"
  fi
  rm -f "$layout.json" "$layout.svg" "$home/layouts/.state/$name.json"
  [ ! -f "$mod/preview.sh" ] || sh "$mod/preview.sh" quit "$home/data/$name/browser" || true
  if [ ! -L "$screen" ] && [ -f "$screen/$marker" ]; then rm -rf "$screen"; fi
  rm -rf "$mod" "$home/data/$name"
  # The keys live beside the person's config. Only another app home than the default leaves them alone.
  config=${XDG_CONFIG_HOME:-"$HOME/.config"}
  default_home=$HOME/.config/herdr-app
  if command -v cygpath > /dev/null 2>&1; then config=$(cygpath -m "$config"); default_home=$(cygpath -m "$default_home"); fi
  keys=$config/$name
  words=""
  if [ "$home" != "$default_home" ]; then
    for f in jira.json slack.json jira.draft.json slack.draft.json; do
      if [ -e "$keys/$f" ] || [ -L "$keys/$f" ]; then
        words="Left your saved Jira and Slack keys at $keys. Remove them there when you want them gone."
        break
      fi
    done
  else
    saved=no
    for f in jira.json slack.json jira.draft.json slack.draft.json; do
      if [ -e "$keys/$f" ] || [ -L "$keys/$f" ]; then rm -f "$keys/$f"; saved=yes; fi
    done
    if [ $saved = yes ]; then
      if rmdir "$keys" 2>/dev/null; then words="Removed the saved Jira and Slack keys."
      else words="Removed the saved Jira and Slack keys. Other files stay in $keys."; fi
    fi
  fi
  echo "Removed Meoworc and its saved Statistics numbers. Herdr's shared.json still holds its daily totals (numbers only)
and where the coordinator's folder is. That folder and its notes were left as they are.
Sounds chosen in Appearance stay in $home/sounds, since settings.json still names them.
Worker photos chosen in Appearance went with the app's data folder; the shipped ten stay."
  [ -z "$words" ] || printf '%s\n' "$words"
  exit 0
fi

if [ $ours = no ]; then
  for f in "$mod" "$layout.json" "$layout.svg"; do
    if exists "$f"; then fail "Nothing changed: $f already exists and was not installed by this script."; fi
  done
fi
if exists "$screen" && { [ -L "$screen" ] || [ ! -f "$screen/$marker" ]; }; then
  fail "Nothing changed: $screen already exists and was not installed by this script."
fi
for f in "mods/$name/main.js" "mods/$name-screen/main.js" "mods/$name/mod.json" "layouts/$name.json" "layouts/$name.svg"; do
  [ -f "$src/$f" ] || fail "Nothing changed: $src/$f is missing."
done

# Herdr reloads as files change: move the whole mod into place, then the layout that uses it.
new=$home/.$name.new.$$
trap 'rm -rf "$new" "$new.screen"' EXIT
cp -R "$src/mods/$name-screen" "$new.screen"
: > "$new.screen/$marker"
rm -rf "$screen"
mv "$new.screen" "$screen"
cp -R "$src/mods/$name" "$new"
: > "$new/$marker"
rm -rf "$mod"
mv "$new" "$mod"
cp "$src/layouts/$name.svg" "$layout.svg"
cp "$src/layouts/$name.json" "$layout.json"

# The old name. Its layout may only go when it is not showing: Herdr would be stuck on its last copy.
was=modern-bento left=
if [ ! -L "$home/mods/$was" ] && [ -f "$home/mods/$was/.installed-by-$was" ]; then
  [ ! -d "$home/data/$was/browser" ] || sh "$mod/preview.sh" quit "$home/data/$was/browser" > /dev/null 2>&1 || true
  if [ -d "$home/data/$was" ] && ! exists "$home/data/$name"; then mv "$home/data/$was" "$home/data/$name"; fi
  if [ -f "$home/$was-prices.json" ] && ! exists "$home/$name-prices.json"; then mv "$home/$was-prices.json" "$home/$name-prices.json"; fi
  if grep -Eq "\"layout\"[[:space:]]*:[[:space:]]*\"$was\"" "$home/shared.json" 2>/dev/null; then
    left="The layout under its old name, $was, is still showing. Show the new one, then run this again to remove the old."
  else
    rm -f "$home/layouts/$was.json" "$home/layouts/$was.svg" "$home/layouts/.state/$was.json"
    if [ ! -L "$home/mods/$was-screen" ] && [ -f "$home/mods/$was-screen/.installed-by-$was" ]; then rm -rf "$home/mods/$was-screen"; fi
    rm -rf "$home/mods/$was" "$home/data/$was"
  fi
fi

cat <<TEXT
Installed Meoworc. Your current layout has not changed.
  Show it:   herdr-app do layout.switch '{"name":"$name"}'
  Go back:   herdr-app do layout.switch '{"name":"main"}'
  Next one:  cmd-shift-l on macOS, ctrl-shift-l elsewhere
  In trouble: ctrl-alt-shift-escape returns to Herdr's own layout
TEXT
[ -z "$left" ] || printf '%s\n' "$left"
