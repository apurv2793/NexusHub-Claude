#!/usr/bin/env bash
# Builds two Desktop icons (owner, 7 Dec 2026): "NexusHub-Claude PROD" (live app, :3200) and "NexusHub-Claude TEST"
# (SIT copy, :2200). Each starts its server if it is down, then opens it in a Google Chrome tab.
#   bash scripts/launchers/install.sh
# They are AppleScript applets (native arm64): a plain script-as-app runs under Rosetta, where git/xcrun fail.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"
# The SIT worktree is shared, so point TEST at the main checkout rather than a throwaway worktree.
MAIN="$(git -C "$REPO" worktree list --porcelain | sed -n '1s/^worktree //p')"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
for n in PROD TEST; do
  case $n in PROD) color='#1f8a4c';; TEST) color='#d9822b';; esac
  python3 - "$n" "$color" "$TMP/icon.png" <<'PY'
import sys
from PIL import Image, ImageDraw, ImageFont
label, color, out = sys.argv[1:]
im = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rounded_rectangle((64, 64, 960, 960), radius=200, fill=color)
f = lambda s: ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", s)
d.text((512, 400), "NexusHub", font=f(140), fill="white", anchor="mm")
d.text((512, 640), label, font=f(240), fill="white", anchor="mm")
im.save(out)
PY
  rm -rf "$TMP/i.iconset"; mkdir "$TMP/i.iconset"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$TMP/icon.png" --out "$TMP/i.iconset/icon_${s}x${s}.png" >/dev/null
    sips -z $((s*2)) $((s*2)) "$TMP/icon.png" --out "$TMP/i.iconset/icon_${s}x${s}@2x.png" >/dev/null
  done
  A="$HOME/Desktop/NexusHub-Claude $n.app"; rm -rf "$A"
  osacompile -o "$A" -e 'do shell script "/bin/bash " & quoted form of POSIX path of (path to resource "launch.sh")'
  iconutil -c icns "$TMP/i.iconset" -o "$A/Contents/Resources/applet.icns"
  sed "s|__REPO__|$MAIN|g" "$HERE/$(echo $n | tr A-Z a-z).sh" > "$A/Contents/Resources/launch.sh"
  codesign --force --deep -s - "$A" 2>/dev/null   # editing Resources breaks osacompile's signature; unsigned won't open
  touch "$A"; echo "made $A"
done
