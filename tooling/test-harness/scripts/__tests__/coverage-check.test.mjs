import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { floorsTree } from './floors-tree.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..'
);
const checkScript = path.join(
  repoRoot,
  'tooling/test-harness/scripts/coverage-check.mjs'
);

const fullFloor = {
  statements: 100,
  branches: 100,
  functions: 100,
  lines: 100,
};

function metric(covered, total) {
  return { covered, total, skipped: 0, pct: 0 };
}

function summaryEntry(covered, total) {
  return {
    statements: metric(covered, total),
    branches: metric(covered, total),
    functions: metric(covered, total),
    lines: metric(covered, total),
  };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function floorsFor(packages, native = { ios: {}, android: {} }) {
  return {
    packages,
    unmeasured: {},
    scopeChanges: {},
    floorResets: {},
    native,
  };
}

function jestFixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-jest-'));
  writeJson(path.join(root, 'package.json'), {
    name: '@stripe/fixture',
    workspaces: ['packages/*'],
  });
  writeJson(path.join(root, 'packages/a/package.json'), {
    name: '@stripe/a',
  });
  writeJson(path.join(root, 'packages/b/package.json'), {
    name: '@stripe/b',
  });
  fs.mkdirSync(path.join(root, 'packages/a/src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'packages/b/src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const summary = {
    total: summaryEntry(1, 1),
  };
  for (const [rel, covered, total] of files) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, 'export const value = 1;\n');
    summary[path.resolve(root, rel)] = summaryEntry(covered, total);
  }
  if (Object.keys(summary).length === 1) {
    summary['/tmp/unrelated.ts'] = summaryEntry(1, 1);
  }
  writeJson(path.join(root, 'coverage/jest/coverage-summary.json'), summary);
  return root;
}

function runCheck(args, { env, bin, cwd } = {}) {
  const pathEnv = bin
    ? `${bin}${path.delimiter}${env?.PATH ?? process.env.PATH}`
    : (env?.PATH ?? process.env.PATH);
  return spawnSync(process.execPath, [checkScript, ...args], {
    encoding: 'utf8',
    cwd,
    env: { ...process.env, ...env, PATH: pathEnv },
  });
}

function output(result) {
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
}

test('jest config collects coverage into coverage/jest from the floors file', async () => {
  const require = createRequire(path.join(repoRoot, 'package.json'));
  const config = await require(path.join(repoRoot, 'jest.config.js'))();
  assert.equal(config.collectCoverage, true);
  assert.equal(config.coverageDirectory, '<rootDir>/coverage/jest');
  assert.deepEqual(config.coverageReporters, [
    'json',
    'json-summary',
    'lcovonly',
  ]);
  assert.ok(config.collectCoverageFrom.includes('src/**/*.{ts,tsx}'));
  assert.ok(config.collectCoverageFrom.includes('!src/specs/**'));
  assert.ok(config.collectCoverageFrom.includes('!src/types/**'));
  assert.ok(
    config.collectCoverageFrom.includes('packages/issuing/src/**/*.{ts,tsx}')
  );
  assert.ok(
    config.collectCoverageFrom.includes('!packages/issuing/src/specs/**')
  );
  assert.equal(
    config.collectCoverageFrom.some((pattern) =>
      pattern.includes('test-harness')
    ),
    false
  );
});

test('coverage scripts read a report and leave the Maestro commands alone', () => {
  const harness = JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, 'tooling/test-harness/package.json'),
      'utf8'
    )
  );
  assert.equal(
    harness.scripts['coverage:check'],
    'node scripts/coverage-check.mjs'
  );
  assert.equal(
    harness.scripts['coverage:jest'],
    'node scripts/coverage-check.mjs --layer jest'
  );
  assert.equal(
    harness.scripts['coverage:floors:update'],
    'node scripts/coverage-check.mjs --layer jest --update'
  );
  assert.equal(
    harness.scripts['coverage:ios'],
    'bash scripts/run-native-coverage.sh ios'
  );
  assert.equal(
    harness.scripts['coverage:android'],
    'bash scripts/run-native-coverage.sh android'
  );
});

test('--layer is required and only jest, ios, or android is accepted', () => {
  const missing = runCheck([]);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /--layer expects jest, ios, or android/);
  const web = runCheck(['--layer', 'web']);
  assert.equal(web.status, 1);
  assert.match(output(web), /--layer expects jest, ios, or android/);
  const bareUpdate = runCheck(['--update']);
  assert.equal(bareUpdate.status, 1);
  assert.match(output(bareUpdate), /--layer expects jest, ios, or android/);
});

test('--layer=jest reads the report and does not start Jest', () => {
  const root = jestFixture([['packages/a/src/index.ts', 4, 4]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: fullFloor },
      '@stripe/b': { dir: 'packages/b', floor: null },
    })
  );
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-bin-'));
  const marker = path.join(bin, 'spawned');
  const trap = `#!/bin/sh\ntouch "${marker}"\nexit 99\n`;
  fs.writeFileSync(path.join(bin, 'jest'), trap, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'yarn'), trap, { mode: 0o755 });
  const result = runCheck(
    ['--layer=jest', '--root', root, '--floors', floors, '--package=@stripe/a'],
    { bin }
  );
  assert.equal(result.status, 0, output(result));
  assert.match(output(result), /\[coverage\] all packages meet their floors/);
  assert.equal(fs.existsSync(marker), false);
  const spaced = runCheck(
    [
      '--layer',
      'jest',
      '--root',
      root,
      '--floors',
      floors,
      '--package=@stripe/a',
    ],
    { bin }
  );
  assert.equal(spaced.status, 0, output(spaced));
  assert.match(output(spaced), /\[coverage\] all packages meet their floors/);
});

test('--report, --root, and --floors select the jest inputs', () => {
  const root = jestFixture([['packages/a/src/index.ts', 1, 4]]);
  const passingReport = path.join(root, 'pass.json');
  writeJson(passingReport, {
    total: summaryEntry(4, 4),
    [path.resolve(root, 'packages/a/src/index.ts')]: summaryEntry(4, 4),
  });
  const strict = path.join(root, 'strict.json');
  const loose = path.join(root, 'loose.json');
  writeJson(
    strict,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  writeJson(
    loose,
    floorsFor({
      '@stripe/a': {
        dir: 'packages/a',
        floor: { statements: 0, branches: 0, functions: 0, lines: 0 },
      },
    })
  );
  const ignored = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    strict,
    '--package=@stripe/a',
  ]);
  assert.equal(ignored.status, 1);
  assert.match(output(ignored), /statements 25% is below its floor of 100%/);
  const selected = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    loose,
    '--report',
    passingReport,
    '--package=@stripe/a',
  ]);
  assert.equal(selected.status, 0, output(selected));
  assert.match(output(selected), /\[coverage\] all packages meet their floors/);
});

test('a jest source file with no coverage hit fails the floor', () => {
  const root = jestFixture([['packages/a/src/index.ts', 0, 4]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': {
        dir: 'packages/a',
        floor: { statements: 50, branches: 50, functions: 50, lines: 50 },
      },
    })
  );
  const result = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(result.status, 1);
  assert.match(output(result), /statements 0% is below its floor of 50%/);
  assert.equal(output(result).includes('not measured'), false);
});

