import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fromBasisPoints,
  istanbulPercent,
  METRICS,
  toBasisPoints,
} from './coverage-math.mjs';
import {
  checkNativeAgainstBase,
  checkNativeCoverage,
} from './native-coverage-lib.mjs';

export { fromBasisPoints, METRICS, toBasisPoints };
export const FLOORS_PATH = 'tooling/test-harness/coverage-floors.json';
const LAYERS = ['jest', 'ios', 'android'];
const DEFAULT_EXCLUDE = [
  'src/specs/**',
  '**/__tests__/**',
  '**/__fixtures__/**',
  '**/__mocks__/**',
  '**/*.d.ts',
];

const harnessDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const repoRoot = path.resolve(harnessDir, '../..');
const floorsFile = path.join(repoRoot, FLOORS_PATH);

function optionValue(argv, index, flag) {
  if (argv[index] === flag) return argv[index + 1] ?? '';
  return argv[index].slice(flag.length + 1);
}

function optionConsumesNext(argv, index, flag) {
  return argv[index] === flag;
}

function parseArgs(argv) {
  const args = {
    update: false,
    base: process.env.COVERAGE_FLOORS_BASE || '',
    packages: null,
    layer: '',
    report: '',
    xcresult: '',
    root: '',
    floors: '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--update') {
      args.update = true;
    } else if (argv[i] === '--base' || argv[i].startsWith('--base=')) {
      args.base = optionValue(argv, i, '--base');
      if (optionConsumesNext(argv, i, '--base')) i += 1;
    } else if (argv[i] === '--layer' || argv[i].startsWith('--layer=')) {
      args.layer = optionValue(argv, i, '--layer');
      if (optionConsumesNext(argv, i, '--layer')) i += 1;
      if (!LAYERS.includes(args.layer)) {
        throw new Error('--layer expects jest, ios, or android');
      }
    } else if (argv[i] === '--report' || argv[i].startsWith('--report=')) {
      args.report = optionValue(argv, i, '--report');
      if (optionConsumesNext(argv, i, '--report')) i += 1;
      if (!args.report) throw new Error('--report expects a path');
    } else if (argv[i] === '--xcresult' || argv[i].startsWith('--xcresult=')) {
      args.xcresult = optionValue(argv, i, '--xcresult');
      if (optionConsumesNext(argv, i, '--xcresult')) i += 1;
      if (!args.xcresult) throw new Error('--xcresult expects a path');
    } else if (argv[i] === '--root' || argv[i].startsWith('--root=')) {
      args.root = optionValue(argv, i, '--root');
      if (optionConsumesNext(argv, i, '--root')) i += 1;
      if (!args.root) throw new Error('--root expects a path');
    } else if (argv[i] === '--floors' || argv[i].startsWith('--floors=')) {
      args.floors = optionValue(argv, i, '--floors');
      if (optionConsumesNext(argv, i, '--floors')) i += 1;
      if (!args.floors) throw new Error('--floors expects a path');
    } else if (argv[i] === '--package' || argv[i].startsWith('--package=')) {
      const value = optionValue(argv, i, '--package');
      if (optionConsumesNext(argv, i, '--package')) i += 1;
      const names = value.split(',').filter(Boolean);
      if (!names.length) {
        throw new Error('--package expects a workspace package name');
      }
      args.packages ??= [];
      args.packages.push(...names);
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  if (!args.layer) throw new Error('--layer expects jest, ios, or android');
  if (args.xcresult && args.layer !== 'ios') {
    throw new Error('--xcresult is only valid with --layer ios');
  }
  return args;
}

export function readFloors(text) {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed.packages !== 'object') {
    throw new Error(`${FLOORS_PATH} must have a "packages" object`);
  }
  parsed.unmeasured ??= {};
  parsed.scopeChanges ??= {};
  parsed.floorResets ??= {};
  parsed.native ??= {};
  parsed.native.ios ??= {};
  parsed.native.android ??= {};
  return parsed;
}

function readManifest(root, dir) {
  return JSON.parse(
    fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8')
  );
}

