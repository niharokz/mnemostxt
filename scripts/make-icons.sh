#!/bin/sh

#
#       ███╗   ██╗██╗██╗  ██╗ █████╗ ██████╗ ███████╗
#       ████╗  ██║██║██║  ██║██╔══██╗██╔══██╗██╔════╝
#       ██╔██╗ ██║██║███████║███████║██████╔╝███████╗
#       ██║╚██╗██║██║██╔══██║██╔══██║██╔══██╗╚════██║
#       ██║ ╚████║██║██║  ██║██║  ██║██║  ██║███████║
#       ╚═╝  ╚═══╝╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝
#       DRAFTED BY [https://nih.ar] ON 07-11-2026
#       SOURCE [make-icons.sh] LAST MODIFIED ON 29-12-2026
#

# Regenerates every icon from assets/logo/*.svg (needs rsvg-convert and npm ci in frontend/).
# Light is the default logo, dark the other choice in Preferences.
set -eu
cd "$(dirname "$0")/.."
L=assets/logo
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
png() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }

for s in 192 512 1024; do png $L/mnemostxt.svg $s $L/mnemostxt-$s.png; done
png $L/mark.svg 256 $L/mark-256.png

# Web page, and the pictures the desktop app uses for its window and tray
cp $L/mnemostxt.svg frontend/public/icon.svg; cp $L/mnemostxt.svg server/web/icon.svg
cp $L/mnemostxt-192.png frontend/public/icon-192.png; cp $L/mnemostxt-512.png frontend/public/icon-512.png
png $L/mnemostxt.svg 256 frontend/public/logo-light.png
png $L/mnemostxt-dark.svg 256 frontend/public/logo-dark.png

# Desktop: only the files at the top, the Android ones are our own
(cd app && ../frontend/node_modules/.bin/tauri icon ../$L/mnemostxt-1024.png -o "$T")
find "$T" -maxdepth 1 -type f -exec cp {} app/icons/ \;
for s in 32 64 128 256; do png $L/mnemostxt-dark.svg $s app/icons/dark/${s}x$s.png; done

# Android: the foregrounds of both adaptive icons (their colours are in
# values/ic_launcher_background.xml), and the dark icon square and round
sed 's/rx="120"/rx="256"/' $L/mnemostxt-dark.svg > "$T/round.svg"
for d in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  D=app/icons/android/mipmap-${d%%:*}; big=${d##*:}; small=${d#*:}; small=${small%:*}
  png $L/android-foreground.svg "$big" "$D/ic_launcher_foreground.png"
  png $L/android-foreground-light.svg "$big" "$D/ic_launcher_foreground_white.png"
  png $L/mnemostxt-dark.svg "$small" "$D/ic_launcher.png"
  png "$T/round.svg" "$small" "$D/ic_launcher_round.png"
done
echo "✓ icons regenerated"