test('a jest source file absent from the report is not measured', () => {
  const root = jestFixture([
    ['packages/a/src/index.ts', 4, 4],
    ['packages/a/src/specs/Skip.ts', 0, 0],
    ['packages/a/src/types/Hidden.ts', 0, 0],
  ]);
  fs.writeFileSync(
    path.join(root, 'packages/a/src/missed.ts'),
    'export const missed = 1;\n'
  );
  const summaryPath = path.join(root, 'coverage/jest/coverage-summary.json');
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  delete summary[path.resolve(root, 'packages/a/src/specs/Skip.ts')];
  delete summary[path.resolve(root, 'packages/a/src/types/Hidden.ts')];
  writeJson(summaryPath, summary);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': {
        dir: 'packages/a',
        exclude: ['src/types/**'],
        floor: fullFloor,
      },
    })
  );
  const result = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(result.status, 1);
  assert.match(output(result), /packages\/a\/src\/missed\.ts: not measured/);
  assert.equal(output(result).includes('Skip.ts'), false);
  assert.equal(output(result).includes('Hidden.ts'), false);
});

test('excluded-only jest sources count as 0 rather than a passing empty scope', () => {
  const root = jestFixture([['packages/a/src/specs/Skip.ts', 4, 4]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  const result = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(result.status, 1);
  assert.match(output(result), /statements 0% is below its floor of 100%/);
});

test('--package checks only the named jest floors', () => {
  const root = jestFixture([
    ['packages/a/src/index.ts', 4, 4],
    ['packages/b/src/index.ts', 0, 4],
  ]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: fullFloor },
      '@stripe/b': { dir: 'packages/b', floor: fullFloor },
    })
  );
  const all = runCheck(['--layer=jest', '--root', root, '--floors', floors]);
  assert.equal(all.status, 1);
  assert.match(
    output(all),
    /@stripe\/b: statements 0% is below its floor of 100%/
  );
  const only = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(only.status, 0, output(only));
  assert.equal(output(only).includes('@stripe/b'), false);
  const missing = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/missing',
  ]);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /@stripe\/missing: no entry in/);
});

test('--package checks a comma-separated list of jest floors', () => {
  const root = jestFixture([
    ['packages/a/src/index.ts', 4, 4],
    ['packages/b/src/index.ts', 4, 4],
    ['packages/c/src/index.ts', 0, 4],
  ]);
  writeJson(path.join(root, 'packages/c/package.json'), { name: '@stripe/c' });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: fullFloor },
      '@stripe/b': { dir: 'packages/b', floor: fullFloor },
      '@stripe/c': { dir: 'packages/c', floor: fullFloor },
    })
  );
  const selected = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a,@stripe/b',
  ]);
  assert.equal(selected.status, 0, output(selected));
  assert.match(output(selected), /all packages meet their floors/);
  assert.equal(output(selected).includes('@stripe/c'), false);

  const summaryPath = path.join(root, 'coverage/jest/coverage-summary.json');
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  summary[path.resolve(root, 'packages/b/src/index.ts')] = summaryEntry(0, 4);
  writeJson(summaryPath, summary);
  const bFails = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a,@stripe/b',
  ]);
  assert.equal(bFails.status, 1);
  assert.match(
    output(bFails),
    /@stripe\/b: statements 0% is below its floor of 100%/
  );
  assert.equal(output(bFails).includes('@stripe/c'), false);
});

test('--update records or raises a jest floor and never lowers one', () => {
  const root = jestFixture([['packages/a/src/index.ts', 1, 3]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: null } })
  );
  const recorded = runCheck([
    '--layer=jest',
    '--update',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(recorded.status, 0, output(recorded));
  assert.match(output(recorded), /recorded baseline floor/);
  const afterRecord = JSON.parse(fs.readFileSync(floors, 'utf8'));
  assert.equal(afterRecord.packages['@stripe/a'].floor.statements, 33.33);

  afterRecord.packages['@stripe/a'].floor = {
    statements: 10,
    branches: 10,
    functions: 10,
    lines: 90,
  };
  writeJson(floors, afterRecord);
  const raised = runCheck([
    '--layer=jest',
    '--update',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ]);
  assert.equal(raised.status, 1);
  assert.match(output(raised), /raised statements floor 10% -> 33.33%/);
  assert.match(output(raised), /lines 33.33% is below its floor of 90%/);
  const afterRaise = JSON.parse(fs.readFileSync(floors, 'utf8'));
  assert.equal(afterRaise.packages['@stripe/a'].floor.statements, 33.33);
  assert.equal(afterRaise.packages['@stripe/a'].floor.lines, 90);
});

test('a missing, empty, or invalid jest report fails', () => {
  const root = jestFixture([['packages/a/src/index.ts', 4, 4]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  const base = [
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--package=@stripe/a',
  ];
  const missing = runCheck([...base, '--report', path.join(root, 'nope.json')]);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /missing coverage report/);
  const emptyPath = path.join(root, 'empty.json');
  fs.writeFileSync(emptyPath, '   \n');
  const empty = runCheck([...base, '--report', emptyPath]);
  assert.equal(empty.status, 1);
  assert.match(output(empty), /empty coverage report/);
  const totalOnly = path.join(root, 'total.json');
  writeJson(totalOnly, { total: summaryEntry(1, 1) });
  const onlyTotal = runCheck([...base, '--report', totalOnly]);
  assert.equal(onlyTotal.status, 1);
  assert.match(output(onlyTotal), /empty coverage report/);
  const invalid = path.join(root, 'bad.json');
  fs.writeFileSync(invalid, '{');
  const bad = runCheck([...base, '--report', invalid]);
  assert.equal(bad.status, 1);
  assert.match(output(bad), /not valid JSON/);
});

function iosRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-ios-'));
  fs.mkdirSync(path.join(root, 'ios/Tests'), { recursive: true });
  fs.writeFileSync(path.join(root, 'ios/Foo.swift'), 'func foo() {}\n');
  fs.writeFileSync(
    path.join(root, 'ios/Tests/FooTests.swift'),
    'func test() {}\n'
  );
  fs.mkdirSync(path.join(root, 'packages/payments/ios'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'packages/payments/ios/Pay.swift'),
    'func pay() {}\n'
  );
  return root;
}

function xccovFile(root, rel, covered, executable, functions) {
  return {
    path: path.join(root, rel),
    coveredLines: covered,
    executableLines: executable,
    functions,
  };
}

function fakeXcrun(bin, json, status) {
  const argsFile = path.join(bin, 'args');
  const jsonFile = path.join(bin, 'report.json');
  fs.writeFileSync(jsonFile, JSON.stringify(json));
  fs.writeFileSync(
    path.join(bin, 'xcrun'),
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsFile}"\nif [ -n "$XCCOV_STATUS" ]; then exit "$XCCOV_STATUS"; fi\ncat "${jsonFile}"\n`,
    { mode: 0o755 }
  );
  return { argsFile, jsonFile, status };
}

test('--layer ios reads xcrun xccov and checks per-file floors', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const { argsFile } = fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 1, 2, [
            { name: 'small()', executionCount: 0 },
          ]),
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: { 'ios/Foo.swift': { lines: 100, functions: 100 } },
        android: {},
      }
    )
  );
  const pass = runCheck(
    ['--layer', 'ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.match(output(pass), /\[coverage\] ios meets its floors/);
  assert.equal(output(pass).includes('FooTests.swift'), false);
  assert.equal(
    fs.readFileSync(argsFile, 'utf8'),
    `xccov\nview\n--report\n--json\n${report}\n`
  );
  const marker = path.join(bin, 'yarn-called');
  fs.writeFileSync(
    path.join(bin, 'yarn'),
    `#!/bin/sh\ntouch "${marker}"\nexit 99\n`,
    { mode: 0o755 }
  );
  assert.equal(fs.existsSync(marker), false);
});