// The root workspace plus every directory matched by its "workspaces" globs.
function workspaces(root) {
  const result = [{ name: readManifest(root, '.').name, dir: '.' }];
  for (const pattern of readManifest(root, '.').workspaces ?? []) {
    const parent = pattern.replace(/\/\*$/, '');
    const parentDir = path.join(root, parent);
    if (!pattern.endsWith('/*') || !fs.existsSync(parentDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(parentDir).sort()) {
      const dir = path.posix.join(parent, entry);
      if (fs.existsSync(path.join(root, dir, 'package.json'))) {
        result.push({ name: readManifest(root, dir).name, dir });
      }
    }
  }
  return result;
}

function walkFiles(dir, visit) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, visit);
    else visit(full);
  }
}

// Every .ts or .tsx file under <dir>/src, relative to <dir>. Each package's
// src tree is walked once per process.
const sourceScans = new Map();

function scanSources(root, dir) {
  const packageDir = path.join(root, dir);
  let files = sourceScans.get(packageDir);
  if (!files) {
    files = [];
    walkFiles(path.join(packageDir, 'src'), (full) => {
      const rel = path.relative(packageDir, full).split(path.sep).join('/');
      if (/\.tsx?$/.test(rel) && !rel.endsWith('.d.ts')) files.push(rel);
    });
    sourceScans.set(packageDir, files);
  }
  return files;
}

function hasSourcesIn(root, dir) {
  return scanSources(root, dir).length > 0;
}

export function hasSources(dir) {
  return hasSourcesIn(repoRoot, dir);
}

function compileGlob(glob) {
  const expression = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE::/g, '.*');
  return new RegExp(`^${expression}$`);
}

export function collectCoverageFromPatterns(floors) {
  const patterns = [];
  for (const pkg of Object.values(floors.packages ?? {})) {
    const prefix = pkg.dir === '.' ? '' : `${pkg.dir}/`;
    patterns.push(`${prefix}src/**/*.{ts,tsx}`);
    for (const glob of [...DEFAULT_EXCLUDE, ...(pkg.exclude ?? [])]) {
      patterns.push(`!${prefix}${glob}`);
    }
  }
  return patterns;
}

function listPackageSources(root, pkg) {
  const excludes = [...DEFAULT_EXCLUDE, ...(pkg.exclude ?? [])].map(
    compileGlob
  );
  return scanSources(root, pkg.dir)
    .filter((rel) => !excludes.some((glob) => glob.test(rel)))
    .map((rel) => path.posix.join(pkg.dir, rel))
    .sort();
}

function readJestSummary(reportPath) {
  if (!fs.existsSync(reportPath)) {
    return { error: `missing coverage report ${reportPath}` };
  }
  const text = fs.readFileSync(reportPath, 'utf8').trim();
  if (!text) return { error: `empty coverage report ${reportPath}` };
  let summary;
  try {
    summary = JSON.parse(text);
  } catch {
    return { error: `coverage report ${reportPath} is not valid JSON` };
  }
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
    return { error: `empty coverage report ${reportPath}` };
  }
  const files = Object.keys(summary).filter((key) => key !== 'total');
  if (files.length === 0) {
    return { error: `empty coverage report ${reportPath}` };
  }
  return { summary };
}

function summaryEntry(summary, root, rel) {
  const abs = path.resolve(root, rel);
  if (summary[abs]) return summary[abs];
  for (const key of Object.keys(summary)) {
    if (key === 'total') continue;
    if (path.resolve(key) === abs) return summary[key];
  }
  return null;
}

function aggregateSummary(summary, root, files) {
  const totals = Object.fromEntries(
    METRICS.map((metric) => [metric, { covered: 0, total: 0 }])
  );
  for (const rel of files) {
    const entry = summaryEntry(summary, root, rel);
    for (const metric of METRICS) {
      totals[metric].covered += entry[metric].covered;
      totals[metric].total += entry[metric].total;
    }
  }
  return Object.fromEntries(
    METRICS.map((metric) => [
      metric,
      toBasisPoints(
        istanbulPercent(totals[metric].covered, totals[metric].total)
      ),
    ])
  );
}

