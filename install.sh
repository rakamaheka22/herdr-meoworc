#!/bin/sh
# Copies the Modern Bento layout into the Herdr app's folder, or removes it.
#   sh install.sh [--uninstall]
# HERDR_APP_HOME picks another folder than ~/.config/herdr-app.
set -eu

fail() { printf '%s\n' "$*" >&2; exit 1; }

src=$(cd "$(dirname "$0")" && pwd)
home=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
name=modern-bento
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
    fail "Nothing removed: Modern Bento is showing. Switch to another layout first: herdr-app do layout.switch '{\"name\":\"main\"}'"
  fi
  rm -f "$layout.json" "$layout.svg" "$home/layouts/.state/$name.json"
  [ ! -f "$mod/preview.sh" ] || sh "$mod/preview.sh" quit "$home/data/$name/browser" || true
  if [ ! -L "$screen" ] && [ -f "$screen/$marker" ]; then rm -rf "$screen"; fi
  rm -rf "$mod" "$home/data/$name"
  echo "Removed Modern Bento and its saved Statistics numbers. Herdr's shared.json still holds its daily totals (numbers only)
and where the coordinator's folder is. That folder and its notes were left as they are."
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

cat <<TEXT
Installed Modern Bento. Your current layout has not changed.
  Show it:   herdr-app do layout.switch '{"name":"$name"}'
  Go back:   herdr-app do layout.switch '{"name":"main"}'
  Next one:  cmd-shift-l on macOS, ctrl-shift-l elsewhere
  In trouble: ctrl-alt-shift-escape returns to Herdr's own layout
TEXT