test('--xcresult passes that bundle to the ios layer', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'ReactTestApp.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const { argsFile } = fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: { 'ios/Foo.swift': { lines: 100, functions: 100 } },
        android: {},
      }
    )
  );
  const pass = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.equal(
    fs.readFileSync(argsFile, 'utf8'),
    `xccov\nview\n--report\n--json\n${report}\n`
  );
  const relativeBundle = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(relativeBundle, { recursive: true });
  fs.writeFileSync(path.join(relativeBundle, 'Info.plist'), 'x');
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-cwd-'));
  const relative = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      'coverage/ios/unit.xcresult',
    ],
    { bin, cwd: elsewhere }
  );
  assert.equal(relative.status, 0, output(relative));
  assert.equal(
    fs.readFileSync(argsFile, 'utf8'),
    `xccov\nview\n--report\n--json\n${relativeBundle}\n`
  );
  const equals = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, `--xcresult=${report}`],
    { bin }
  );
  assert.equal(equals.status, 0, output(equals));
  assert.equal(
    fs.readFileSync(argsFile, 'utf8'),
    `xccov\nview\n--report\n--json\n${report}\n`
  );

  const missing = runCheck(['--layer', 'ios', '--xcresult']);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /--xcresult expects a path/);
  const empty = runCheck(['--layer=ios', '--xcresult=']);
  assert.equal(empty.status, 1);
  assert.match(output(empty), /--xcresult expects a path/);
  for (const layer of ['jest', 'android']) {
    const rejected = runCheck(['--layer', layer, '--xcresult', report]);
    assert.equal(rejected.status, 1);
    assert.match(output(rejected), /--xcresult is only valid with --layer ios/);
  }
});

test('ios reads an xccov report larger than the default spawn buffer', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    pad: 'x'.repeat(1024 * 1024 + 1),
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: { 'ios/Foo.swift': { lines: 100, functions: 100 } },
        android: {},
      }
    )
  );
  const pass = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.match(output(pass), /\[coverage\] ios meets its floors/);
});

test('ios matches xccov paths when the worktree root omits /private', () => {
  const root = fs.realpathSync(os.tmpdir());
  if (process.platform !== 'darwin' || !root.startsWith('/private/var/')) {
    return;
  }
  const publicRoot = root.slice('/private'.length);
  const rel = 'ios/Foo.swift';
  fs.mkdirSync(path.join(root, 'ios'), { recursive: true });
  fs.writeFileSync(path.join(root, rel), '');

  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(root, 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          {
            path: path.join(root, rel),
            coveredLines: 10,
            executableLines: 10,
            functions: [{ name: 'foo()', executionCount: 1 }],
          },
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: { [rel]: { lines: 100, functions: 100 } },
        android: {},
      }
    )
  );
  const pass = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      publicRoot,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.match(output(pass), /\[coverage\] ios meets its floors/);
});

test('ios matches xccov paths from another worktree of the same sources', () => {
  const root = iosRoot();
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-built-'));
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(built, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
          xccovFile(built, 'packages/payments/ios/Pay.swift', 4, 4, [
            { name: 'pay()', executionCount: 1 },
          ]),
          xccovFile(built, 'ios/Pay.swift', 1, 4, [
            { name: 'other()', executionCount: 0 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: {
          'ios/Foo.swift': { lines: 100, functions: 100 },
          'packages/payments/ios/Pay.swift': { lines: 100, functions: 100 },
        },
        android: {},
      }
    )
  );
  const pass = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.match(output(pass), /\[coverage\] ios meets its floors/);
});

test('an empty native floor map does not fail a measured file', () => {
  const root = iosRoot();
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const emptyIos = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(emptyIos.status, 1, output(emptyIos));
  assert.match(
    output(emptyIos),
    /packages\/payments\/ios\/Pay\.swift: not measured/
  );
  assert.equal(output(emptyIos).includes('has no floor'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(floors, 'utf8')).native.ios, {});

  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
          xccovFile(root, 'packages/payments/ios/Pay.swift', 4, 4, [
            { name: 'pay()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: { 'ios/Foo.swift': { lines: 100, functions: 100 } },
        android: {},
      }
    )
  );
  const partialIos = runCheck(
    [
      '--layer',
      'ios',
      '--root',
      root,
      '--floors',
      floors,
      '--xcresult',
      report,
    ],
    { bin }
  );
  assert.equal(partialIos.status, 1, output(partialIos));
  assert.match(
    output(partialIos),
    /packages\/payments\/ios\/Pay\.swift: has no floor/
  );
  assert.equal(output(partialIos).includes('ios/Foo.swift'), false);

  const android = androidRoot();
  const xml = path.join(android, 'one.xml');
  const foo = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  const bar =
    'packages/issuing/android/src/main/java/com/reactnativestripe/issuing/Bar.kt';
  const androidFloors = path.join(android, 'floors.json');
  writeJson(androidFloors, floorsFor({}, { ios: {}, android: {} }));
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="4"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const emptyAndroid = runCheck([
    '--layer',
    'android',
    '--root',
    android,
    '--floors',
    androidFloors,
    '--report',
    xml,
  ]);
  assert.equal(emptyAndroid.status, 1, output(emptyAndroid));
  assert.match(
    output(emptyAndroid),
    /packages\/issuing\/android\/src\/main\/java\/com\/reactnativestripe\/issuing\/Bar\.kt: not measured/
  );
  assert.equal(output(emptyAndroid).includes('has no floor'), false);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(androidFloors, 'utf8')).native.android,
    {}
  );

  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="4"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
      {
        packageName: 'com/reactnativestripe/issuing',
        sourceName: 'Bar.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="2"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  writeJson(
    androidFloors,
    floorsFor(
      {},
      { ios: {}, android: { [foo]: { lines: 100, functions: 100 } } }
    )
  );
  const partialAndroid = runCheck([
    '--layer',
    'android',
    '--root',
    android,
    '--floors',
    androidFloors,
    '--report',
    xml,
  ]);
  assert.equal(partialAndroid.status, 1, output(partialAndroid));
  assert.match(
    output(partialAndroid),
    /packages\/issuing\/android\/src\/main\/java\/com\/reactnativestripe\/issuing\/Bar\.kt: has no floor/
  );
  assert.equal(output(partialAndroid).includes(foo), false);
});

test('ios coverage fails when a package file is not measured or below a floor', () => {
  const root = iosRoot();
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 4, 4, [
            { name: 'foo()', executionCount: 1 },
          ]),
          xccovFile(root, 'packages/payments/ios/Pay.swift', 2, 4, [
            { name: 'pay()', executionCount: 0 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: {
          'ios/Foo.swift': { lines: 100, functions: 100 },
          'packages/payments/ios/Pay.swift': { lines: 50, functions: 50 },
        },
        android: {},
      }
    )
  );
  const below = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(below.status, 1);
  assert.match(
    output(below),
    /packages\/payments\/ios\/Pay\.swift: functions 0% is below its floor of 50%/
  );
  assert.equal(output(below).includes('Pay.swift: lines'), false);

  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 4, 4, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const absent = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(absent.status, 1);
  assert.match(
    output(absent),
    /packages\/payments\/ios\/Pay\.swift: not measured/
  );
  assert.equal(output(absent).includes('FooTests.swift'), false);
});

