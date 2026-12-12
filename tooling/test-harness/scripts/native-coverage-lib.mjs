import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { androidUnitInvocation } from '../../../scripts/test-unit-android.mjs';
import {
  fromBasisPoints,
  istanbulPercent,
  toBasisPoints,
} from './coverage-math.mjs';

const IOS_EXT = new Set(['.swift', '.m', '.mm']);
const ANDROID_EXT = new Set(['.kt', '.java']);
const NATIVE_METRICS = ['lines', 'functions'];

function relPosix(root, full) {
  return path.relative(root, full).split(path.sep).join('/');
}

function walk(dir, root, files, accept) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'Tests' || entry.name === 'Test') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, root, files, accept);
    } else if (accept(entry.name)) {
      files.push(relPosix(root, full));
    }
  }
}

export function listNativeSources(root, layer) {
  const files = [];
  if (layer === 'ios') {
    const accept = (name) => IOS_EXT.has(path.extname(name));
    walk(path.join(root, 'ios'), root, files, accept);
    const packages = path.join(root, 'packages');
    if (fs.existsSync(packages)) {
      for (const entry of fs.readdirSync(packages).sort()) {
        walk(path.join(packages, entry, 'ios'), root, files, accept);
      }
    }
  } else if (layer === 'android') {
    const accept = (name) => ANDROID_EXT.has(path.extname(name));
    const modules = androidUnitInvocation(root).modules;
    for (const mod of modules) {
      walk(path.join(mod.projectDir, 'src', 'main'), root, files, accept);
    }
    // Core Android sources are measured via the legacy module Jacoco report
    // (classFileCollection + sources merged in android/build.gradle).
    if (modules.some((mod) => mod.project === ':stripe_stripe-react-native')) {
      walk(
        path.join(root, 'packages/core/android/src/main'),
        root,
        files,
        accept
      );
    }
  } else {
    throw new Error(`--layer expects jest, ios, or android`);
  }
  // The legacy core walk repeats paths already taken from that unit module.
  const unique = [...new Set(files)];
  return unique.sort();
}

function readXccovJson(reportPath, xcrun = defaultXcrun) {
  if (!fs.existsSync(reportPath)) {
    return { error: `missing coverage report ${reportPath}` };
  }
  let stat;
  try {
    stat = fs.statSync(reportPath);
  } catch {
    return { error: `missing coverage report ${reportPath}` };
  }
  if (!stat.isDirectory() || fs.readdirSync(reportPath).length === 0) {
    return { error: `empty coverage report ${reportPath}` };
  }
  const result = xcrun(reportPath);
  if (!result || result.status == null) {
    const detail = result?.error?.message ?? 'unknown';
    return { error: `xcrun xccov failed for ${reportPath} (${detail})` };
  }
  if (result.status !== 0) {
    return {
      error: `xcrun xccov failed for ${reportPath} (exit ${result.status})`,
    };
  }
  const text = String(result.stdout ?? '').trim();
  if (!text) return { error: `empty coverage report ${reportPath}` };
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { error: `coverage report ${reportPath} is not valid JSON` };
  }
  const files = [];
  collectXccovFiles(json, files);
  if (files.length === 0) {
    return { error: `empty coverage report ${reportPath}` };
  }
  return { files };
}

const XCCOV_MAX_BUFFER = 64 * 1024 * 1024;

function defaultXcrun(reportPath) {
  return spawnSync(
    'xcrun',
    ['xccov', 'view', '--report', '--json', reportPath],
    { encoding: 'utf8', maxBuffer: XCCOV_MAX_BUFFER }
  );
}

function collectXccovFiles(node, files) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectXccovFiles(item, files);
    return;
  }
  if (
    typeof node.path === 'string' &&
    (node.executableLines != null || node.coveredLines != null)
  ) {
    files.push(node);
  }
  for (const value of Object.values(node)) collectXccovFiles(value, files);
}

function canonicalPath(full) {
  try {
    return fs.realpathSync.native(full);
  } catch {
    return path.resolve(full);
  }
}

