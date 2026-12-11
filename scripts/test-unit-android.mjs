#!/usr/bin/env node
// One Gradle invocation: unit tests and the debug unit-test coverage report
// for the legacy SDK module and every SDK package module that has unit tests.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LEGACY_PROJECT = ':stripe_stripe-react-native';
const PAYMENTS_PROJECT = ':stripe_react-native-payments';

function relHasUnitTest(dir) {
  const testDir = path.join(dir, 'src', 'test');
  if (!fs.existsSync(testDir)) return false;
  const files = fs.readdirSync(testDir, { recursive: true });
  return files.some((file) => /(Test|Tests)\.(kt|java)$/.test(String(file)));
}

export function modulesFromSettings(settingsText, settingsDir) {
  const names = new Map();
  for (const match of settingsText.matchAll(/def\s+(\w+)\s*=\s*'(:[^']+)'/g)) {
    names.set(match[1], match[2]);
  }
  const modules = [];
  for (const match of settingsText.matchAll(
    /project\((\w+)\)\.projectDir\s*=\s*new File\(settingsDir,\s*'([^']+)'\)/g
  )) {
    const project = names.get(match[1]);
    if (!project) continue;
    modules.push({
      project,
      projectDir: path.resolve(settingsDir, match[2]),
    });
  }
  return modules;
}

export function androidUnitInvocation(repoRoot) {
  const settingsDir = path.join(repoRoot, 'example', 'android');
  const settingsPath = path.join(settingsDir, 'settings.gradle');
  const discovered = modulesFromSettings(
    fs.readFileSync(settingsPath, 'utf8'),
    settingsDir
  );
  const modules = [];
  const legacyDir = path.join(repoRoot, 'android');
  if (relHasUnitTest(legacyDir)) {
    modules.push({ project: LEGACY_PROJECT, projectDir: legacyDir });
  }
  for (const mod of discovered) {
    if (relHasUnitTest(mod.projectDir)) modules.push(mod);
  }
  modules.sort((a, b) => a.project.localeCompare(b.project));
  const args = [];
  for (const mod of modules) {
    args.push(`${mod.project}:testDebugUnitTest`);
    args.push(`${mod.project}:createDebugUnitTestCoverageReport`);
  }
  if (modules.some((mod) => mod.project === PAYMENTS_PROJECT)) {
    args.push(`${PAYMENTS_PROJECT}:verifyPaymentsGuards`);
  }
  return {
    command: path.join(settingsDir, 'gradlew'),
    args,
    cwd: settingsDir,
    env: {
      ...process.env,
      GRADLE_USER_HOME: path.join(os.homedir(), '.gradle'),
    },
    modules,
  };
}

export function unitCoverageXml(projectDir) {
  const root = path.join(projectDir, 'build', 'reports', 'coverage');
  if (!fs.existsSync(root)) {
    throw new Error(`missing coverage report ${root}`);
  }
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'report.xml') hits.push(full);
    }
  };
  walk(root);
  if (hits.length === 0) throw new Error(`empty coverage report ${root}`);
  if (hits.length > 1) {
    throw new Error(`ambiguous coverage report ${hits.join(', ')}`);
  }
  return hits[0];
}

const PAYMENTS_COVERAGE_REPORT = 'stripe_react-native-payments.xml';

function xmlAttrs(text) {
  return Object.fromEntries(
    [...text.matchAll(/([\w:]+)="([^"]*)"/g)].map((match) => [
      match[1],
      match[2],
    ])
  );
}

function parseJacocoCounters(fragment) {
  const counters = {};
  for (const counter of fragment.matchAll(/<counter\b([^>]*)\/>/g)) {
    const values = xmlAttrs(counter[1]);
    if (!values.type) continue;
    counters[values.type] = {
      covered: Number(values.covered ?? 0),
      missed: Number(values.missed ?? 0),
    };
  }
  return counters;
}

function parseJacocoLines(fragment) {
  const lines = new Map();
  for (const line of fragment.matchAll(/<line\b([^>]*)\/>/g)) {
    const values = xmlAttrs(line[1]);
    if (!values.nr) continue;
    lines.set(values.nr, {
      mi: Number(values.mi ?? 0),
      ci: Number(values.ci ?? 0),
      mb: Number(values.mb ?? 0),
      cb: Number(values.cb ?? 0),
    });
  }
  return lines;
}

function methodIsCovered(counters) {
  if (counters.METHOD) return counters.METHOD.covered > 0;
  if (counters.INSTRUCTION) return counters.INSTRUCTION.covered > 0;
  return false;
}