test('ios satisfies a zero floor when xccov omits a declaration-only source', () => {
  const root = iosRoot();
  const declaration = 'ios/StripeSdkEmitter.swift';
  const measuredRel = 'ios/Foo.swift';
  fs.mkdirSync(path.join(root, 'ios'), { recursive: true });
  fs.writeFileSync(path.join(root, declaration), 'protocol Emitter {}\n');
  fs.writeFileSync(path.join(root, measuredRel), 'func foo() {}\n');
  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const packageRel = 'packages/payments/ios/Pay.swift';
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, measuredRel, 1, 1, [
            { name: 'foo()', executionCount: 1 },
          ]),
          xccovFile(root, packageRel, 1, 1, [
            { name: 'pay()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: {
          [declaration]: { lines: 0, functions: 0 },
          [measuredRel]: { lines: 100, functions: 100 },
          [packageRel]: { lines: 100, functions: 100 },
        },
        android: {},
      }
    )
  );
  const pass = runCheck(
  ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(pass.status, 0, output(pass));
  assert.equal(output(pass).includes('not measured'), false);

  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, measuredRel, 1, 1, [
            { name: 'foo()', executionCount: 1 },
          ]),
          xccovFile(root, packageRel, 1, 1, [
            { name: 'pay()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const partialFloor = path.join(root, 'floors-partial.json');
  writeJson(
    partialFloor,
    floorsFor(
      {},
      {
        ios: {
          [declaration]: { lines: 0, functions: 50 },
          [measuredRel]: { lines: 100, functions: 100 },
          [packageRel]: { lines: 100, functions: 100 },
        },
        android: {},
      }
    )
  );
  const fail = runCheck(
    [
      '--layer=ios',
      '--root',
      root,
      '--floors',
      partialFloor,
      '--report',
      report,
    ],
    { bin }
  );
  assert.equal(fail.status, 1);
  assert.match(output(fail), /ios\/StripeSdkEmitter\.swift: not measured/);
});

test('ios reports fail when missing, empty, invalid, or xcrun fails', () => {
  const root = iosRoot();
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const missing = runCheck([
    '--layer=ios',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    path.join(root, 'missing.xcresult'),
  ]);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /missing coverage report/);

  const empty = path.join(root, 'empty.xcresult');
  fs.mkdirSync(empty);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const { argsFile } = fakeXcrun(bin, {});
  const emptyResult = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', empty],
    { bin }
  );
  assert.equal(emptyResult.status, 1);
  assert.match(output(emptyResult), /empty coverage report/);
  assert.equal(fs.existsSync(argsFile), false);

  const report = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(report, { recursive: true });
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-bin-'));
  const spawned = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { env: { PATH: emptyBin } }
  );
  assert.equal(spawned.status, 1);
  assert.match(output(spawned), /xcrun xccov failed/);

  fakeXcrun(bin, { targets: [] }, '2');
  const failed = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin, env: { XCCOV_STATUS: '2' } }
  );
  assert.equal(failed.status, 1);
  assert.match(output(failed), /xcrun xccov failed for .* \(exit 2\)/);

  fakeXcrun(bin, {});
  const blank = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin, env: { XCCOV_STATUS: '' } }
  );
  assert.equal(blank.status, 1);
  assert.match(output(blank), /empty coverage report/);

  fs.writeFileSync(path.join(bin, 'report.json'), '{');
  const invalid = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(invalid.status, 1);
  assert.match(output(invalid), /not valid JSON/);
});

test('ios functions missing from xccov are not measured', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'unit.xcresult');
  fs.mkdirSync(report);
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          {
            path: path.join(root, 'ios/Foo.swift'),
            coveredLines: 1,
            executableLines: 1,
          },
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      { ios: { 'ios/Foo.swift': { lines: 0, functions: 0 } }, android: {} }
    )
  );
  const result = runCheck(
    ['--layer=ios', '--root', root, '--floors', floors, '--report', report],
    { bin }
  );
  assert.equal(result.status, 1);
  assert.match(output(result), /ios\/Foo\.swift: functions not measured/);
});

test('--update records or raises an ios floor and never lowers one', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'unit.xcresult');
  fs.mkdirSync(report);
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 1, 3, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const recorded = runCheck(
    [
      '--layer=ios',
      '--update',
      '--root',
      root,
      '--floors',
      floors,
      '--report',
      report,
    ],
    { bin }
  );
  assert.equal(recorded.status, 0, output(recorded));
  assert.match(output(recorded), /recorded baseline floor/);
  const stored = JSON.parse(fs.readFileSync(floors, 'utf8'));
  assert.deepEqual(stored.native.ios['ios/Foo.swift'], {
    lines: 33.33,
    functions: 100,
  });
  stored.native.ios['ios/Foo.swift'] = { lines: 10, functions: 100 };
  writeJson(floors, stored);
  const raised = runCheck(
    [
      '--layer=ios',
      '--update',
      '--root',
      root,
      '--floors',
      floors,
      '--report',
      report,
    ],
    { bin }
  );
  assert.equal(raised.status, 0, output(raised));
  assert.match(output(raised), /raised lines floor 10% -> 33.33%/);
  stored.native.ios['ios/Foo.swift'] = { lines: 90, functions: 100 };
  writeJson(floors, stored);
  const kept = runCheck(
    [
      '--layer=ios',
      '--update',
      '--root',
      root,
      '--floors',
      floors,
      '--report',
      report,
    ],
    { bin }
  );
  assert.equal(kept.status, 1);
  assert.match(
    output(kept),
    /ios\/Foo\.swift: lines 33.33% is below its floor of 90%/
  );
  assert.equal(
    JSON.parse(fs.readFileSync(floors, 'utf8')).native.ios['ios/Foo.swift']
      .lines,
    90
  );
});

test('--base rejects a lowered ios floor unless floorResets is new', () => {
  const root = iosRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const report = path.join(root, 'unit.xcresult');
  fs.mkdirSync(report);
  fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(root, 'ios/Foo.swift', 10, 10, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const reason = 'rebaselined the file';
  const ref = floorsTree(
    floorsFor(
      {},
      { ios: { 'ios/Foo.swift': { lines: 80, functions: 100 } }, android: {} }
    )
  );
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      { ios: { 'ios/Foo.swift': { lines: 40, functions: 100 } }, android: {} }
    )
  );
  const lowered = runCheck(
    [
      '--layer=ios',
      '--root',
      root,
      '--floors',
      floors,
      '--report',
      report,
      '--base',
      ref,
    ],
    { bin }
  );
  assert.equal(lowered.status, 1);
  assert.match(
    output(lowered),
    new RegExp(
      `ios/Foo.swift: lines floor lowered from 80% \\(at ${ref}\\) to 40`
    )
  );
  const allowed = JSON.parse(fs.readFileSync(floors, 'utf8'));
  allowed.floorResets = { 'ios/Foo.swift': reason };
  writeJson(floors, allowed);
  const passed = runCheck(
    [
      '--layer=ios',
      '--root',
      root,
      '--floors',
      floors,
      '--report',
      report,
      '--base',
      ref,
    ],
    { bin }
  );
  assert.equal(passed.status, 0, output(passed));
  assert.match(output(passed), new RegExp(`declared: ${reason}`));
});