function baseFloors(ref) {
  try {
    const text = execFileSync('git', ['show', `${ref}:${FLOORS_PATH}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return readFloors(text);
  } catch (error) {
    const stderr = String(error.stderr ?? '');
    if (/does not exist|exists on disk, but not in/.test(stderr)) {
      console.log(`[coverage] ${FLOORS_PATH} is new relative to ${ref}`);
      return readFloors('{"packages": {}}');
    }
    throw new Error(`Cannot read ${FLOORS_PATH} at ${ref}: ${stderr.trim()}`);
  }
}

// react-native-coverage belongs in the harness only. Autolinking would ship
// its native module to any app that installs a package depending on it.
export function coverageDependentsFromManifests(manifests) {
  return manifests
    .filter((pkg) => pkg.name !== '@stripe/react-native-test-harness')
    .filter((pkg) =>
      [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ].some((field) => pkg[field]?.['react-native-coverage'] != null)
    )
    .map((pkg) => pkg.name);
}

function coverageDependents(root, all) {
  return coverageDependentsFromManifests(
    all.map(({ dir }) => readManifest(root, dir))
  );
}

export function checkWorkspacesListed(
  all,
  floors,
  args,
  failures,
  root = repoRoot
) {
  const dirs = new Map(all.map(({ name, dir }) => [name, dir]));
  for (const [name, pkg] of Object.entries(floors.packages)) {
    if (!dirs.has(name)) {
      failures.push(
        `${name}: listed in "packages" but is not a workspace; fix the name or remove the entry`
      );
    } else if (pkg.dir !== dirs.get(name)) {
      failures.push(
        `${name}: "dir" is ${pkg.dir} but the workspace is at ${dirs.get(name)}`
      );
    }
  }
  for (const name of Object.keys(floors.unmeasured)) {
    if (!dirs.has(name)) {
      failures.push(
        `${name}: listed in "unmeasured" but is not a workspace; fix the name or remove the entry`
      );
    }
  }
  for (const { name, dir } of all) {
    if (floors.packages[name] || floors.unmeasured[name]) {
      continue;
    }
    if (!hasSourcesIn(root, dir)) {
      continue;
    }
    if (args.update) {
      floors.packages[name] = { dir, floor: null };
      console.log(`[coverage] ${name}: added to ${FLOORS_PATH}`);
    } else {
      failures.push(
        `${name}: ${dir}/src has sources but no entry in ${FLOORS_PATH}; run \`bash ./scripts/coverage floors:update\` to record its baseline`
      );
    }
  }
  for (const [name, reason] of Object.entries(floors.unmeasured)) {
    console.log(`[coverage] ${name}: not measured (${reason})`);
  }
}

export function checkPackage(name, pkg, args, failures, measureFn) {
  const root = args.root ? path.resolve(args.root) : repoRoot;
  if (!hasSourcesIn(root, pkg.dir)) {
    if (pkg.floor != null) {
      failures.push(`${name}: has a floor but no sources under ${pkg.dir}/src`);
    } else {
      console.log(
        `\n[coverage] ${name}: no sources under ${pkg.dir}/src yet; no floor`
      );
    }
    return;
  }
  const measured = measureFn(name, pkg);
  const measuredPct = Object.fromEntries(
    METRICS.map((m) => [m, fromBasisPoints(measured[m])])
  );
  if (pkg.floor == null) {
    if (args.update) {
      pkg.floor = measuredPct;
      console.log(
        `[coverage] ${name}: recorded baseline floor ${JSON.stringify(pkg.floor)}`
      );
      return;
    }
    failures.push(
      `${name}: has sources but no floor; run \`bash ./scripts/coverage floors:update\` to record its baseline`
    );
    return;
  }
  for (const metric of METRICS) {
    const floor = toBasisPoints(pkg.floor[metric]);
    const value = measured[metric];
    if (value < floor) {
      failures.push(
        `${name}: ${metric} ${fromBasisPoints(value)}% is below its floor of ${fromBasisPoints(floor)}%`
      );
    } else if (args.update && value > floor) {
      pkg.floor[metric] = fromBasisPoints(value);
      console.log(
        `[coverage] ${name}: raised ${metric} floor ${fromBasisPoints(floor)}% -> ${pkg.floor[metric]}%`
      );
    }
  }
  console.log(
    `[coverage] ${name}: measured ${JSON.stringify(measuredPct)} floor ${JSON.stringify(pkg.floor)}`
  );
}

