#!/bin/bash
# The train's processor time, on a graphics device that draws nothing (so without the card, or the queue): null.sh song.mp3 [more flags]
cd "$(dirname "$0")"; rm -rf dist-train-null/prof
npx esbuild src/train-try.ts src/listen.ts --bundle --platform=node --format=esm --target=node22 --outdir=dist-train-null --out-extension:.js=.mjs --sourcemap --external:webgpu --external:node-web-audio-api --external:@napi-rs/canvas '--external:*.node' --log-level=error
timeout 110 node --cpu-prof --cpu-prof-dir=dist-train-null/prof --max-semi-space-size=2 dist-train-null/train-try.mjs "$1" --null --count ${BENCH---bench --quick} --size 1600 "${@:2}" 2>&1 | cut -c1-1500 | tail -50
