import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig, repoRoot } from '../checks/config.mjs';
import {
  checkPackage,
  checkPackedContents,
  entryPoints,
  exportSubpaths,
  parsePackDryRun,
} from '../checks/pack-check.mjs';

const readyPkg = (overrides = {}) => ({
  name: '@stripe/react-native-payments',
  status: 'ready',
  requiredFiles: [],
  subpaths: [],
  ...overrides,
});

const manifest = {
  'name': '@stripe/react-native-payments',
  'license': 'MIT',
  'main': 'lib/commonjs/index',
  'types': 'lib/typescript/src/index.d.ts',
  'react-native': 'src/index',
  'exports': {
    '.': {
      types: './lib/typescript/src/index.d.ts',
      default: './lib/commonjs/index.js',
    },
    './checkout': {
      types: './lib/typescript/src/checkout/index.d.ts',
      default: './lib/commonjs/checkout/index.js',
    },
    './package.json': './package.json',
  },
  'codegenConfig': { jsSrcsDir: './src/specs' },
};

const files = [
  'package.json',
  'LICENSE',
  'lib/commonjs/index.js',
  'lib/commonjs/checkout/index.js',
  'lib/typescript/src/index.d.ts',
  'lib/typescript/src/checkout/index.d.ts',
  'src/index.tsx',
  'src/specs/NativeStripeSdkModule.ts',
  'payments.podspec',
  'android/build.gradle',
];

const check = (overrides = {}) =>
  checkPackedContents({
    manifest,
    files,
    pkg: readyPkg(),
    exists: (p) => ['android/build.gradle', 'src', 'src/specs'].includes(p),
    topLevel: ['package.json', 'payments.podspec', 'src', 'android'],
    rootLicense: 'MIT',
    ...overrides,
  });

test('a complete package passes', () => {
  assert.deepEqual(check().errors, []);
});

test('a ready package must declare the root license and pack LICENSE', () => {
  assert.deepEqual(
    check({ manifest: { ...manifest, license: undefined } }).errors,
    ['license is undefined; expected "MIT"']
  );
  assert.deepEqual(
    check({ files: files.filter((f) => f !== 'LICENSE') }).errors,
    ['LICENSE is not in the package']
  );
});

test('a missing entry point fails', () => {
  const { errors } = check({
    files: files.filter((f) => f !== 'lib/commonjs/index.js'),
  });
  assert.ok(
    errors.some((e) => e.includes('main points at lib/commonjs/index'))
  );
  assert.ok(errors.some((e) => e.includes('exports[. default]')));
});

test('a broken subpath export fails', () => {
  const { errors } = check({
    files: files.filter((f) => !f.includes('checkout/')),
  });
  assert.ok(errors.some((e) => e.includes('exports[./checkout types]')));
  assert.ok(errors.some((e) => e.includes('exports[./checkout default]')));
});

test('a subpath the config expects but exports lacks fails', () => {
  const { errors } = check({
    pkg: readyPkg({ subpaths: ['./checkout', './embedded'] }),
  });
  assert.deepEqual(errors, [
    'subpath export ./embedded is missing from "exports" (has: ., ./checkout, ./package.json)',
  ]);
});

test('an unpacked podspec, Gradle file, codegen dir, or required file fails', () => {
  const { errors } = check({
    files: files.filter((f) => !/podspec|build\.gradle|specs/.test(f)),
    pkg: readyPkg({ requiredFiles: ['app.plugin.js'] }),
  });
  assert.deepEqual(errors.sort(), [
    'android/build.gradle is not in the package',
    'app.plugin.js is not in the package',
    'payments.podspec is not in the package',
    'src/specs is not in the package',
  ]);
});

