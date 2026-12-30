import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  loadConfig,
  readJson,
  repoRoot,
  unlistedPackages,
} from '../checks/config.mjs';

const ENTRY_FIELDS = [
  'main',
  'module',
  'types',
  'typings',
  'react-native',
  'source',
  'browser',
  'bin',
  'exports',
];

function hasEntryPoints(dir) {
  const manifest = readJson(path.join(dir, 'package.json'));
  if (ENTRY_FIELDS.some((field) => manifest[field] != null)) return true;
  return fs.existsSync(path.join(dir, 'src'));
}

test('the registry lists every package under packages/', () => {
  assert.deepEqual(unlistedPackages(loadConfig()), []);
});

test('unlistedPackages returns a package absent from the registry', () => {
  const packagesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-registry-'));
  try {
    fs.mkdirSync(path.join(packagesDir, 'known'));
    fs.writeFileSync(
      path.join(packagesDir, 'known', 'package.json'),
      JSON.stringify({ name: '@stripe/react-native-known' })
    );
    fs.mkdirSync(path.join(packagesDir, 'ignored'));
    fs.writeFileSync(
      path.join(packagesDir, 'ignored', 'package.json'),
      JSON.stringify({ name: '@stripe/react-native-ignored' })
    );
    fs.mkdirSync(path.join(packagesDir, 'extra'));
    fs.writeFileSync(
      path.join(packagesDir, 'extra', 'package.json'),
      JSON.stringify({ name: '@stripe/react-native-extra' })
    );
    assert.deepEqual(
      unlistedPackages(
        {
          packages: [{ name: '@stripe/react-native-known' }],
          notGated: { '@stripe/react-native-ignored': 'fixture' },
        },
        packagesDir
      ),
      ['@stripe/react-native-extra']
    );
  } finally {
    fs.rmSync(packagesDir, { recursive: true, force: true });
  }
});

test('loadConfig rejects a bad status and a missing dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-config-'));
  const file = path.join(dir, 'packages.json');
  try {
    fs.writeFileSync(
      file,
      JSON.stringify({
        packages: { '@x/y': { status: 'nope', dir: 'packages/y' } },
      })
    );
    assert.throws(
      () => loadConfig(file),
      /@x\/y: "status" must be one of shell, ready/
    );
    fs.writeFileSync(
      file,
      JSON.stringify({ packages: { '@x/y': { status: 'ready' } } })
    );
    assert.throws(() => loadConfig(file), /@x\/y: "dir" is required/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('registry status matches whether each package has entry points', () => {
  const { packages, notGated } = loadConfig();
  assert.equal(
    notGated['@stripe/bridge-contracts'],
    'Shared test fixtures; never published.'
  );
  for (const pkg of packages) {
    const dir = path.join(repoRoot, pkg.dir);
    const expected = hasEntryPoints(dir) ? 'ready' : 'shell';
    assert.equal(
      pkg.status,
      expected,
      `${pkg.name} is "${pkg.status}" but entry points say "${expected}"`
    );
  }
});
