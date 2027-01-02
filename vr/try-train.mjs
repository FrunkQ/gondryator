// Builds the train's testers into dist-train/ and runs one: node try-train.mjs [song.mp3] --shots 30,90 (src/train-try.ts),
// or node try-train.mjs --eyes [song.mp3] (src/train-eyes.ts, which needs no graphics card).
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
// (A job already waiting in line for the card can be told what to do when its turn comes: dist-train/job.json.)
const job = process.argv.includes('--noother') && existsSync(new URL('dist-train/job.json', import.meta.url)) ? JSON.parse(readFileSync(new URL('dist-train/job.json', import.meta.url), 'utf8')) : process.argv.slice(3);
await build({ entryPoints: { try: 'src/train-try.ts', eyes: 'src/train-eyes.ts', listen: 'src/listen.ts' }, bundle: true, platform: 'node', format: 'esm', target: 'node22', outdir: 'dist-train', outExtension: { '.js': '.mjs' }, sourcemap: true,
  external: ['webgpu', 'node-web-audio-api', '@napi-rs/canvas', '*.node'], absWorkingDir: import.meta.dirname, logLevel: 'warning' });
process.exit(spawnSync(process.execPath, ['--enable-source-maps', '--max-semi-space-size=2', `dist-train/${process.argv.includes('--eyes') ? 'eyes' : 'try'}.mjs`, process.argv[2], ...job], { cwd: import.meta.dirname, stdio: 'inherit' }).status ?? 1);
