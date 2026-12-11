import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runPackCoreDependency } from './pack-core-dependency.mjs';

const CORE = '@stripe/react-native-core';
const PAYMENTS = '@stripe/react-native-payments';

function fixture(dependencies) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-core-dep-'));
  fs.mkdirSync(path.join(root, 'packages', 'core'), { recursive: true });
  fs.mkdirSync(path.join(root, 'packages', 'payments'), { recursive: true });
  const pkgPath = path.join(root, 'package.json');
  const backupPath = path.join(root, 'package.json.backup');
  const manifest = `${JSON.stringify({ name: 'fixture', dependencies }, null, 2)}\n`;
  fs.writeFileSync(pkgPath, manifest);
  return { root, pkgPath, backupPath, manifest };
}

function stubNpmPack(calls) {
  return (command, args, options) => {
    const dest = args[args.indexOf('--pack-destination') + 1];
    const filename = `${path.basename(options.cwd)}-0.0.0.tgz`;
    fs.writeFileSync(path.join(dest, filename), 'packed');
    calls.push({
      command,
      args,
      cwd: options.cwd,
      encoding: options.encoding,
      dest,
      filename,
    });
    return { status: 0, stdout: `npm notice\n${filename}\n`, stderr: '' };
  };
}

test('rewrites both workspace dependencies to packed file tarballs', () => {
  const { root, pkgPath, backupPath, manifest } = fixture({
    [CORE]: '0.0.0',
    [PAYMENTS]: '0.0.0',
    react: '19.0.0',
  });
  const calls = [];
  try {
    const code = runPackCoreDependency(['node', 'pack-core-dependency.mjs'], {
      root,
      backupPath,
      spawn: stubNpmPack(calls),
    });
    assert.equal(code, 0);
    assert.deepEqual(
      calls.map((call) => ({
        command: call.command,
        packArgs: call.args.slice(0, 2),
        cwd: path.relative(root, call.cwd),
        encoding: call.encoding,
      })),
      [
        {
          command: 'npm',
          packArgs: ['pack', '--ignore-scripts'],
          cwd: path.join('packages', 'core'),
          encoding: 'utf8',
        },
        {
          command: 'npm',
          packArgs: ['pack', '--ignore-scripts'],
          cwd: path.join('packages', 'payments'),
          encoding: 'utf8',
        },
      ]
    );
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    assert.equal(
      pkg.dependencies[CORE],
      `file:${path.join(calls[0].dest, calls[0].filename)}`
    );
    assert.equal(
      pkg.dependencies[PAYMENTS],
      `file:${path.join(calls[1].dest, calls[1].filename)}`
    );
    assert.equal(pkg.dependencies.react, '19.0.0');
    assert.equal(fs.readFileSync(backupPath, 'utf8'), manifest);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    for (const call of calls) {
      fs.rmSync(call.dest, { recursive: true, force: true });
    }
  }
});

test('leaves dependencies that are already file: untouched', () => {
  const { root, pkgPath, backupPath, manifest } = fixture({
    [CORE]: 'file:/tmp/core.tgz',
    [PAYMENTS]: 'file:/tmp/payments.tgz',
    react: '19.0.0',
  });
  const calls = [];
  try {
    const code = runPackCoreDependency(['node', 'pack-core-dependency.mjs'], {
      root,
      backupPath,
      spawn: stubNpmPack(calls),
    });
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.equal(fs.readFileSync(pkgPath, 'utf8'), manifest);
    assert.equal(fs.existsSync(backupPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('--restore copies the backup back and removes it', () => {
  const { root, pkgPath, backupPath } = fixture({
    [CORE]: '0.0.0',
    [PAYMENTS]: '0.0.0',
  });
  const original = fs.readFileSync(pkgPath);
  fs.writeFileSync(backupPath, original);
  fs.writeFileSync(pkgPath, '{ "name": "rewritten" }\n');
  const calls = [];
  try {
    const code = runPackCoreDependency(
      ['node', 'pack-core-dependency.mjs', '--restore'],
      { root, backupPath, spawn: stubNpmPack(calls) }
    );
    assert.equal(code, 0);
    assert.equal(calls.length, 0);
    assert.deepEqual(fs.readFileSync(pkgPath), original);
    assert.equal(fs.existsSync(backupPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
