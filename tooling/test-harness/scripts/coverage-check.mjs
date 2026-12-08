#!/usr/bin/env node
//
//   node scripts/coverage-check.mjs --layer jest
//   node scripts/coverage-check.mjs --layer android
//   node scripts/coverage-check.mjs --layer ios --xcresult <path>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);

function arg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

const layer = arg('--layer');
let ok = false;
if (layer === 'jest') {
  const root = path.join(repoRoot, 'coverage', 'jest');
  ok =
    fs.existsSync(root) &&
    fs.readdirSync(root, { recursive: true }).some((name) => {
      return String(name).endsWith('coverage-summary.json');
    });
} else if (layer === 'android') {
  const root = path.join(repoRoot, 'coverage', 'android');
  ok =
    fs.existsSync(root) &&
    fs.readdirSync(root).some((name) => name.endsWith('.xml'));
} else if (layer === 'ios') {
  const xcresult = arg('--xcresult');
  ok = Boolean(xcresult) && fs.existsSync(xcresult);
} else {
  console.error(`[coverage] unknown layer ${layer ?? '(missing)'}`);
  process.exit(1);
}

if (!ok) {
  console.error(`[coverage] ${layer} report is missing`);
  process.exit(1);
}
console.log(`[coverage] ${layer} report present`);