function addAndroidUnitModule(root, projectSuffix, repoRelativeDir) {
  const settingsDir = path.join(root, 'example/android');
  fs.mkdirSync(settingsDir, { recursive: true });
  const fromSettings = path
    .relative(settingsDir, path.join(root, repoRelativeDir))
    .split(path.sep)
    .join('/');
  const varName = `${projectSuffix.replaceAll(/[^A-Za-z0-9]/g, '')}ProjectPath`;
  fs.appendFileSync(
    path.join(settingsDir, 'settings.gradle'),
    [
      `def ${varName} = ':stripe_react-native-${projectSuffix}'`,
      `project(${varName}).projectDir = new File(settingsDir, '${fromSettings}')`,
      '',
    ].join('\n')
  );
  const testFile = path.join(
    root,
    repoRelativeDir,
    'src/test/java/IncludedTest.kt'
  );
  fs.mkdirSync(path.dirname(testFile), { recursive: true });
  fs.writeFileSync(testFile, 'class IncludedTest\n');
}

function androidRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-android-'));
  const foo = path.join(
    root,
    'android/src/main/java/com/reactnativestripesdk/Foo.kt'
  );
  const bar = path.join(
    root,
    'packages/issuing/android/src/main/java/com/reactnativestripe/issuing/Bar.kt'
  );
  fs.mkdirSync(path.dirname(foo), { recursive: true });
  fs.mkdirSync(path.dirname(bar), { recursive: true });
  fs.writeFileSync(foo, 'class Foo\n');
  fs.writeFileSync(bar, 'class Bar\n');
  fs.mkdirSync(path.join(root, 'android/src/test/java'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'android/src/test/java/FooTest.kt'),
    'class FooTest\n'
  );
  addAndroidUnitModule(root, 'issuing', 'packages/issuing/android');
  return root;
}

function jacoco(sources) {
  const blocks = sources
    .map((source) => {
      const counters = source.counters
        .map((counter) => `<counter ${counter.attrs}/>`)
        .join('');
      return `<package name="${source.packageName}"><sourcefile name="${source.sourceName}">${counters}</sourcefile></package>`;
    })
    .join('');
  return `<report>${blocks}</report>`;
}

test('--layer android reads Jacoco LINE and METHOD counters', () => {
  const root = androidRoot();
  const reportDir = path.join(root, 'coverage/android');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, 'stripe_stripe-react-native.xml'),
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'missed="0" covered="4" type="LINE"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  fs.writeFileSync(
    path.join(reportDir, 'stripe_react-native-issuing.xml'),
    jacoco([
      {
        packageName: 'com/reactnativestripe/issuing',
        sourceName: 'Bar.kt',
        counters: [
          { attrs: 'type="LINE" missed="2" covered="2"' },
          { attrs: 'type="METHOD" missed="1" covered="0"' },
        ],
      },
    ])
  );
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: {},
        android: {
          'android/src/main/java/com/reactnativestripesdk/Foo.kt': {
            lines: 100,
            functions: 100,
          },
          'packages/issuing/android/src/main/java/com/reactnativestripe/issuing/Bar.kt':
            { lines: 50, functions: 50 },
        },
      }
    )
  );
  const result = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    reportDir,
  ]);
  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /packages\/issuing\/android\/src\/main\/java\/com\/reactnativestripe\/issuing\/Bar.kt: functions 0% is below its floor of 50%/
  );
  assert.equal(output(result).includes('FooTest.kt'), false);
  assert.equal(output(result).includes('Foo.kt: lines'), false);
});

test('android fails when a scoped file is absent or a counter is missing', () => {
  const root = androidRoot();
  const reportDir = path.join(root, 'coverage/android');
  fs.mkdirSync(reportDir, { recursive: true });
  const xml = path.join(reportDir, 'stripe_stripe-react-native.xml');
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [{ attrs: 'type="LINE" missed="0" covered="1"' }],
      },
    ])
  );
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const result = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    reportDir,
  ]);
  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /packages\/issuing\/android\/src\/main\/java\/com\/reactnativestripe\/issuing\/Bar.kt: not measured/
  );
  assert.match(
    output(result),
    /android\/src\/main\/java\/com\/reactnativestripesdk\/Foo.kt: functions not measured/
  );
});

test('a missing or empty android report fails', () => {
  const root = androidRoot();
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const missing = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    path.join(root, 'no-such'),
  ]);
  assert.equal(missing.status, 1);
  assert.match(output(missing), /missing coverage report/);
  const emptyDir = path.join(root, 'empty-android');
  fs.mkdirSync(emptyDir);
  const empty = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    emptyDir,
  ]);
  assert.equal(empty.status, 1);
  assert.match(output(empty), /empty coverage report/);
  const blank = path.join(root, 'blank.xml');
  fs.writeFileSync(blank, '<report></report>');
  const blankResult = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    blank,
  ]);
  assert.equal(blankResult.status, 1);
  assert.match(output(blankResult), /empty coverage report/);
});

test('android reports an ambiguous Jacoco path', () => {
  const root = androidRoot();
  addAndroidUnitModule(root, 'payments', 'packages/payments/android');
  const other = path.join(
    root,
    'packages/payments/android/src/main/java/com/reactnativestripesdk/Foo.kt'
  );
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, 'class Foo\n');
  const xml = path.join(root, 'one.xml');
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const result = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    xml,
  ]);
  assert.equal(result.status, 1);
  assert.match(
    output(result),
    /com\/reactnativestripesdk\/Foo.kt: ambiguous coverage match/
  );
});

test('android matches a source by its Kotlin package when the directory differs', () => {
  const root = androidRoot();
  const adapter =
    'android/src/main/java/com/reactnativestripesdk/customersheet/ReactNativeCustomerAdapter.kt';
  const provider =
    'android/src/main/java/com/reactnativestripesdk/customersheet/ReactNativeCustomerSessionProvider.kt';
  const manager =
    'android/src/main/java/com/reactnativestripesdk/customersheet/CustomerSheetManager.kt';
  for (const [rel, pkg] of [
    [adapter, 'com.reactnativestripesdk'],
    [provider, 'com.reactnativestripesdk'],
    [manager, 'com.reactnativestripesdk.customersheet'],
  ]) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(
      full,
      `package ${pkg}\nclass ${path.basename(rel, '.kt')}\n`
    );
  }
  const counted = (packageName, sourceName) => ({
    packageName,
    sourceName,
    counters: [
      { attrs: 'type="LINE" missed="0" covered="1"' },
      { attrs: 'type="METHOD" missed="0" covered="1"' },
    ],
  });
  const xml = path.join(root, 'one.xml');
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const args = [
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    xml,
  ];
  fs.writeFileSync(
    xml,
    jacoco([
      counted('com/reactnativestripesdk', 'Foo.kt'),
      counted('com/reactnativestripe/issuing', 'Bar.kt'),
      counted('com/reactnativestripesdk', 'ReactNativeCustomerAdapter.kt'),
      counted(
        'com/reactnativestripesdk',
        'ReactNativeCustomerSessionProvider.kt'
      ),
      counted(
        'com/reactnativestripesdk/customersheet',
        'CustomerSheetManager.kt'
      ),
    ])
  );
  const matched = runCheck(args);
  assert.equal(matched.status, 0, output(matched));
  assert.equal(output(matched).includes('not measured'), false);
  assert.equal(output(matched).includes('has no floor'), false);

  fs.writeFileSync(
    xml,
    jacoco([
      counted('com/reactnativestripesdk', 'Foo.kt'),
      counted('com/reactnativestripe/issuing', 'Bar.kt'),
      counted(
        'com/reactnativestripesdk/customersheet',
        'ReactNativeCustomerAdapter.kt'
      ),
      counted(
        'com/reactnativestripesdk/customersheet',
        'ReactNativeCustomerSessionProvider.kt'
      ),
      counted(
        'com/reactnativestripesdk/customersheet',
        'CustomerSheetManager.kt'
      ),
    ])
  );
  const directoryPackage = runCheck(args);
  assert.equal(directoryPackage.status, 1);
  const text = output(directoryPackage);
  assert.equal(text.includes(`${adapter}: not measured`), true);
  assert.equal(text.includes(`${provider}: not measured`), true);
  assert.equal(text.includes('CustomerSheetManager.kt: not measured'), false);
  assert.equal(text.includes('Foo.kt: not measured'), false);
  assert.equal(text.includes('Bar.kt: not measured'), false);
});

