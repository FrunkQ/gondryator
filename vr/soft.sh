#!/bin/bash
# Small stills on Windows' software renderer, so without the graphics card or its queue: TAG=x soft.sh 30,60 [more flags]. (Useless for speed.)
cd "$(dirname "$0")"; at=$1; shift
[ -n "$NOBUILD" ] || { OUT=dist-soft node build.mjs && node -e "const f=require('fs'),p='dist-soft/app.mjs';let s=f.readFileSync(p,'utf8');const t=s.replace('\"adapter=\" + o.adapter','\"adapter=Microsoft Basic Render Driver\"').replace(/requestAdapter\(\{[^}]*\}\)/,'requestAdapter({})');if(t===s)throw 1;f.writeFileSync(p,t)"; }
node --max-semi-space-size=2 dist-soft/app.mjs --test --size "${SIZE:-640}" --shots "$at" "$@" 2>&1 | cut -c1-900
