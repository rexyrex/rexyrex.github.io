#!/bin/sh
# Makes everything in /assets/island/props from the CC0 scans of Poly Haven listed in the scripts,
# and the film of the camp fire, which is worked out from nothing (flame.py: three to four minutes).
#   ./make.sh <folder of scans> <scratch folder>      (PY: a Python with numpy and Pillow, BLENDER: Blender 4 or later)
set -e
here=$(cd "$(dirname "$0")" && pwd); ph=$1; bake=$2; out="$here/../../../../assets/island/props"
PY=${PY:-python3}; BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
mkdir -p "$bake" "$out"
for s in moss models; do "$BLENDER" --background --factory-startup --disable-autoexec --python "$here/$s.py" -- "$ph" "$bake"; done
"$BLENDER" --background --factory-startup --disable-autoexec --python "$here/flame.py" -- "$bake"
"$PY" -I "$here/tiles.py" "$ph" "$bake" "$out"
"$PY" -I "$here/pack.py" "$ph" "$bake" "$out"
"$PY" -I "$here/flame_sheet.py" "$bake" "$out"
