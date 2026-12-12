#!/bin/sh
# From the project root: tools/blender/quarry/rebuild.sh [--clay | --studio | --source]
set -eu
cd "$(dirname "$0")/../../.."
python3 tools/blender/quarry/lettering.py
"${BLENDER:-blender}" --background --factory-startup --python-exit-code 1 \
    --python tools/blender/quarry/build.py -- "$@"
