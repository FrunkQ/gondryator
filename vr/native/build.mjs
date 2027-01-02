// Build the native part, without the paths of this PC (and so your name) written into it.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const here = import.meta.dirname, flags = [[process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'cargo'], [here, 'native']].map(([a, b]) => `--remap-path-prefix=${a}=${b}`);
execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', join(here, 'Cargo.toml')], { stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') } });
copyFileSync(join(here, 'target/release/gondryator_xr.dll'), join(here, 'gondryator-xr.node'));
