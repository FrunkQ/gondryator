// The download for other people: everything the headset app needs, Node included, in one zip. Build first (README.md), then:
//   node pack.mjs 0.1       release/Minterator-VR-0.1.zip, and the folder it was made from
// Only what is listed here goes in, so no songs, logs or settings of yours can. It stops if it finds your name in any of it.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { basename, join } from 'node:path';

const here = import.meta.dirname, version = process.argv[2] ?? '0.0', name = `Minterator-VR-${version}`;
const out = join(here, 'release', 'Minterator-VR'), zip = join(here, 'release', `${name}.zip`), mods = join(here, 'node_modules');
rmSync(out, { recursive: true, force: true }); rmSync(zip, { force: true });
const put = (from, to) => { const t = join(out, to); mkdirSync(join(t, '..'), { recursive: true }); cpSync(from, t, { recursive: true }); };

put(process.execPath, 'node.exe');
put(join(here, 'Minterator-VR.cmd'), 'Minterator-VR.cmd');
put(join(here, 'TRY-IT.md'), 'READ ME FIRST.txt');
for (const f of ['app.mjs', 'listen.mjs']) put(join(here, 'dist', f), `dist/${f}`);
put(join(here, 'native/gondryator-xr.node'), 'native/gondryator-xr.node');

// The three packages that aren't inside app.mjs, and what they ask for, each with only its Windows part.
const other = /darwin|linux|arm64|arm-gnu|\.map$|\.d\.ts$|d3dcompiler_47\.dll$/; // (Windows has its own d3dcompiler)
const add = pkg => {
  const from = join(mods, pkg), to = join(out, 'node_modules', pkg);
  if (existsSync(to)) return;
  cpSync(from, to, { recursive: true, filter: f => !other.test(f.slice(from.length)) && !/[\\/]build([\\/]|$)/.test(f.slice(from.length)) });
  const p = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8'));
  for (const d of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) if (existsSync(join(mods, d))) add(d);
};
['webgpu', 'node-web-audio-api', '@napi-rs/canvas'].forEach(add);

// Everyone's licences: three.js and MaterialX (inside app.mjs), Node, and the Rust parts of native/. The packages carry their own.
put(join(here, '../licenses'), 'licenses'); put(join(here, '../LICENSE'), 'licenses/Gondryator-Unlicense.txt'); put(join(here, '../THIRD_PARTY_NOTICES.md'), 'licenses/THIRD_PARTY_NOTICES.md');
const node = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
if (!node.ok) throw new Error(`Node's licence: ${node.status}`);
writeFileSync(join(out, 'licenses/Node.js.txt'), await node.text());
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', join(here, 'native/Cargo.toml')], { maxBuffer: 1e9 }));
let rust = 'The Rust libraries built into native/gondryator-xr.node, with their licences.\n';
for (const p of meta.packages.filter(p => p.source)) {
  const dir = join(p.manifest_path, '..'), files = readdirSync(dir).filter(f => /^(licen[cs]e|copying|notice)/i.test(f) && statSync(join(dir, f)).isFile());
  rust += `\n${'='.repeat(80)}\n${p.name} ${p.version}: ${p.license}${p.repository ? ` (${p.repository})` : ''}\n`;
  for (const f of files) rust += `\n--- ${f}\n${readFileSync(join(dir, f), 'utf8')}\n`;
}
writeFileSync(join(out, 'licenses/Rust libraries.txt'), rust);

// Nothing of the maker's may go along.
const mine = [userInfo().username, homedir(), homedir().replaceAll('\\', '/')].map(x => x.toLowerCase());
const look = d => readdirSync(d, { withFileTypes: true }).forEach(e => {
  const f = join(d, e.name);
  if (e.isDirectory()) return look(f);
  if (/\.(mp3|flac|m4a|ogg|opus|wav|log|map|pdb)$|^(eyes|ride|detail|music)\.json$/i.test(e.name)) throw new Error(`${f} should not be in the download`);
  const b = readFileSync(f).toString('latin1').toLowerCase(), wide = b.replaceAll('\0', '');
  for (const m of mine) if (b.includes(m) || wide.includes(m)) throw new Error(`${f} has your name in it`);
});
look(out);

execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-c', '-f', zip, '-C', join(here, 'release'), basename(out)]);
console.log(`${zip}: ${(statSync(zip).size / 1e6).toFixed(0)} MB`);
