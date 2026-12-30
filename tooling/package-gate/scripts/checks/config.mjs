import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const gateDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
export const repoRoot = path.resolve(gateDir, '../..');

const STATUSES = ['shell', 'ready'];

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function loadConfig(file = path.join(gateDir, 'packages.json')) {
  const raw = readJson(file);
  const where = path.relative(repoRoot, file);
  const packages = [];
  for (const [name, entry] of Object.entries(raw.packages ?? {})) {
    if (!STATUSES.includes(entry.status)) {
      throw new Error(
        `${name}: "status" must be one of ${STATUSES.join(', ')} in ${where}`
      );
    }
    if (typeof entry.dir !== 'string') {
      throw new Error(`${name}: "dir" is required in ${where}`);
    }
    packages.push({
      name,
      dir: entry.dir,
      status: entry.status,
      iosSources: entry.iosSources ?? [path.posix.join(entry.dir, 'ios')],
      requiredFiles: entry.requiredFiles ?? [],
      subpaths: entry.subpaths ?? [],
    });
  }
  return { packages, notGated: raw.notGated ?? {} };
}

/**
 * Names of packages under packages/ that the registry neither lists nor
 * records in "notGated". A new package must be added before the later
 * package-content checks can see it.
 */
export function unlistedPackages(
  { packages, notGated },
  packagesDir = path.join(repoRoot, 'packages')
) {
  const known = new Set([
    ...packages.map((pkg) => pkg.name),
    ...Object.keys(notGated),
  ]);
  return fs
    .readdirSync(packagesDir)
    .map((entry) => path.join(packagesDir, entry, 'package.json'))
    .filter((manifest) => fs.existsSync(manifest))
    .map((manifest) => readJson(manifest).name)
    .filter((name) => !known.has(name))
    .sort();
}
