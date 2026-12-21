import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const coreDir = path.join(root, 'packages/core');
const typescriptOut = path.join(coreDir, 'lib/typescript');

function newestMtime(target) {
  if (!fs.existsSync(target)) {
    return 0;
  }
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) {
    return stat.mtimeMs;
  }
  let newest = stat.mtimeMs;
  for (const name of fs.readdirSync(target)) {
    const childNewest = newestMtime(path.join(target, name));
    if (childNewest > newest) {
      newest = childNewest;
    }
  }
  return newest;
}

function oldestExistingMtime(files) {
  let oldest = Infinity;
  for (const file of files) {
    if (!fs.existsSync(file)) {
      return 0;
    }
    const mtime = fs.statSync(file).mtimeMs;
    if (mtime < oldest) {
      oldest = mtime;
    }
  }
  return oldest;
}

const outputs = [
  path.join(coreDir, 'lib/commonjs/index.js'),
  path.join(coreDir, 'lib/module/index.js'),
];
const sourceNewest = Math.max(
  newestMtime(path.join(coreDir, 'src')),
  newestMtime(path.join(coreDir, 'types')),
  newestMtime(path.join(coreDir, 'package.json'))
);
const outputOldest = oldestExistingMtime(outputs);
const leftoverTypescript = fs.existsSync(typescriptOut);

if (outputOldest === 0 || outputOldest < sourceNewest || leftoverTypescript) {
  const result = spawnSync(
    'yarn',
    ['workspace', '@stripe/react-native-core', 'build'],
    { cwd: root, stdio: 'inherit' }
  );
  process.exit(result.status ?? 1);
}
