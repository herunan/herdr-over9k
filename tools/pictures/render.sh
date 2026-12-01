#!/bin/sh
# Redraws Over9k's pictures from pictures.html (made-up projects, drawn in
# HTML): the layout's, each mod's preview.png, and over9k/previews' extras.
# Needs Google Chrome (or CHROME=path) and Herdr's icons (~/.config/herdr-app/icons).
#   sh tools/pictures/render.sh            every picture
#   sh tools/pictures/render.sh hero todo  just those
# Each scene is 1200x750 at 2x (2400x1500). Then run tools/build-mods.py.
set -e
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd)
chrome=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
herdr_icons=${HERDR_ICONS:-"$HOME/.config/herdr-app/icons"}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/i"
# The icons the page draws: Herdr's agent logos, and Over9k's own.
for f in claude codex pi gemini shell; do cp "$herdr_icons/$f.svg" "$work/i/"; done
# The chat's and Extensions' icons, and Herdr's pane bar and Changes icons
# (Over9k's own, copied after, win where names clash).
cp "$root"/over9k/mods/over9k-chat/icons/*.svg "$root"/over9k/mods/over9k-extensions/*.svg "$work/i/" 2>/dev/null || true
herdr_mods=$(dirname "$herdr_icons")/mods
for f in pane/split-right pane/split-down pane/zoom pane/close changes/changes files/file; do cp "$herdr_mods/$f.svg" "$work/i/" 2>/dev/null || true; done
cp "$root"/over9k/mods/over9k-options/icons/*.svg "$root"/over9k/mods/over9k-footer/*.svg \
   "$root"/over9k/mods/over9k/*.svg "$root"/over9k/mods/over9k-todos/*.svg \
   "$root"/over9k/mods/over9k-prompts/timeline.svg "$root"/over9k/mods/over9k-preview/icons/*.svg "$work/i/" 2>/dev/null || true
cp "$here/pictures.html" "$work/"
dest() {
  case $1 in
    hero) echo over9k/preview.png ;;
    updates) echo over9k/previews/updates-options.png ;;
    yours) echo over9k/previews/make-it-yours.png ;;
    chat) echo over9k/previews/chat-view.png ;;
    *) echo "over9k-$1/preview.png" ;;
  esac
}
scenes=${*:-"hero sidebar chat launcher todo timeline extensions usage switcher preview updates yours"}
for s in $scenes; do
  "$chrome" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --user-data-dir="$work/profile" --window-size=1200,750 --force-device-scale-factor=2 \
    --virtual-time-budget=6000 --screenshot="$root/$(dest "$s")" "file://$work/pictures.html#$s" >/dev/null 2>&1
  echo "$(dest "$s")"
done
