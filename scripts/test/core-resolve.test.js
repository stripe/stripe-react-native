const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const podspecPath = path.join(root, 'stripe-react-native.podspec');

describe('umbrella podspec core resolution', () => {
  it('resolves @stripe/react-native-core installed next to the root package', () => {
    const podspec = fs.readFileSync(podspecPath, 'utf8');
    expect(podspec).toContain(
      'Install @stripe/react-native-core next to this package.'
    );
    const match = podspec.match(/'-e',\s*\n\s*"([^"]+)"/);
    expect(match).not.toBeNull();
    const expression = match[1];

    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'core-resolve-'));
    const app = path.join(work, 'app');
    const ios = path.join(app, 'ios');
    const umbrella = path.join(
      app,
      'node_modules',
      '@stripe',
      'stripe-react-native'
    );
    const corePackage = path.join(
      app,
      'node_modules',
      '@stripe',
      'react-native-core'
    );
    fs.mkdirSync(ios, { recursive: true });
    fs.mkdirSync(umbrella, { recursive: true });
    const missing = spawnSync(process.execPath, ['-e', expression, umbrella], {
      cwd: ios,
      encoding: 'utf8',
    });
    expect(missing.status).not.toBe(0);

    fs.mkdirSync(corePackage, { recursive: true });
    const corePackageJson = path.join(corePackage, 'package.json');
    fs.writeFileSync(
      corePackageJson,
      `${JSON.stringify({ name: '@stripe/react-native-core', version: '0.0.0' })}\n`
    );
    const resolved = spawnSync(process.execPath, ['-e', expression, umbrella], {
      cwd: ios,
      encoding: 'utf8',
    });
    expect(resolved.status).toBe(0);
    expect(fs.realpathSync(resolved.stdout)).toBe(
      fs.realpathSync(corePackageJson)
    );
    fs.rmSync(work, { recursive: true, force: true });
  });
});