// A scope change (dropped package, new exclude, changed dir) passes only when
// this change names it in "scopeChanges". A lowered floor passes only when
// this change names it in "floorResets". An entry already present at the base
// is stale: it would let later changes repeat the exception unreviewed.
export function checkAgainstBase(floors, base, ref, failures) {
  const scopeChanges = floors.scopeChanges ?? {};
  const baseScopeChanges = base.scopeChanges ?? {};
  const floorResets = floors.floorResets ?? {};
  const baseFloorResets = base.floorResets ?? {};
  const freshReason = (current, previous, name) => {
    const reason = current[name];
    return reason != null && previous[name] !== reason;
  };
  const declared = (name) => freshReason(scopeChanges, baseScopeChanges, name);
  const narrowed = (name, message) => {
    if (declared(name)) {
      console.log(
        `[coverage] ${name}: ${message} (declared: ${scopeChanges[name]})`
      );
    } else {
      failures.push(
        `${name}: ${message} compared with ${ref}; add a "scopeChanges" entry with the reason if this is intended`
      );
    }
  };

  for (const [name, basePkg] of Object.entries(base.packages)) {
    const pkg = floors.packages[name];
    if (!pkg) {
      narrowed(name, 'removed from the measured packages');
      continue;
    }
    if (pkg.dir !== basePkg.dir) {
      narrowed(name, `dir changed from ${basePkg.dir} to ${pkg.dir}`);
    }
    const baseExclude = new Set(basePkg.exclude ?? []);
    const added = (pkg.exclude ?? []).filter((glob) => !baseExclude.has(glob));
    if (added.length > 0) {
      narrowed(name, `exclude gained ${added.join(', ')}`);
    }
    for (const metric of METRICS) {
      const before = basePkg.floor?.[metric];
      const after = pkg.floor?.[metric];
      if (
        before != null &&
        (after == null || toBasisPoints(after) < toBasisPoints(before))
      ) {
        const message = `${metric} floor lowered from ${before}% (at ${ref}) to ${after ?? 'none'}`;
        if (freshReason(floorResets, baseFloorResets, name)) {
          console.log(
            `[coverage] ${name}: ${message} (declared: ${floorResets[name]})`
          );
        } else {
          failures.push(
            `${name}: ${message}; add a "floorResets" entry with the reason if this reset is intended`
          );
        }
      }
    }
  }
  for (const [name, reason] of Object.entries(scopeChanges)) {
    if (baseScopeChanges[name] === reason) {
      failures.push(
        `${name}: "scopeChanges" entry is already at ${ref}; remove it`
      );
    }
  }
  for (const [name, reason] of Object.entries(floorResets)) {
    if (baseFloorResets[name] === reason) {
      failures.push(
        `${name}: "floorResets" entry is already at ${ref}; remove it`
      );
    }
  }
  console.log(`[coverage] compared floors with ${ref}`);
}

function reportPathFor(root, layer, override) {
  if (override) return path.resolve(override);
  if (layer === 'jest')
    return path.join(root, 'coverage/jest/coverage-summary.json');
  if (layer === 'ios') return path.join(root, 'coverage/ios/unit.xcresult');
  return path.join(root, 'coverage/android');
}

function packageMeasure(root, summary, pkg) {
  const files = listPackageSources(root, pkg);
  if (files.length === 0) {
    return {
      missing: [],
      measured: Object.fromEntries(METRICS.map((metric) => [metric, 0])),
    };
  }
  const missing = files.filter((file) => !summaryEntry(summary, root, file));
  return {
    missing,
    measured: missing.length ? null : aggregateSummary(summary, root, files),
  };
}

