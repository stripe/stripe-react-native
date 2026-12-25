import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import packageJson from '../../package.json';

const root = path.join(__dirname, '../..');

describe('core entry guard', () => {
  it('is the root test prefix and the core test script', () => {
    expect(packageJson.scripts.test).toBe(
      'node scripts/core-entry-does-not-load-ts.mjs && jest'
    );

    const corePackageJson = JSON.parse(
      fs.readFileSync(path.join(root, 'packages/core/package.json'), 'utf8')
    );
    expect(corePackageJson.scripts.test).toBe(
      'node ../../scripts/core-entry-does-not-load-ts.mjs'
    );
  });

  it('ignores the committed tsc emit when ESLint is given the gitignore path', () => {
    const result = spawnSync(
      process.execPath,
      [
        path.join(root, 'node_modules/eslint/bin/eslint.js'),
        '--ignore-path',
        path.join(root, '.gitignore'),
        path.join(root, 'packages/core/entry/index.js'),
      ],
      { cwd: root, encoding: 'utf8' }
    );

    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain(
      'File ignored because of a matching ignore pattern'
    );
  });
});