test('test sources, build output, and tarballs must not ship', () => {
  const { errors } = check({
    files: [
      ...files,
      'android/src/test/java/FooTest.kt',
      'ios/Tests/FooTests.swift',
      'src/__tests__/foo.test.ts',
      'android/build/outputs/x.aar',
      'android/lint-rules/build.gradle',
      'package.tgz',
    ],
  });
  assert.deepEqual(errors, [
    'android/src/test/java/FooTest.kt is in the package (Android test sources must not ship)',
    'ios/Tests/FooTests.swift is in the package (iOS test sources must not ship)',
    'src/__tests__/foo.test.ts is in the package (test sources must not ship)',
    'android/build/outputs/x.aar is in the package (native build output must not ship)',
    'android/lint-rules/build.gradle is in the package (Android lint rules must not ship)',
    'package.tgz is in the package (a packed tarball must not ship)',
  ]);
});

test('colocated tests, every Android test source set, and iOS test folders must not ship', () => {
  const shipped = [
    'src/foo.test.ts',
    'src/components/Bar.spec.tsx',
    'lib/commonjs/foo.test.js',
    'lib/module/foo.test.js.map',
    'lib/typescript/src/foo.test.d.ts',
    'android/src/testDebug/java/X.kt',
    'android/src/testRelease/java/X.kt',
    'android/src/androidTestDebug/java/X.kt',
    'android/src/sharedTest/java/X.kt',
    'ios/Checkout/Tests/X.swift',
    'packages/payments/ios/Test/X.swift',
  ];
  const { errors } = check({ files: [...files, ...shipped] });
  assert.equal(errors.length, shipped.length);
  for (const file of shipped) {
    assert.ok(
      errors.some((e) => e.startsWith(`${file} is in the package`)),
      file
    );
  }
});

test('ordinary sources that only mention test are allowed', () => {
  const ok = [
    'src/testing/helpers.ts',
    'src/contest.ts',
    'android/src/main/java/TestModeHelper.kt',
    'ios/TestModeHelper.swift',
  ];
  assert.deepEqual(check({ files: [...files, ...ok] }).errors, []);
});

test('workspace and catalog ranges in runtime dependencies fail', () => {
  const { errors } = check({
    manifest: {
      ...manifest,
      dependencies: { '@stripe/react-native-core': 'workspace:*' },
      peerDependencies: { react: 'catalog:' },
      devDependencies: { jest: 'catalog:' },
    },
  });
  assert.deepEqual(errors, [
    'dependencies.@stripe/react-native-core is "workspace:*"; npm publishes that range unresolved, so consumers cannot install it',
    'peerDependencies.react is "catalog:"; npm publishes that range unresolved, so consumers cannot install it',
  ]);
});

test('link, portal, and file ranges in runtime dependencies fail', () => {
  const { errors } = check({
    manifest: {
      ...manifest,
      dependencies: { local: 'file:../core' },
      optionalDependencies: { linked: 'link:../core' },
      peerDependencies: { portaled: 'portal:../core' },
    },
  });
  assert.deepEqual(errors, [
    'dependencies.local is "file:../core"; npm publishes that range unresolved, so consumers cannot install it',
    'peerDependencies.portaled is "portal:../core"; npm publishes that range unresolved, so consumers cannot install it',
    'optionalDependencies.linked is "link:../core"; npm publishes that range unresolved, so consumers cannot install it',
  ]);
});

test('a package with no main or exports fails', () => {
  const { errors } = check({
    manifest: { name: 'x', types: 'lib/typescript/src/index.d.ts' },
  });
  assert.ok(errors.includes('declares no "main" or "exports" entry point'));
});

