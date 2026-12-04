#!/bin/sh
# Exporte les icônes et l'écran de démarrage de l'app (assets/) depuis une
# piste du logo, et met à jour la couleur de fond de l'icône adaptative
# Android dans app.json.
#
#   sh docs/logo/export.sh b    # piste B « Le casier » (celle de l'app)
#   sh docs/logo/export.sh a    # piste A « Le bras »
#   sh docs/logo/export.sh c    # piste C « La serrure »
#
# Prérequis : rsvg-convert (librsvg), magick (ImageMagick 7) et Node.
set -eu

case "${1:-b}" in
  a) dossier=a-bras; fond='#0F5560' ;;
  b) dossier=b-casier; fond='#EEF2F1' ;;
  c) dossier=c-serrure; fond='#1B2A2F' ;;
  *) echo "usage : sh docs/logo/export.sh [a|b|c]" >&2; exit 1 ;;
esac

racine=$(cd "$(dirname "$0")/../.." && pwd)
src="$racine/docs/logo/$dossier"
assets="$racine/assets"

# iOS : 1024 px, sans canal alpha (exigé par l'App Store).
rsvg-convert -w 1024 -h 1024 "$src/icon.svg" \
  | magick png:- -background "$fond" -alpha remove -alpha off \
      -define png:exclude-chunks=date,time "$assets/icon.png"
# Android : avant-plan et version monochrome, sur fond transparent.
rsvg-convert -w 1024 -h 1024 "$src/android-foreground.svg" -o "$assets/android-icon-foreground.png"
rsvg-convert -w 1024 -h 1024 "$src/android-monochrome.svg" -o "$assets/android-icon-monochrome.png"
# Écran de démarrage, thème clair et sombre, sur fond transparent ; les
# couleurs de fond sont celles de l'app, fixées dans app.json (plugin
# expo-splash-screen).
rsvg-convert -w 1024 -h 1024 "$src/splash.svg" -o "$assets/splash-icon.png"
rsvg-convert -w 1024 -h 1024 "$src/splash-dark.svg" -o "$assets/splash-icon-dark.png"

node -e '
const fs = require("fs");
const [file, color] = process.argv.slice(1);
const config = JSON.parse(fs.readFileSync(file, "utf8"));
config.expo.android.adaptiveIcon.backgroundColor = color;
fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
' "$racine/app.json" "$fond"

echo "Icônes de la piste ${1:-b} exportées (fond Android : $fond)."