function runJestChecks(args, root, floors, failures) {
  const all = workspaces(root);
  failures.push(
    ...coverageDependents(root, all).map(
      (name) =>
        `${name}: depends on react-native-coverage; only @stripe/react-native-test-harness may`
    )
  );
  const checkArgs = { ...args, root };
  const selectedNames = args.packages;
  if (!selectedNames) {
    checkWorkspacesListed(all, floors, checkArgs, failures, root);
    for (const [name, reason] of Object.entries(floors.scopeChanges)) {
      console.log(`[coverage] ${name}: declared scope change (${reason})`);
    }
    for (const [name, reason] of Object.entries(floors.floorResets)) {
      console.log(`[coverage] ${name}: declared floor reset (${reason})`);
    }
  }
  const entries = selectedNames
    ? selectedNames.map((name) => [name, floors.packages[name]])
    : Object.entries(floors.packages);
  const needsReport = entries.some(
    ([, pkg]) => pkg && hasSourcesIn(root, pkg.dir)
  );
  let summary = null;
  if (needsReport) {
    const loaded = readJestSummary(reportPathFor(root, 'jest', args.report));
    if (loaded.error) {
      failures.push(loaded.error);
      return;
    }
    summary = loaded.summary;
  }
  for (const [name, pkg] of entries) {
    if (!pkg) {
      failures.push(
        `${name}: no entry in ${FLOORS_PATH}; --package checks one recorded floor`
      );
      continue;
    }
    if (!hasSourcesIn(root, pkg.dir)) {
      checkPackage(name, pkg, checkArgs, failures, () => {
        throw new Error(`${name}: measure called without sources`);
      });
      continue;
    }
    const { missing, measured } = packageMeasure(root, summary, pkg);
    if (missing.length) {
      for (const file of missing) failures.push(`${file}: not measured`);
      continue;
    }
    checkPackage(name, pkg, checkArgs, failures, () => measured);
  }
  if (args.base) {
    const base = baseFloors(args.base);
    if (selectedNames) {
      const selected = (record) =>
        Object.fromEntries(
          Object.entries(record ?? {}).filter(([name]) =>
            selectedNames.includes(name)
          )
        );
      const only = (record) => ({
        packages: selected(record.packages),
        scopeChanges: selected(record.scopeChanges),
        floorResets: selected(record.floorResets),
      });
      checkAgainstBase(only(floors), only(base), args.base, failures);
    } else {
      checkAgainstBase(floors, base, args.base, failures);
    }
  }
}

export function runCoverageChecks(argv) {
  const args = parseArgs(argv);
  const root = args.root ? path.resolve(args.root) : repoRoot;
  const floorsPath = args.floors
    ? path.resolve(args.floors)
    : path.join(root, FLOORS_PATH);
  const floors = readFloors(fs.readFileSync(floorsPath, 'utf8'));
  const original = JSON.stringify(floors);
  const failures = [];
  if (args.layer === 'jest') {
    runJestChecks(args, root, floors, failures);
  } else {
    const report = reportPathFor(
      root,
      args.layer,
      args.xcresult ? path.resolve(root, args.xcresult) : args.report
    );
    failures.push(
      ...checkNativeCoverage({
        layer: args.layer,
        root,
        reportPath: report,
        floors,
        update: args.update,
      })
    );
    const reportMissing = failures.some(
      (failure) =>
        failure.startsWith('missing coverage report') ||
        failure.startsWith('empty coverage report')
    );
    if (args.base && !reportMissing) {
      checkNativeAgainstBase(
        floors,
        baseFloors(args.base),
        args.base,
        args.layer,
        failures
      );
    }
  }
  if (JSON.stringify(floors) !== original) {
    fs.writeFileSync(floorsPath, `${JSON.stringify(floors, null, 2)}\n`);
    if (path.resolve(floorsPath) === path.resolve(floorsFile)) {
      spawnSync('yarn', ['prettier', '--write', FLOORS_PATH], {
        cwd: repoRoot,
        stdio: 'inherit',
      });
    }
    console.log(`[coverage] updated ${floorsPath}`);
  }
  return failures;
}