test('android requires core sources merged into the legacy unit report', () => {
  const root = androidRoot();
  const coreRel =
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeSdkModule.kt';
  const paymentsRel =
    'packages/payments/android/src/main/java/com/reactnativestripe/payments/StripePaymentsModule.kt';
  for (const [rel, pkg] of [
    [coreRel, 'com.reactnativestripe.core'],
    [paymentsRel, 'com.reactnativestripe.payments'],
  ]) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(
      full,
      `package ${pkg}\nclass ${path.basename(rel, '.kt')}\n`
    );
  }
  const xml = path.join(root, 'one.xml');
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
      {
        packageName: 'com/reactnativestripe/issuing',
        sourceName: 'Bar.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
      {
        packageName: 'com/reactnativestripe/core',
        sourceName: 'StripeSdkModule.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      {
        ios: {},
        android: {
          [coreRel]: { lines: 100, functions: 100 },
          'android/src/main/java/com/reactnativestripesdk/Foo.kt': {
            lines: 100,
            functions: 100,
          },
          'packages/issuing/android/src/main/java/com/reactnativestripe/issuing/Bar.kt':
            { lines: 100, functions: 100 },
        },
      }
    )
  );
  const result = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    xml,
  ]);
  assert.equal(result.status, 0, output(result));
  const text = output(result);
  assert.equal(text.includes('not measured'), false);
  assert.equal(text.includes('StripePaymentsModule.kt'), false);
});

test('android meets its floors', () => {
  const root = androidRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const reportDir = path.join(root, 'coverage/android');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, 'stripe_stripe-react-native.xml'),
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="4"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const file = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      { ios: {}, android: { [file]: { lines: 50, functions: 50 } } }
    )
  );
  const result = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    reportDir,
  ]);
  assert.equal(result.status, 0, output(result));
  assert.match(output(result), /\[coverage\] android meets its floors/);
});

test('--base rejects a lowered android floor unless floorResets is new', () => {
  const root = androidRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const reportDir = path.join(root, 'coverage/android');
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportDir, 'stripe_stripe-react-native.xml'),
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="4"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const file = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  const reason = 'rebaselined the file';
  const ref = floorsTree(
    floorsFor(
      {},
      { ios: {}, android: { [file]: { lines: 80, functions: 100 } } }
    )
  );
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      { ios: {}, android: { [file]: { lines: 40, functions: 100 } } }
    )
  );
  const lowered = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    reportDir,
    '--base',
    ref,
  ]);
  assert.equal(lowered.status, 1);
  const filePattern = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(
    output(lowered),
    new RegExp(
      `${filePattern}: lines floor lowered from 80% \\(at ${ref}\\) to 40`
    )
  );
  const allowed = JSON.parse(fs.readFileSync(floors, 'utf8'));
  allowed.floorResets = { [file]: reason };
  writeJson(floors, allowed);
  const passed = runCheck([
    '--layer=android',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    reportDir,
    '--base',
    ref,
  ]);
  assert.equal(passed.status, 0, output(passed));
  assert.match(output(passed), new RegExp(`declared: ${reason}`));
});

test('android --update never lowers a floor', () => {
  const root = androidRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const xml = path.join(root, 'one.xml');
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="1" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const file = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor(
      {},
      { ios: {}, android: { [file]: { lines: 90, functions: 100 } } }
    )
  );
  const result = runCheck([
    '--layer=android',
    '--update',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    xml,
  ]);
  assert.equal(result.status, 1);
  assert.match(
    output(result),
    new RegExp(`${file}: lines 50% is below its floor of 90%`)
  );
  assert.equal(
    JSON.parse(fs.readFileSync(floors, 'utf8')).native.android[file].lines,
    90
  );
});

test('android scores a zero-total counter as 100%', () => {
  const root = androidRoot();
  fs.rmSync(path.join(root, 'packages'), { recursive: true, force: true });
  const xml = path.join(root, 'one.xml');
  fs.writeFileSync(
    xml,
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="0"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const file = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  const floors = path.join(root, 'floors.json');
  writeJson(floors, floorsFor({}, { ios: {}, android: {} }));
  const args = ['--layer=android', '--root', root, '--floors', floors];
  const recorded = runCheck([...args, '--update', '--report', xml]);
  assert.equal(recorded.status, 0, output(recorded));
  assert.deepEqual(
    JSON.parse(fs.readFileSync(floors, 'utf8')).native.android[file],
    { lines: 100, functions: 100 }
  );
  const checked = runCheck([...args, '--report', xml]);
  assert.equal(checked.status, 0, output(checked));
});

test('empty --report, --root, and --floors values are rejected', () => {
  for (const flag of ['--report', '--root', '--floors']) {
    const result = runCheck(['--layer=jest', `${flag}=`]);
    assert.equal(result.status, 1);
    assert.match(output(result), new RegExp(`${flag} expects a path`));
  }
});

test('--root=, --floors=, --report=, and a spaced --package select the jest inputs', () => {
  const root = jestFixture([['packages/a/src/index.ts', 1, 4]]);
  const report = path.join(root, 'pass.json');
  writeJson(report, {
    [path.resolve(root, 'packages/a/src/index.ts')]: summaryEntry(4, 4),
  });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  const result = runCheck([
    '--layer=jest',
    `--root=${root}`,
    `--floors=${floors}`,
    `--report=${report}`,
    '--package',
    '@stripe/a',
  ]);
  assert.equal(result.status, 0, output(result));
  assert.match(output(result), /@stripe\/a: measured/);
});

test('jest sums covered and total counts across a package before the percent', () => {
  const root = jestFixture([
    ['packages/a/src/one.ts', 1, 4],
    ['packages/a/src/two.ts', 3, 6],
  ]);
  const summaryPath = path.join(root, 'coverage/jest/coverage-summary.json');
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  const two = path.resolve(root, 'packages/a/src/two.ts');
  summary[`${path.join(root, 'packages/a')}/./src/two.ts`] = summary[two];
  delete summary[two];
  writeJson(summaryPath, summary);
  const floors = path.join(root, 'floors.json');
  const floorAt = (pct) =>
    writeJson(
      floors,
      floorsFor({
        '@stripe/a': {
          dir: 'packages/a',
          floor: { statements: pct, branches: pct, functions: pct, lines: pct },
        },
      })
    );
  const args = ['--layer=jest', '--root', root, '--floors', floors];
  floorAt(40);
  const pass = runCheck(args);
  assert.equal(pass.status, 0, output(pass));
  assert.equal(output(pass).includes('not measured'), false);
  floorAt(40.01);
  const fail = runCheck(args);
  assert.equal(fail.status, 1);
  assert.match(
    output(fail),
    /@stripe\/a: statements 40% is below its floor of 40\.01%/
  );
});

test('a JSON array jest report is an empty coverage report', () => {
  const root = jestFixture([['packages/a/src/index.ts', 4, 4]]);
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  const report = path.join(root, 'array.json');
  writeJson(report, [summaryEntry(1, 1)]);
  const result = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    '--report',
    report,
  ]);
  assert.equal(result.status, 1);
  assert.match(output(result), /empty coverage report .*array\.json/);
});

