import fs from 'node:fs';
import path from 'node:path';

/**
 * Directory the pack step and `attw --pack` read for the `module` entry.
 * A package whose manifest points at `lib/module` must have that directory
 * before those steps run.
 */
export function moduleOutputDir(moduleField) {
  if (typeof moduleField !== 'string') return null;
  const target = moduleField.replace(/^\.\//, '').replace(/\/$/, '');
  if (target === 'lib/module' || target.startsWith('lib/module/')) {
    return 'lib/module';
  }
  return null;
}

/**
 * True when every package that publishes `lib/module` already has it.
 * Packages with no such entry point do not require the directory.
 */
export function moduleOutputPresent(root, packages) {
  for (const pkg of packages) {
    const dir = path.join(root, pkg.dir);
    const manifestPath = path.join(dir, 'package.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const output = moduleOutputDir(manifest.module);
    if (output && !fs.existsSync(path.join(dir, output))) return false;
  }
  return true;
}
