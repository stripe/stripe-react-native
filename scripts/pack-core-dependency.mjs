import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pkgPath = path.join(root, 'package.json');
const backup = path.join(os.tmpdir(), 'stripe-rn-package-json-prepack.json');
const coreName = '@stripe/react-native-core';

if (process.argv.includes('--restore')) {
  if (fs.existsSync(backup)) {
    fs.copyFileSync(backup, pkgPath);
    fs.rmSync(backup);
  }
  process.exit(0);
}

const original = fs.readFileSync(pkgPath);
const pkg = JSON.parse(original);
const range = pkg.dependencies?.[coreName];
if (typeof range !== 'string' || range.startsWith('file:')) {
  process.exit(0);
}

const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-rn-core-pack-'));
const packed = spawnSync(
  'npm',
  ['pack', '--ignore-scripts', '--pack-destination', dest],
  { cwd: path.join(root, 'packages/core'), encoding: 'utf8' }
);
if (packed.status !== 0) {
  process.stderr.write(packed.stderr ?? '');
  process.exit(packed.status ?? 1);
}
const filename = packed.stdout.trim().split('\n').filter(Boolean).pop();
const tarball = path.join(dest, filename);
fs.writeFileSync(backup, original);
pkg.dependencies[coreName] = `file:${tarball}`;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