test('a private package notes the flag and still passes', () => {
  const { errors, notes } = check({
    manifest: { ...manifest, private: true },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(notes, [
    '"private": true — npm publish refuses this package until the release work removes it',
  ]);
});

test('a shell passes only while it has no entry points or sources', () => {
  const shell = readyPkg({ status: 'shell' });
  assert.deepEqual(
    checkPackedContents({
      manifest: { name: 'x', private: true },
      files: ['package.json'],
      pkg: shell,
      exists: () => false,
      topLevel: ['package.json'],
    }).errors,
    []
  );
  const { errors } = check({ pkg: shell });
  assert.match(errors[0], /marked "shell".*set its status to "ready"/);
});

test('an exports target without a suffix fails when only the suffixed file is packed', () => {
  const { errors } = check({
    manifest: { name: 'x', license: 'MIT', exports: { '.': './lib/index' } },
    files: ['lib/index.js', 'LICENSE'],
    exists: () => false,
    topLevel: [],
  });
  assert.deepEqual(errors, [
    'exports[.] points at ./lib/index, which is not in the package',
  ]);
});

test('wildcard export targets need at least one packed match', () => {
  const wild = { name: 'x', license: 'MIT', exports: { './*': './lib/*.js' } };
  assert.deepEqual(
    check({
      manifest: wild,
      files: ['lib/a.js', 'LICENSE'],
      exists: () => false,
      topLevel: [],
    }).errors,
    []
  );
  assert.deepEqual(
    check({
      manifest: wild,
      files: ['lib/a.ts', 'LICENSE'],
      exists: () => false,
      topLevel: [],
    }).errors,
    ['exports[./*] points at ./lib/*.js, which is not in the package']
  );
});

test('a dry-run blob with a leading info line still parses', () => {
  const report = [
    {
      filename: 'stripe-react-native-0.0.0.tgz',
      files: [{ path: 'package.json' }, { path: 'lib/commonjs/index.js' }],
    },
  ];
  const blob = `ℹ [module] notice before the pack report\n${JSON.stringify(report)}`;
  assert.deepEqual(parsePackDryRun(blob), {
    filename: 'stripe-react-native-0.0.0.tgz',
    files: ['package.json', 'lib/commonjs/index.js'],
  });
});

test('an object report keyed by package name still parses', () => {
  const report = {
    '@stripe/stripe-react-native': {
      filename: 'stripe-react-native-0.0.0.tgz',
      files: [{ path: 'package.json' }, { path: 'lib/commonjs/index.js' }],
    },
  };
  const blob = `ℹ [module] notice before the pack report\n${JSON.stringify(report)}`;
  assert.deepEqual(parsePackDryRun(blob), {
    filename: 'stripe-react-native-0.0.0.tgz',
    files: ['package.json', 'lib/commonjs/index.js'],
  });
});

test('invalid dry-run output with no JSON object fails', () => {
  assert.throws(
    () => parsePackDryRun('ℹ [module] notice\nthis is not json'),
    /did not print a JSON report/
  );
});

test('a dry-run blob with HUSKY=0 skip install and no newline still parses', () => {
  const report = [
    {
      filename: 'stripe-react-native-0.0.0.tgz',
      files: [{ path: 'package.json' }, { path: 'lib/commonjs/index.js' }],
    },
  ];
  const blob = `HUSKY=0 skip install${JSON.stringify(report)}`;
  assert.deepEqual(parsePackDryRun(blob), {
    filename: 'stripe-react-native-0.0.0.tgz',
    files: ['package.json', 'lib/commonjs/index.js'],
  });
});

test('a dry-run blob with a leading baseline warning still parses', () => {
  const report = [
    {
      filename: 'stripe-react-native-0.0.0.tgz',
      files: [{ path: 'package.json' }, { path: 'lib/commonjs/index.js' }],
    },
  ];
  const blob = `[baseline-browser-mapping] The data in this module is over two months old.\n${JSON.stringify(report)}`;
  assert.deepEqual(parsePackDryRun(blob), {
    filename: 'stripe-react-native-0.0.0.tgz',
    files: ['package.json', 'lib/commonjs/index.js'],
  });
});

test('exportSubpaths and entryPoints read string and conditional exports', () => {
  assert.deepEqual(exportSubpaths('./index.js'), ['.']);
  assert.deepEqual(exportSubpaths({ import: './a.mjs' }), ['.']);
  assert.deepEqual(exportSubpaths(undefined), []);
  assert.deepEqual(
    entryPoints({
      bin: { tool: 'bin/tool.js' },
      exports: { import: './a.mjs' },
    }),
    [
      { field: 'bin.tool', target: 'bin/tool.js' },
      { field: 'exports[. import]', target: './a.mjs' },
    ]
  );
});

const LICENSE_TEXT = 'MIT License\n\nCopyright (c) test\n';
const tinyPkg = {
  name: 'tiny-pack',
  dir: 'pkg',
  status: 'ready',
  requiredFiles: [],
  subpaths: [],
};

function withTinyRepo(version, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-check-'));
  const dir = path.join(root, 'pkg');
  fs.mkdirSync(dir);
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'root', license: 'MIT' })
  );
  fs.writeFileSync(path.join(root, 'LICENSE'), LICENSE_TEXT);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      name: 'tiny-pack',
      version,
      license: 'MIT',
      main: 'index.js',
      files: ['index.js'],
    })
  );
  fs.writeFileSync(path.join(dir, 'index.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(dir, 'LICENSE'), LICENSE_TEXT);
  try {
    run(root, dir);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const packedList = (packedFiles) => ({
  filename: 'tiny-pack-1.0.0.tgz',
  files: packedFiles,
});

test('checkPackage reports the packed file list and filename', () => {
  withTinyRepo('1.2.3', (root) => {
    const result = checkPackage(tinyPkg, root);
    assert.equal(result.filename, 'tiny-pack-1.2.3.tgz');
    assert.deepEqual(result.files.slice().sort(), [
      'LICENSE',
      'index.js',
      'package.json',
    ]);
    assert.deepEqual(result.errors, []);
  });
});

test('checkPackage surfaces packed-contents errors from a packed list', () => {
  withTinyRepo('1.0.0', (root) => {
    const result = checkPackage(
      tinyPkg,
      root,
      packedList(['package.json', 'LICENSE'])
    );
    assert.deepEqual(result.errors, [
      'main points at index.js, which is not in the package',
    ]);
  });
});

test('checkPackage rejects a license that differs from the root manifest', () => {
  withTinyRepo('1.0.0', (root, dir) => {
    const manifestPath = path.join(dir, 'package.json');
    const tinyManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({ ...tinyManifest, license: 'Apache-2.0' })
    );
    assert.deepEqual(
      checkPackage(
        tinyPkg,
        root,
        packedList(['package.json', 'index.js', 'LICENSE'])
      ).errors,
      ['license is "Apache-2.0"; expected "MIT"']
    );
  });
});

test('checkPackage rejects a missing or symlinked LICENSE even when it is packed', () => {
  withTinyRepo('1.0.0', (root, dir) => {
    const packed = packedList(['package.json', 'index.js', 'LICENSE']);
    fs.rmSync(path.join(dir, 'LICENSE'));
    assert.deepEqual(checkPackage(tinyPkg, root, packed).errors, [
      'LICENSE is not a regular file',
    ]);
    fs.symlinkSync('../LICENSE', path.join(dir, 'LICENSE'));
    assert.deepEqual(checkPackage(tinyPkg, root, packed).errors, [
      'LICENSE is not a regular file',
    ]);
  });
});

test('checkPackage requires LICENSE to match the root LICENSE byte for byte', () => {
  withTinyRepo('1.0.0', (root, dir) => {
    const packed = packedList(['package.json', 'index.js', 'LICENSE']);
    fs.writeFileSync(path.join(dir, 'LICENSE'), `${LICENSE_TEXT} `);
    assert.deepEqual(checkPackage(tinyPkg, root, packed).errors, [
      'LICENSE does not match the repository root LICENSE',
    ]);
    fs.writeFileSync(path.join(dir, 'LICENSE'), LICENSE_TEXT);
    assert.deepEqual(checkPackage(tinyPkg, root, packed).errors, []);
  });
});

test('every registered package in this repository packs without errors', () => {
  const { packages } = loadConfig();
  assert.ok(packages.length > 0);
  for (const pkg of packages) {
    const result = checkPackage(pkg, repoRoot);
    assert.deepEqual(
      result.errors,
      [],
      `${pkg.name}: ${result.errors.join('; ')}`
    );
  }
});
