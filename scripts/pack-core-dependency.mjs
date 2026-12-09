import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const packedDependencies = [
  ['@stripe/react-native-core', 'packages/core'],
  ['@stripe/react-native-payments', 'packages/payments'],
];

export function runPackCoreDependency(
  argv,
  { root, backupPath, spawn = spawnSync } = {}
) {
  const pkgPath = path.join(root, 'package.json');
  if (argv.includes('--restore')) {
    if (fs.existsSync(backupPath)) {
      fs.copyFileSync(backupPath, pkgPath);
      fs.rmSync(backupPath);
    }
    return 0;
  }

  const original = fs.readFileSync(pkgPath);
  const pkg = JSON.parse(original);
  const pending = packedDependencies.filter(([name]) => {
    const range = pkg.dependencies?.[name];
    return typeof range === 'string' && !range.startsWith('file:');
  });
  if (pending.length === 0) {
    return 0;
  }

  fs.writeFileSync(backupPath, original);
  for (const [name, directory] of pending) {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-rn-pack-'));
    const packed = spawn(
      'npm',
      ['pack', '--ignore-scripts', '--pack-destination', dest],
      { cwd: path.join(root, directory), encoding: 'utf8' }
    );
    if (packed.status !== 0) {
      process.stderr.write(packed.stderr ?? '');
      return packed.status ?? 1;
    }
    const filename = packed.stdout.trim().split('\n').filter(Boolean).pop();
    pkg.dependencies[name] = `file:${path.join(dest, filename)}`;
  }
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  return 0;
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (entry == null) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (invokedDirectly()) {
  const root = path.resolve(import.meta.dirname, '..');
  const code = runPackCoreDependency(process.argv, {
    root,
    backupPath: path.join(os.tmpdir(), 'stripe-rn-package-json-prepack.json'),
  });
  process.exit(code);
}
