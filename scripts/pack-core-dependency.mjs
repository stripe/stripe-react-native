import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pkgPath = path.join(root, 'package.json');
const backup = path.join(os.tmpdir(), 'stripe-rn-package-json-prepack.json');
const packedDependencies = [
  ['@stripe/react-native-core', 'packages/core'],
  ['@stripe/react-native-payments', 'packages/payments'],
];

if (process.argv.includes('--restore')) {
  if (fs.existsSync(backup)) {
    fs.copyFileSync(backup, pkgPath);
    fs.rmSync(backup);
  }
  process.exit(0);
}

const original = fs.readFileSync(pkgPath);
const pkg = JSON.parse(original);
const pending = packedDependencies.filter(([name]) => {
  const range = pkg.dependencies?.[name];
  return typeof range === 'string' && !range.startsWith('file:');
});
if (pending.length === 0) {
  process.exit(0);
}

fs.writeFileSync(backup, original);
for (const [name, directory] of pending) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-rn-pack-'));
  const packed = spawnSync(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', dest],
    { cwd: path.join(root, directory), encoding: 'utf8' }
  );
  if (packed.status !== 0) {
    process.stderr.write(packed.stderr ?? '');
    process.exit(packed.status ?? 1);
  }
  const filename = packed.stdout.trim().split('\n').filter(Boolean).pop();
  pkg.dependencies[name] = `file:${path.join(dest, filename)}`;
}
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