test('a floor without sources under --root fails and a null floor is skipped without a report', () => {
  const root = jestFixture([]);
  fs.rmSync(path.join(root, 'coverage'), { recursive: true });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: null },
      '@stripe/b': { dir: 'packages/b', floor: fullFloor },
    })
  );
  const args = ['--layer=jest', '--root', root, '--floors', floors];
  const failed = runCheck(args);
  assert.equal(failed.status, 1);
  assert.match(
    output(failed),
    /@stripe\/b: has a floor but no sources under packages\/b\/src/
  );
  assert.equal(output(failed).includes('missing coverage report'), false);

  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: null } })
  );
  const skipped = runCheck(args);
  assert.equal(skipped.status, 0, output(skipped));
  assert.match(
    output(skipped),
    /@stripe\/a: no sources under packages\/a\/src yet; no floor/
  );
});

test('jest checks react-native-coverage dependents and unlisted workspaces under --root', () => {
  const root = jestFixture([
    ['packages/a/src/index.ts', 4, 4],
    ['packages/c/src/index.ts', 4, 4],
  ]);
  writeJson(path.join(root, 'packages/b/package.json'), {
    name: '@stripe/b',
    dependencies: { 'react-native-coverage': '0.2.3' },
  });
  writeJson(path.join(root, 'packages/c/package.json'), { name: '@stripe/c' });
  const floors = path.join(root, 'floors.json');
  writeJson(
    floors,
    floorsFor({ '@stripe/a': { dir: 'packages/a', floor: fullFloor } })
  );
  const args = ['--layer=jest', '--root', root, '--floors', floors];
  const dependent =
    '@stripe/b: depends on react-native-coverage; only @stripe/react-native-test-harness may';
  const unlisted =
    '@stripe/c: packages/c/src has sources but no entry in tooling/test-harness/coverage-floors.json';

  const all = runCheck(args);
  assert.equal(all.status, 1);
  assert.equal(output(all).includes(dependent), true);
  assert.equal(output(all).includes(unlisted), true);

  const selected = runCheck([...args, '--package=@stripe/a']);
  assert.equal(selected.status, 1);
  assert.equal(output(selected).includes(dependent), true);
  assert.equal(output(selected).includes('@stripe/c'), false);
});

test('jest --base without --package compares every floor and logs declared exceptions', () => {
  const root = jestFixture([
    ['packages/a/src/index.ts', 4, 4],
    ['packages/b/src/index.ts', 4, 4],
  ]);
  const half = { statements: 50, branches: 50, functions: 50, lines: 50 };
  const ref = floorsTree(
    floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: fullFloor },
      '@stripe/b': { dir: 'packages/b', floor: half },
      '@stripe/gone': { dir: 'packages/gone', floor: half },
    })
  );
  const floors = path.join(root, 'floors.json');
  writeJson(floors, {
    ...floorsFor({
      '@stripe/a': { dir: 'packages/a', floor: half },
      '@stripe/b': { dir: 'packages/b', floor: half },
    }),
    scopeChanges: { '@stripe/b': 'b scope note' },
    floorResets: { '@stripe/b': 'b reset note' },
  });
  const result = runCheck([
    '--layer=jest',
    '--root',
    root,
    '--floors',
    floors,
    `--base=${ref}`,
  ]);
  assert.equal(result.status, 1);
  const text = output(result);
  assert.match(
    text,
    new RegExp(
      `@stripe/a: statements floor lowered from 100% \\(at ${ref}\\) to 50; add a "floorResets" entry`
    )
  );
  assert.match(
    text,
    /@stripe\/gone: removed from the measured packages compared with/
  );
  assert.match(text, /@stripe\/b: declared scope change \(b scope note\)/);
  assert.match(text, /@stripe\/b: declared floor reset \(b reset note\)/);
  assert.match(text, new RegExp(`compared floors with ${ref}`));
});