function parseJacocoReport(xml) {
  const packages = new Map();
  for (const match of xml.matchAll(
    /<package\b([^>]*)>([\s\S]*?)<\/package>/g
  )) {
    const packageName = xmlAttrs(match[1]).name ?? '';
    const body = match[2];
    const methodsBySource = new Map();
    for (const klass of body.matchAll(
      /<class\b([^>]*)>([\s\S]*?)<\/class>/g
    )) {
      const classAttrs = xmlAttrs(klass[1]);
      const sourceName = classAttrs.sourcefilename;
      if (!sourceName) continue;
      let methods = methodsBySource.get(sourceName);
      if (!methods) {
        methods = new Map();
        methodsBySource.set(sourceName, methods);
      }
      const className = classAttrs.name ?? '';
      for (const method of klass[2].matchAll(
        /<method\b([^>]*)>([\s\S]*?)<\/method>/g
      )) {
        const methodAttrs = xmlAttrs(method[1]);
        const key = `${className}\0${methodAttrs.name ?? ''}\0${methodAttrs.desc ?? ''}`;
        const covered = methodIsCovered(parseJacocoCounters(method[2]));
        methods.set(key, methods.get(key) === true || covered);
      }
    }
    const sources = new Map();
    for (const source of body.matchAll(
      /<sourcefile\b([^>]*?)(?:\/>|>([\s\S]*?)<\/sourcefile>)/g
    )) {
      const sourceName = xmlAttrs(source[1]).name;
      if (!sourceName) continue;
      const inner = source[2] ?? '';
      sources.set(sourceName, {
        lines: parseJacocoLines(inner),
        methods: new Map(methodsBySource.get(sourceName) ?? []),
        counters: parseJacocoCounters(inner),
      });
    }
    packages.set(packageName, sources);
  }
  return packages;
}

function lineCounter(lines) {
  let covered = 0;
  let missed = 0;
  for (const line of lines.values()) {
    if (line.ci > 0) covered += 1;
    else if (line.mi > 0) missed += 1;
  }
  return { covered, missed };
}

function methodCounter(methods) {
  let covered = 0;
  let missed = 0;
  for (const coveredFlag of methods.values()) {
    if (coveredFlag) covered += 1;
    else missed += 1;
  }
  return { covered, missed };
}

function betterCounter(left, right) {
  if (!left) return right;
  if (!right) return left;
  const total = (counter) => counter.covered + counter.missed;
  const ratio = (counter) => {
    const count = total(counter);
    return count === 0 ? 1 : counter.covered / count;
  };
  const delta = ratio(left) - ratio(right);
  if (delta !== 0) return delta > 0 ? left : right;
  if (left.covered !== right.covered) {
    return left.covered > right.covered ? left : right;
  }
  return total(left) >= total(right) ? left : right;
}

// Same class files produce the same line and method totals. A parsed union
// that changes that total is a bad parse; keep the stronger report instead.
function acceptUnion(union, left, right) {
  if (!union || !left || !right) return false;
  const total = left.covered + left.missed;
  if (total !== right.covered + right.missed) return false;
  if (union.covered + union.missed !== total) return false;
  return union.covered >= left.covered && union.covered >= right.covered;
}

function mergeLineMaps(left, right) {
  const lines = new Map(left);
  for (const [nr, line] of right) {
    const current = lines.get(nr);
    if (!current) {
      lines.set(nr, line);
      continue;
    }
    const covered = current.ci > 0 || line.ci > 0;
    lines.set(nr, {
      mi: covered ? 0 : Math.max(current.mi, line.mi),
      ci: covered ? Math.max(current.ci, line.ci, 1) : 0,
      mb: current.mb,
      cb: Math.max(current.cb, line.cb),
    });
  }
  return lines;
}

function mergeMethodMaps(left, right) {
  const methods = new Map(left);
  for (const [key, covered] of right) {
    methods.set(key, methods.get(key) === true || covered);
  }
  return methods;
}

function mergeSourceEntry(left, right) {
  if (!left) return right;
  if (!right) return left;
  const lines = mergeLineMaps(left.lines, right.lines);
  const methods = mergeMethodMaps(left.methods, right.methods);
  const lineUnion = lineCounter(lines);
  const methodUnion = methodCounter(methods);
  return {
    lines,
    methods,
    counters: {
      LINE: acceptUnion(lineUnion, left.counters.LINE, right.counters.LINE)
        ? lineUnion
        : betterCounter(left.counters.LINE, right.counters.LINE),
      METHOD: acceptUnion(
        methodUnion,
        left.counters.METHOD,
        right.counters.METHOD
      )
        ? methodUnion
        : betterCounter(left.counters.METHOD, right.counters.METHOD),
    },
  };
}