function toRelativeReportPath(root, filePath) {
  // xccov uses /private/var/... while mktemp worktrees often sit at /var/...
  // without the prefix. Node's path.relative does not treat them as equal.
  const canonicalRoot = canonicalPath(root);
  const abs = path.isAbsolute(filePath)
    ? canonicalPath(filePath)
    : canonicalPath(path.join(root, filePath));
  const rel = path.relative(canonicalRoot, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

function reportRelativePath(root, filePath, scope) {
  const rel = toRelativeReportPath(root, filePath);
  if (rel) return rel;
  // A unit xcresult records absolute paths from the tree that built it.
  // Coverage checks run from a package branch, so the same repo-relative file is
  // outside that root. Match the source path, and keep the longest one
  // when a shorter source path is a suffix of a longer one.
  const normalized = filePath.split(path.sep).join('/');
  const matches = scope.filter((item) => normalized.endsWith(`/${item}`));
  if (matches.length === 0) return null;
  const longest = Math.max(...matches.map((item) => item.length));
  const best = matches.filter((item) => item.length === longest);
  return best.length === 1 ? best[0] : null;
}

function indexXccovFiles(root, files, scope) {
  const byPath = new Map();
  for (const file of files) {
    const rel = reportRelativePath(root, file.path, scope);
    if (!rel) continue;
    const current = byPath.get(rel);
    const executable = Number(file.executableLines ?? 0);
    if (!current || executable > current.executableLines) {
      byPath.set(rel, file);
    }
  }
  return byPath;
}

function xccovPercents(file) {
  const lines = istanbulPercent(
    Number(file.coveredLines ?? 0),
    Number(file.executableLines ?? 0)
  );
  if (!Array.isArray(file.functions)) {
    return { lines, functions: null };
  }
  const covered = file.functions.filter(
    (fn) => Number(fn.executionCount ?? 0) > 0
  ).length;
  return {
    lines,
    functions: istanbulPercent(covered, file.functions.length),
  };
}

function readJacocoReports(reportPath) {
  if (!fs.existsSync(reportPath)) {
    return { error: `missing coverage report ${reportPath}` };
  }
  const stat = fs.statSync(reportPath);
  const xmlFiles = [];
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(reportPath).sort()) {
      if (name.endsWith('.xml')) xmlFiles.push(path.join(reportPath, name));
    }
  } else if (reportPath.endsWith('.xml')) {
    xmlFiles.push(reportPath);
  }
  if (xmlFiles.length === 0) {
    return { error: `empty coverage report ${reportPath}` };
  }
  const sources = [];
  for (const file of xmlFiles) {
    const text = fs.readFileSync(file, 'utf8').trim();
    if (!text) return { error: `empty coverage report ${file}` };
    const parsed = parseJacoco(text);
    if (parsed.length === 0) return { error: `empty coverage report ${file}` };
    sources.push(...parsed);
  }
  return { sources };
}

function parseJacoco(xml) {
  const sources = [];
  const packageRe = /<package\b([^>]*)>([\s\S]*?)<\/package>/g;
  for (const match of xml.matchAll(packageRe)) {
    const packageName = attrs(match[1]).name ?? '';
    const sourceRe = /<sourcefile\b([^>]*)>([\s\S]*?)<\/sourcefile>/g;
    for (const source of match[2].matchAll(sourceRe)) {
      const sourceName = attrs(source[1]).name;
      if (!sourceName) continue;
      const counters = {};
      for (const counter of source[2].matchAll(/<counter\b([^>]*)\/>/g)) {
        const values = attrs(counter[1]);
        if (values.type === 'LINE' || values.type === 'METHOD') {
          counters[values.type] = {
            covered: Number(values.covered ?? 0),
            total: Number(values.covered ?? 0) + Number(values.missed ?? 0),
          };
        }
      }
      sources.push({ packageName, sourceName, counters });
    }
  }
  return sources;
}

function attrs(text) {
  return Object.fromEntries(
    [...text.matchAll(/([\w:]+)="([^"]*)"/g)].map((match) => [
      match[1],
      match[2],
    ])
  );
}

function declaredPackage(text) {
  const match = text.match(/^package\s+([A-Za-z0-9_.]+)/m);
  return match ? match[1].replaceAll('.', '/') : null;
}

function indexJacocoSources(root, scopeFiles, sources) {
  const byDeclared = new Map();
  const undeclared = [];
  for (const rel of scopeFiles) {
    const fileName = rel.split('/').pop();
    const pkg = declaredPackage(fs.readFileSync(path.join(root, rel), 'utf8'));
    if (!pkg) {
      undeclared.push(rel);
      continue;
    }
    const key = `${pkg}/${fileName}`;
    const found = byDeclared.get(key);
    if (found) found.push(rel);
    else byDeclared.set(key, [rel]);
  }
  const byPath = new Map();
  const ambiguous = [];
  for (const source of sources) {
    const suffix = `${source.packageName}/${source.sourceName}`.replace(
      /^\/+/,
      ''
    );
    const matches = [
      ...(byDeclared.get(suffix) ?? []),
      ...undeclared.filter((rel) => rel.endsWith(suffix)),
    ];
    if (matches.length !== 1) {
      if (matches.length > 1) ambiguous.push(suffix);
      continue;
    }
    byPath.set(matches[0], source.counters);
  }
  return { byPath, ambiguous };
}

function freshReason(current, previous, name) {
  const reason = current[name];
  return reason != null && previous[name] !== reason;
}