test('ios and android default to coverage/ios/unit.xcresult and coverage/android under --root', () => {
  const ios = iosRoot();
  fs.rmSync(path.join(ios, 'packages'), { recursive: true, force: true });
  const xcresult = path.join(ios, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(xcresult, { recursive: true });
  fs.writeFileSync(path.join(xcresult, 'Info.plist'), 'x');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
  const { argsFile } = fakeXcrun(bin, {
    targets: [
      {
        files: [
          xccovFile(ios, 'ios/Foo.swift', 1, 1, [
            { name: 'foo()', executionCount: 1 },
          ]),
        ],
      },
    ],
  });
  const iosFloors = path.join(ios, 'floors.json');
  writeJson(
    iosFloors,
    floorsFor({}, { ios: { 'ios/Foo.swift': fullFloor }, android: {} })
  );
  const iosResult = runCheck(
    ['--layer=ios', '--root', ios, '--floors', iosFloors],
    { bin }
  );
  assert.equal(iosResult.status, 0, output(iosResult));
  assert.equal(
    fs.readFileSync(argsFile, 'utf8'),
    `xccov\nview\n--report\n--json\n${xcresult}\n`
  );

  const android = androidRoot();
  fs.rmSync(path.join(android, 'packages'), { recursive: true, force: true });
  const file = 'android/src/main/java/com/reactnativestripesdk/Foo.kt';
  writeJson(
    path.join(android, 'floors.json'),
    floorsFor({}, { ios: {}, android: { [file]: fullFloor } })
  );
  const androidArgs = [
    '--layer=android',
    '--root',
    android,
    '--floors',
    path.join(android, 'floors.json'),
  ];
  const missing = runCheck(androidArgs);
  assert.equal(missing.status, 1);
  assert.match(
    output(missing),
    new RegExp(
      `missing coverage report ${path.join(android, 'coverage/android')}`
    )
  );
  fs.mkdirSync(path.join(android, 'coverage/android'), { recursive: true });
  fs.writeFileSync(
    path.join(android, 'coverage/android/stripe_stripe-react-native.xml'),
    jacoco([
      {
        packageName: 'com/reactnativestripesdk',
        sourceName: 'Foo.kt',
        counters: [
          { attrs: 'type="LINE" missed="0" covered="1"' },
          { attrs: 'type="METHOD" missed="0" covered="1"' },
        ],
      },
    ])
  );
  const androidResult = runCheck(androidArgs);
  assert.equal(androidResult.status, 0, output(androidResult));
});

test('native --base is skipped when the report is missing or empty', () => {
  const lowered = (layer, file) => {
    const ref = floorsTree(
      floorsFor({}, { ios: {}, android: {}, [layer]: { [file]: fullFloor } })
    );
    return {
      ref,
      floors: floorsFor(
        {},
        {
          ios: {},
          android: {},
          [layer]: { [file]: { lines: 10, functions: 10 } },
        }
      ),
    };
  };
  const ios = iosRoot();
  const iosCase = lowered('ios', 'ios/Foo.swift');
  writeJson(path.join(ios, 'floors.json'), iosCase.floors);
  const iosResult = runCheck([
    '--layer=ios',
    '--root',
    ios,
    '--floors',
    path.join(ios, 'floors.json'),
    '--report',
    path.join(ios, 'missing.xcresult'),
    '--base',
    iosCase.ref,
  ]);
  assert.equal(iosResult.status, 1);
  assert.match(output(iosResult), /missing coverage report/);
  assert.equal(output(iosResult).includes('floor lowered'), false);

  const android = androidRoot();
  const androidCase = lowered(
    'android',
    'android/src/main/java/com/reactnativestripesdk/Foo.kt'
  );
  writeJson(path.join(android, 'floors.json'), androidCase.floors);
  const emptyDir = path.join(android, 'empty');
  fs.mkdirSync(emptyDir);
  const androidResult = runCheck([
    '--layer=android',
    '--root',
    android,
    '--floors',
    path.join(android, 'floors.json'),
    '--report',
    emptyDir,
    '--base',
    androidCase.ref,
  ]);
  assert.equal(androidResult.status, 1);
  assert.match(output(androidResult), /empty coverage report/);
  assert.equal(output(androidResult).includes('floor lowered'), false);
});

test('native --base rejects a removed floor and a floorResets entry copied from the base', () => {
  const cases = [
    {
      layer: 'ios',
      file: 'ios/Foo.swift',
      gone: 'ios/Gone.swift',
      setup() {
        const root = iosRoot();
        fs.rmSync(path.join(root, 'packages'), {
          recursive: true,
          force: true,
        });
        const report = path.join(root, 'unit.xcresult');
        fs.mkdirSync(report);
        fs.writeFileSync(path.join(report, 'Info.plist'), 'x');
        const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'xcrun-'));
        fakeXcrun(bin, {
          targets: [
            {
              files: [
                xccovFile(root, 'ios/Foo.swift', 1, 1, [
                  { name: 'foo()', executionCount: 1 },
                ]),
              ],
            },
          ],
        });
        return { root, report, bin };
      },
    },
    {
      layer: 'android',
      file: 'android/src/main/java/com/reactnativestripesdk/Foo.kt',
      gone: 'android/src/main/java/com/reactnativestripesdk/Gone.kt',
      setup() {
        const root = androidRoot();
        fs.rmSync(path.join(root, 'packages'), {
          recursive: true,
          force: true,
        });
        const report = path.join(root, 'one.xml');
        fs.writeFileSync(
          report,
          jacoco([
            {
              packageName: 'com/reactnativestripesdk',
              sourceName: 'Foo.kt',
              counters: [
                { attrs: 'type="LINE" missed="0" covered="1"' },
                { attrs: 'type="METHOD" missed="0" covered="1"' },
              ],
            },
          ])
        );
        return { root, report };
      },
    },
  ];
  for (const { layer, file, gone, setup } of cases) {
    const { root, report, bin } = setup();
    const floorResets = {
      [file]: 'rebaselined earlier',
      '@stripe/a': 'jest reset at the base',
    };
    const native = (record) => ({ ios: {}, android: {}, [layer]: record });
    const ref = floorsTree({
      ...floorsFor(
        {},
        native({ [file]: fullFloor, [gone]: { lines: 50, functions: 40 } })
      ),
      floorResets,
    });
    const floors = path.join(root, 'floors.json');
    writeJson(floors, {
      ...floorsFor({}, native({ [file]: fullFloor })),
      floorResets,
    });
    const result = runCheck(
      [
        `--layer=${layer}`,
        '--root',
        root,
        '--floors',
        floors,
        '--report',
        report,
        '--base',
        ref,
      ],
      { bin }
    );
    assert.equal(result.status, 1, layer);
    const failures = output(result)
      .split('\n')
      .filter((line) => line.startsWith('  - '))
      .map((line) => line.slice(4));
    assert.deepEqual(failures, [
      `${gone}: lines floor lowered from 50% (at ${ref}) to none; add a "floorResets" entry with the reason if this reset is intended`,
      `${gone}: functions floor lowered from 40% (at ${ref}) to none; add a "floorResets" entry with the reason if this reset is intended`,
      `${file}: "floorResets" entry is already at ${ref}; remove it`,
    ]);
  }
});

test('--update runs prettier only on the canonical floors file', () => {
  const root = fs.realpathSync(
    jestFixture([['packages/a/src/index.ts', 1, 2]])
  );
  writeJson(path.join(root, 'coverage/jest/coverage-summary.json'), {
    [path.join(root, 'packages/a/src/index.ts')]: summaryEntry(1, 2),
  });
  const scripts = path.join(root, 'tooling/test-harness/scripts');
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  for (const name of [
    'coverage-check.mjs',
    'coverage-math.mjs',
    'jest-coverage-lib.mjs',
    'native-coverage-lib.mjs',
  ]) {
    fs.copyFileSync(
      path.join(path.dirname(checkScript), name),
      path.join(scripts, name)
    );
  }
  fs.copyFileSync(
    path.join(repoRoot, 'scripts/test-unit-android.mjs'),
    path.join(root, 'scripts/test-unit-android.mjs')
  );
  const unrecorded = floorsFor({
    '@stripe/a': { dir: 'packages/a', floor: null },
  });
  const canonical = path.join(
    root,
    'tooling/test-harness/coverage-floors.json'
  );
  writeJson(canonical, unrecorded);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-bin-'));
  const marker = path.join(bin, 'yarn-args');
  fs.writeFileSync(
    path.join(bin, 'yarn'),
    `#!/bin/sh\n{ pwd -P; printf '%s\\n' "$@"; } > "${marker}"\n`,
    { mode: 0o755 }
  );
  const run = (args) =>
    spawnSync(
      process.execPath,
      [
        path.join(scripts, 'coverage-check.mjs'),
        '--layer=jest',
        '--update',
        ...args,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        },
      }
    );

  const elsewhere = path.join(root, 'floors.json');
  writeJson(elsewhere, unrecorded);
  const temp = run(['--root', root, '--floors', elsewhere]);
  assert.equal(temp.status, 0, output(temp));
  assert.equal(
    JSON.parse(fs.readFileSync(elsewhere, 'utf8')).packages['@stripe/a'].floor
      .statements,
    50
  );
  assert.equal(fs.existsSync(marker), false);

  const result = run(['--root', root]);
  assert.equal(result.status, 0, output(result));
  assert.equal(
    JSON.parse(fs.readFileSync(canonical, 'utf8')).packages['@stripe/a'].floor
      .statements,
    50
  );
  assert.equal(
    fs.readFileSync(marker, 'utf8'),
    `${root}\nprettier\n--write\ntooling/test-harness/coverage-floors.json\n`
  );
});
