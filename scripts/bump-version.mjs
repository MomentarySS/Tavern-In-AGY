#!/usr/bin/env node
// Bumps the 5 synchronized version declarations (LOCAL_CHANGES.md §1) in one shot.
// Usage: node scripts/bump-version.mjs <new-version>

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const write = (p, s) => fs.writeFileSync(path.join(root, p), s, 'utf8');

function fail(msg) {
  console.error(`[bump-version] ${msg}`);
  process.exit(1);
}

const newVersion = process.argv[2];
if (!newVersion || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(newVersion)) {
  fail(`usage: node scripts/bump-version.mjs <new-version>  (e.g. 0.11.0-local.2)`);
}

const currentVersion = JSON.parse(read('package.json')).version;
if (newVersion === currentVersion) {
  console.log(`[bump-version] already at ${newVersion}; nothing to do.`);
  process.exit(0);
}

const edits = [];

const pkg = JSON.parse(read('package.json'));
pkg.version = newVersion;
write('package.json', JSON.stringify(pkg, null, 2) + '\n');
edits.push('package.json');

const lockPath = 'package-lock.json';
const lockRaw = read(lockPath);
const lock = JSON.parse(lockRaw);
lock.version = newVersion;
if (lock.packages?.['']) lock.packages[''].version = newVersion;
write(lockPath, JSON.stringify(lock, null, 2) + '\n');
edits.push('package-lock.json');

const pluginRaw = read('plugin/plugin.json');
const pluginNext = pluginRaw.replace(
  /("version"\s*:\s*)"[^"]*"/,
  `$1"${newVersion}"`
);
if (pluginNext === pluginRaw) fail('plugin/plugin.json: no "version" field found');
write('plugin/plugin.json', pluginNext);
edits.push('plugin/plugin.json');

const runtimeSrc = read('src/agy/mcp-server.ts');
const runtimeNext = runtimeSrc.replace(
  /(export const RUNTIME_VERSION\s*=\s*)'[^']*'/,
  `$1'${newVersion}'`
);
if (runtimeNext === runtimeSrc) fail('src/agy/mcp-server.ts: RUNTIME_VERSION not found');
write('src/agy/mcp-server.ts', runtimeNext);
edits.push('src/agy/mcp-server.ts');

const uiSrc = read('src/ui/App.tsx');
const uiNext = uiSrc.replace(
  /(const UI_VERSION\s*=\s*)'[^']*'/,
  `$1'${newVersion}'`
);
if (uiNext === uiSrc) fail('src/ui/App.tsx: UI_VERSION not found');
write('src/ui/App.tsx', uiNext);
edits.push('src/ui/App.tsx');

// Read-back verification: every touched file must now carry the new version.
const verify = [
  ['package.json', JSON.parse(read('package.json')).version === newVersion],
  ['package-lock.json', JSON.parse(read('package-lock.json')).version === newVersion
    && JSON.parse(read('package-lock.json')).packages?.['']?.version === newVersion],
  ['plugin/plugin.json', read('plugin/plugin.json').includes(`"version": "${newVersion}"`)],
  ['src/agy/mcp-server.ts', read('src/agy/mcp-server.ts').includes(`'${newVersion}'`)],
  ['src/ui/App.tsx', read('src/ui/App.tsx').includes(`'${newVersion}'`)],
];
for (const [file, ok] of verify) {
  if (!ok) fail(`read-back verification failed for ${file}`);
}

console.log(`[bump-version] ${currentVersion} -> ${newVersion}`);
for (const f of edits) console.log(`  updated: ${f}`);
