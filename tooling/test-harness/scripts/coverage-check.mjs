#!/usr/bin/env node
// Reads a coverage report and enforces the floors in coverage-floors.json.
// It does not run tests.
//
//   node scripts/coverage-check.mjs --layer=jest|ios|android
//   node scripts/coverage-check.mjs --layer=<layer> --update
//   node scripts/coverage-check.mjs --layer=<layer> --base <ref>
//   node scripts/coverage-check.mjs --layer=jest --package=<name>
//   node scripts/coverage-check.mjs --layer=ios --xcresult <path>
//
// COVERAGE_FLOORS_BASE sets --base. Floors only move up.
import { pathToFileURL } from 'node:url';
import { runCoverageChecks } from './jest-coverage-lib.mjs';

function layerOf(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--layer') return argv[i + 1] ?? '';
    if (argv[i].startsWith('--layer=')) return argv[i].slice('--layer='.length);
  }
  return '';
}

function main(argv) {
  try {
    const failures = runCoverageChecks(argv);
    if (failures.length > 0) {
      console.error(`\n[coverage] FAILED:\n  - ${failures.join('\n  - ')}`);
      process.exitCode = 1;
      return;
    }
    const layer = layerOf(argv);
    const verdict =
      layer === 'ios' || layer === 'android'
        ? `${layer} meets its floors`
        : 'all packages meet their floors';
    console.log(`\n[coverage] ${verdict}`);
  } catch (error) {
    console.error(`[coverage] ${error.message}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2));
}
