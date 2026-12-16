#!/usr/bin/env bash
# Rebuilds public/fonts/*.woff2 from the Google Fonts sources (OFL).
# Needs Python 3: makes a throw-away venv with fonttools + brotli.
#   bash brand/subset-fonts.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="$here/../public/fonts"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
python3 -m venv "$work/venv" && "$work/venv/bin/pip" -q install fonttools brotli
curl -sSLf -o "$work/Literata.ttf" "https://github.com/google/fonts/raw/main/ofl/literata/Literata%5Bopsz,wght%5D.ttf"
curl -sSLf -o "$work/Golos.ttf"    "https://github.com/google/fonts/raw/main/ofl/golostext/GolosText%5Bwght%5D.ttf"

# Basic Latin, Latin-1, Cyrillic (ru, uk incl. Ґґ), typographic punctuation, ₽ ₴ € № ™ arrows, minus.
U="U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+0400-045F,U+0490-0491,U+2010-2027,U+2030-203A,U+2044,U+20AC,U+20BD,U+20B4,U+2116,U+2122,U+2190-2193,U+2212"
fv="$work/venv/bin"
# Keep only the axis ranges the styles use: weight 400–700, optical size 12–48 (Literata).
"$fv/fonttools" varLib.instancer "$work/Literata.ttf" wght=400:700 opsz=12:48 -q -o "$work/Literata-lim.ttf"
"$fv/fonttools" varLib.instancer "$work/Golos.ttf" wght=400:700 -q -o "$work/Golos-lim.ttf"
"$fv/pyftsubset" "$work/Literata-lim.ttf" --unicodes="$U" --flavor=woff2 --no-hinting --output-file="$out/literata.woff2"
"$fv/pyftsubset" "$work/Golos-lim.ttf"    --unicodes="$U" --flavor=woff2 --no-hinting --output-file="$out/golos-text.woff2"
ls -l "$out"/*.woff2