export function mergeJacocoXml(leftXml, rightXml) {
  const left = parseJacocoReport(leftXml);
  const right = parseJacocoReport(rightXml);
  const packageNames = [...new Set([...left.keys(), ...right.keys()])].sort();
  const packages = [];
  for (const packageName of packageNames) {
    const leftSources = left.get(packageName) ?? new Map();
    const rightSources = right.get(packageName) ?? new Map();
    const sourceNames = [
      ...new Set([...leftSources.keys(), ...rightSources.keys()]),
    ].sort();
    const sources = [];
    for (const sourceName of sourceNames) {
      const merged = mergeSourceEntry(
        leftSources.get(sourceName),
        rightSources.get(sourceName)
      );
      const lines = [...merged.lines.entries()].sort(
        (a, b) => Number(a[0]) - Number(b[0])
      );
      const lineXml = lines
        .map(
          ([nr, line]) =>
            `<line nr="${nr}" mi="${line.mi}" ci="${line.ci}" mb="${line.mb}" cb="${line.cb}"/>`
        )
        .join('');
      const counters = ['LINE', 'METHOD']
        .filter((type) => merged.counters[type])
        .map((type) => {
          const counter = merged.counters[type];
          return `<counter type="${type}" missed="${counter.missed}" covered="${counter.covered}"/>`;
        })
        .join('');
      sources.push(
        `<sourcefile name="${sourceName}">${lineXml}${counters}</sourcefile>`
      );
    }
    packages.push(
      `<package name="${packageName}">${sources.join('')}</package>`
    );
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><report name="payments-probe-and-legacy">${packages.join('')}</report>`;
}

export function copyUnitCoverageReports(repoRoot, modules) {
  const destDir = path.join(repoRoot, 'coverage', 'android');
  fs.mkdirSync(destDir, { recursive: true });
  const copied = [];
  for (const mod of modules) {
    const xml = unitCoverageXml(mod.projectDir);
    const dest = path.join(destDir, `${mod.project.slice(1)}.xml`);
    fs.copyFileSync(xml, dest);
    copied.push(dest);
  }
  // Sibling reports from android/build.gradle. The payments sibling is legacy
  // execution data for payments classes. Merge it into the payments module
  // report, which is the probe-test execution, instead of replacing that report.
  for (const mod of modules) {
    if (mod.project !== LEGACY_PROJECT) continue;
    const coverageDebug = path.join(
      mod.projectDir,
      'build',
      'reports',
      'coverage',
      'test',
      'debug'
    );
    const siblings = [
      ['core-report.xml', 'stripe_react-native-core.xml'],
      ['payments-report.xml', PAYMENTS_COVERAGE_REPORT],
    ];
    for (const [name, destName] of siblings) {
      const xml = path.join(coverageDebug, name);
      if (!fs.existsSync(xml)) continue;
      const dest = path.join(destDir, destName);
      if (destName === PAYMENTS_COVERAGE_REPORT && fs.existsSync(dest)) {
        fs.writeFileSync(
          dest,
          mergeJacocoXml(
            fs.readFileSync(dest, 'utf8'),
            fs.readFileSync(xml, 'utf8')
          )
        );
      } else {
        fs.copyFileSync(xml, dest);
      }
      copied.push(dest);
    }
  }
  return copied;
}

export function runAndroidUnit(repoRoot, spawn = spawnSync) {
  const invocation = androidUnitInvocation(repoRoot);
  if (invocation.args.length === 0) {
    return { status: 1, error: 'no Android unit-test modules' };
  }
  const result = spawn(invocation.command, invocation.args, {
    cwd: invocation.cwd,
    env: invocation.env,
    stdio: 'inherit',
  });
  if (result.status !== 0) return { status: result.status ?? 1 };
  copyUnitCoverageReports(repoRoot, invocation.modules);
  return { status: 0, copied: invocation.modules.map((mod) => mod.project) };
}

function main() {
  const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..'
  );
  const result = runAndroidUnit(repoRoot);
  if (result.error) console.error(`[coverage] ${result.error}`);
  if (result.status !== 0) process.exit(result.status);
}

if (process.argv[1]?.endsWith('test-unit-android.mjs')) main();
