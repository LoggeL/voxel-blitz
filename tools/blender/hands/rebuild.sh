#!/bin/sh
# Rebuild the first-person hands end to end: study + atlas bake + renders, then the runtime export.
#   tools/blender/hands/rebuild.sh [--fast]
set -e
cd "$(dirname "$0")/../../.."
BLENDER="${BLENDER:-blender}"
STUDY="${HANDS_STUDY:-docs/design/blender/hands}"
"$BLENDER" --background --factory-startup --python-exit-code 1 --python tools/blender/hands/build-hands.py -- "$@"
"$BLENDER" --background --factory-startup "$STUDY/hands.blend" --python-exit-code 1 --python tools/blender/hands/export-game-assets.py
