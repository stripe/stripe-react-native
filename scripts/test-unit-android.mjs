#!/usr/bin/env node
// One Gradle invocation: unit tests and the debug unit-test coverage report
// for the legacy SDK module and every SDK package module that has unit tests.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LEGACY_PROJECT = ':stripe_stripe-react-native';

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

export function copyUnitCoverageReports(repoRoot, modules) {
  const destDir = path.join(repoRoot, 'coverage', 'android');
  fs.mkdirSync(destDir, { recursive: true });
  const copied = [];
  for (const mod of modules) {
    const xml = unitCoverageXml(mod.projectDir);
    const dest = path.join(destDir, `${mod.project.slice(1)}.xml`);
    fs.copyFileSync(xml, dest);
    copied.push(dest);
    // Sibling reports from android/build.gradle. The payments copy overwrites
    // :stripe_react-native-payments/report.xml, which only counts the probe test.
    if (mod.project === LEGACY_PROJECT) {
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
        ['payments-report.xml', 'stripe_react-native-payments.xml'],
      ];
      for (const [name, destName] of siblings) {
        const xml = path.join(coverageDebug, name);
        if (!fs.existsSync(xml)) continue;
        const dest = path.join(destDir, destName);
        fs.copyFileSync(xml, dest);
        copied.push(dest);
      }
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
