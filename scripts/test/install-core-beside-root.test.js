const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..', '..');

function readScript(name) {
  return fs.readFileSync(path.join(root, 'scripts', name), 'utf8');
}

function pack(args, destination) {
  // npm 10 runs `prepare` even with --ignore-scripts, which would rebuild lib
  // while other tests read it. `true` as the script shell makes it do nothing.
  const result = spawnSync(
    'npm',
    [
      'pack',
      '--ignore-scripts',
      '--script-shell=true',
      '--pack-destination',
      destination,
      ...args,
    ],
    { cwd: root, encoding: 'utf8' }
  );
  expect(result.status).toBe(0);
  const filename = result.stdout.trim().split('\n').filter(Boolean).pop();
  return path.join(destination, filename);
}

describe('root and core packages install side by side', () => {
  it('packs @stripe/react-native-core in the project scripts and installs it next to the root tarball', () => {
    for (const name of ['test-project', 'test-expo-project']) {
      const script = readScript(name);
      expect(script).toContain(
        'npm pack --pack-destination "$REPO_ROOT" ./packages/core'
      );
      expect(script).toContain(
        'npm pack --pack-destination "$REPO_ROOT" ./packages/payments'
      );
      expect(script).toContain(
        'npm pack --pack-destination "$REPO_ROOT" ./packages/connect'
      );
      expect(script).toContain('CORE_TARBALL_PATH');
      expect(script).toContain('PAYMENTS_TARBALL_PATH');
      expect(script).toContain('CONNECT_TARBALL_PATH');
      expect(script).not.toContain('pack-core-dependency');
      expect(script).not.toContain('core-pack');
    }

    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'install-core-'));
    const packDir = path.join(work, 'pack');
    const app = path.join(work, 'app');
    fs.mkdirSync(packDir);
    fs.mkdirSync(app);
    const coreTarball = pack(['./packages/core'], packDir);
    const paymentsTarball = pack(['./packages/payments'], packDir);
    const connectTarball = pack(['./packages/connect'], packDir);
    const rootTarball = pack([], packDir);
    const coreFiles = spawnSync('tar', ['-tzf', coreTarball], {
      encoding: 'utf8',
    });
    expect(coreFiles.status).toBe(0);
    expect(coreFiles.stdout).toContain('package/android/stripeMinSdk.gradle');
    expect(coreFiles.stdout).not.toContain('.bak');
    const rootFiles = spawnSync('tar', ['-tzf', rootTarball], {
      encoding: 'utf8',
    });
    expect(rootFiles.status).toBe(0);
    expect(rootFiles.stdout).not.toContain('packages/core/');
    expect(rootFiles.stdout).not.toContain('core-pack/');
    fs.writeFileSync(
      path.join(app, 'package.json'),
      `${JSON.stringify({ name: 'install-core-app', version: '0.0.0' })}\n`
    );
    const installed = spawnSync(
      'npm',
      [
        'install',
        '--ignore-scripts',
        '--omit=peer',
        coreTarball,
        paymentsTarball,
        connectTarball,
        rootTarball,
      ],
      { cwd: app, encoding: 'utf8' }
    );
    expect(installed.status).toBe(0);
    expect(fs.existsSync(path.join(app, 'node_modules', 'react-native'))).toBe(
      false
    );
    expect(
      fs.existsSync(
        path.join(
          app,
          'node_modules',
          '@stripe',
          'react-native-core',
          'package.json'
        )
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          app,
          'node_modules',
          '@stripe',
          'react-native-payments',
          'package.json'
        )
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          app,
          'node_modules',
          '@stripe',
          'react-native-connect',
          'package.json'
        )
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(
          app,
          'node_modules',
          '@stripe',
          'stripe-react-native',
          'package.json'
        )
      )
    ).toBe(true);
    const resolved = spawnSync(
      process.execPath,
      [
        '-e',
        "process.stdout.write(require.resolve('@stripe/react-native-core/package.json', { paths: [process.argv[1]] }))",
        path.join(app, 'node_modules', '@stripe', 'stripe-react-native'),
      ],
      { cwd: app, encoding: 'utf8' }
    );
    expect(resolved.status).toBe(0);
    expect(resolved.stdout).toContain(
      `${path.sep}@stripe${path.sep}react-native-core${path.sep}package.json`
    );
    fs.rmSync(work, { recursive: true, force: true });
  });
});
