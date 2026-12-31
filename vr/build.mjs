import { build } from 'esbuild';
await build({ entryPoints: { app: 'src/main.ts', listen: 'src/listen.ts' }, bundle: true, platform: 'node', format: 'esm', target: 'node22', outdir: process.env.OUT ?? 'dist', outExtension: { '.js': '.mjs' }, sourcemap: true,
  external: ['webgpu', 'node-web-audio-api', '@napi-rs/canvas', '*.node'], absWorkingDir: import.meta.dirname, logLevel: 'warning' });