// LLVM may omit profile mappings for declaration-only Swift (protocols,
// stored static optionals). A recorded 0%/0% floor means "no executable
// regions expected", not "must appear in the report".
export function isZeroNativeFloor(floor) {
  if (floor == null) return false;
  return (
    NATIVE_METRICS.every((metric) => floor[metric] != null) &&
    NATIVE_METRICS.every((metric) => toBasisPoints(floor[metric]) === 0)
  );
}

export function checkNativeAgainstBase(floors, base, ref, layer, failures) {
  const current = floors.native?.[layer] ?? {};
  const previous = base.native?.[layer] ?? {};
  const floorResets = floors.floorResets ?? {};
  const baseFloorResets = base.floorResets ?? {};
  for (const [file, before] of Object.entries(previous)) {
    const after = current[file];
    for (const metric of NATIVE_METRICS) {
      const beforeValue = before?.[metric];
      const afterValue = after?.[metric];
      if (
        beforeValue != null &&
        (afterValue == null ||
          toBasisPoints(afterValue) < toBasisPoints(beforeValue))
      ) {
        const message = `${file}: ${metric} floor lowered from ${beforeValue}% (at ${ref}) to ${afterValue ?? 'none'}`;
        if (freshReason(floorResets, baseFloorResets, file)) {
          console.log(`[coverage] ${message} (declared: ${floorResets[file]})`);
        } else {
          failures.push(
            `${message}; add a "floorResets" entry with the reason if this reset is intended`
          );
        }
      }
    }
  }
  for (const [file, reason] of Object.entries(floorResets)) {
    if (!(file in previous) && !(file in current)) continue;
    if (baseFloorResets[file] === reason) {
      failures.push(
        `${file}: "floorResets" entry is already at ${ref}; remove it`
      );
    }
  }
}

export function checkNativeCoverage({
  layer,
  root,
  reportPath,
  floors,
  update,
  xcrun,
}) {
  const failures = [];
  const scope = listNativeSources(root, layer);
  const loaded =
    layer === 'ios'
      ? readXccovJson(reportPath, xcrun)
      : readJacocoReports(reportPath);
  if (loaded.error) {
    failures.push(loaded.error);
    return failures;
  }
  floors.native ??= { ios: {}, android: {} };
  floors.native[layer] ??= {};
  const record = floors.native[layer];
  const floorMapIsEmpty = Object.keys(record).length === 0;
  const measured = new Map();
  if (layer === 'ios') {
    const byPath = indexXccovFiles(root, loaded.files, scope);
    for (const file of scope) {
      const entry = byPath.get(file);
      if (!entry) {
        if (isZeroNativeFloor(record[file])) continue;
        failures.push(`${file}: not measured`);
        continue;
      }
      measured.set(file, xccovPercents(entry));
    }
  } else {
    const { byPath, ambiguous } = indexJacocoSources(
      root,
      scope,
      loaded.sources
    );
    for (const suffix of ambiguous) {
      failures.push(`${suffix}: ambiguous coverage match`);
    }
    for (const file of scope) {
      const counters = byPath.get(file);
      if (!counters) {
        failures.push(`${file}: not measured`);
        continue;
      }
      const lines = counters.LINE
        ? istanbulPercent(counters.LINE.covered, counters.LINE.total)
        : null;
      const functions = counters.METHOD
        ? istanbulPercent(counters.METHOD.covered, counters.METHOD.total)
        : null;
      measured.set(file, { lines, functions });
    }
  }
  for (const [file, value] of measured) {
    for (const metric of NATIVE_METRICS) {
      if (value[metric] == null) {
        failures.push(`${file}: ${metric} not measured`);
      }
    }
    if (value.lines == null || value.functions == null) continue;
    const floor = record[file];
    if (floor == null) {
      if (update) {
        record[file] = { lines: value.lines, functions: value.functions };
        console.log(
          `[coverage] ${file}: recorded baseline floor ${JSON.stringify(record[file])}`
        );
      } else if (!floorMapIsEmpty) {
        failures.push(
          `${file}: has no floor; run \`yarn coverage:floors:update --layer ${layer}\` to record its baseline`
        );
      }
      continue;
    }
    for (const metric of NATIVE_METRICS) {
      const floorBp = toBasisPoints(floor[metric]);
      const valueBp = toBasisPoints(value[metric]);
      if (valueBp < floorBp) {
        failures.push(
          `${file}: ${metric} ${fromBasisPoints(valueBp)}% is below its floor of ${fromBasisPoints(floorBp)}%`
        );
      } else if (update && valueBp > floorBp) {
        floor[metric] = fromBasisPoints(valueBp);
        console.log(
          `[coverage] ${file}: raised ${metric} floor ${fromBasisPoints(floorBp)}% -> ${floor[metric]}%`
        );
      }
    }
  }
  return failures;
}
