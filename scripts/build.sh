#!/bin/sh
# Build the installed file: refresh densha.js's line data from lines.json, then media/_densha.js is dock.js (the
# shared edge dock) followed by densha.js, as they are (no bundler; see scripts/bundle.js).
set -e
cd "$(dirname "$0")/.."
node scripts/inline-lines.js
node scripts/bundle.js
echo "media/_densha.js ($(wc -c < media/_densha.js) bytes)"
