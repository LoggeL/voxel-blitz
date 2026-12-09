#!/bin/sh
# Rebuild the KRABER, CR-6 and ARCHER assets: marking masks, then one bake + export per gun.
#   tools/blender/titan-weapons/rebuild.sh [--fast] [--masters DIR]
set -e
cd "$(dirname "$0")/../../.."
BLENDER="${BLENDER:-blender}"
python3 tools/blender/titan-weapons/make-decals.py
for gun in kraber chargerifle archer; do
  "$BLENDER" --background --factory-startup --python-exit-code 1 \
    --python tools/blender/titan-weapons/build.py -- "$gun" "$@"
done
rm -rf tools/blender/titan-weapons/__pycache__
