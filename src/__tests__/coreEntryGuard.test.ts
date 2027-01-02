import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import packageJson from '../../package.json';

const root = path.join(__dirname, '../..');

const agreementFiles = [
  'packages/core/src/index.ts',
  'packages/core/types/index.d.ts',
  'packages/core/src/errors.ts',
  'packages/core/types/errors.d.ts',
  'packages/core/src/threeDSecure.ts',
  'packages/core/types/threeDSecure.d.ts',
];

function copyAgreementFixture() {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'core-entry-'));
  for (const relative of agreementFiles) {
    const destination = path.join(fixtureRoot, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, relative), destination);
  }
  return fixtureRoot;
}

function runAgreement(fixtureRoot: string) {
  const script = pathToFileURL(
    path.join(root, 'scripts/core-declaration-agreement.mjs')
  ).href;
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { assertCoreEntryAgreement } from ${JSON.stringify(script)};
       try {
         assertCoreEntryAgreement(${JSON.stringify(fixtureRoot)});
       } catch (error) {
         console.error(error instanceof Error ? error.message : error);
         process.exit(1);
       }`,
    ],
    { encoding: 'utf8' }
  );
}

function listedTests(args: string[] = []) {
  return spawnSync(
    process.execPath,
    [
      path.join(root, 'node_modules/jest/bin/jest.js'),
      '--listTests',
      '--watchAll=false',
      ...args,
    ],
    { cwd: root, encoding: 'utf8' }
  );
}

type NxGraph = {
  graph: {
    nodes: Record<
      string,
      {
        data: {
          root: string;
          targets: Record<string, { options: { script: string } }>;
        };
      }
    >;
  };
  tasks: {
    tasks: Record<string, { target: { project: string; target: string } }>;
    dependencies: Record<string, { id: string }[]>;
  };
};

function nxGraph(targets: string[]): NxGraph {
  const result = spawnSync(
    'yarn',
    ['nx', 'run-many', '-t', ...targets, '--graph=stdout'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout);
}

function taskDependencies(graph: NxGraph, task: string) {
  return graph.tasks.dependencies[task].map(({ id }) => id);
}

const guardAgreementFiles = [
  'scripts/core-entry-does-not-load-ts.mjs',
  'scripts/core-declaration-agreement.mjs',
  'src/types/ThreeDSecure.ts',
  'packages/core/package.json',
  'packages/core/src/index.ts',
  'packages/core/src/errors.ts',
  'packages/core/src/threeDSecure.ts',
  'packages/core/types/index.d.ts',
  'packages/core/types/errors.d.ts',
  'packages/core/types/threeDSecure.d.ts',
];

const compiledGuardExports = `exports.StripeError = class StripeError {};
exports.CanceledError = class CanceledError {};
exports.FailedError = class FailedError {};
exports.TimeoutError = class TimeoutError {};
exports.UnknownError = class UnknownError {};
exports.StripeWebUnsupportedError = class StripeWebUnsupportedError {};
exports.stripeErrorFromNative = function stripeErrorFromNative() {};
exports.NavigationBarStyle = { black: 1 };
`;

function copyGuardFixture() {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'core-guard-'));
  for (const relative of guardAgreementFiles) {
    const destination = path.join(fixtureRoot, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, relative), destination);
  }
  fs.mkdirSync(path.join(fixtureRoot, 'packages/core/lib/commonjs'), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(fixtureRoot, 'packages/core/lib/commonjs/index.js'),
    compiledGuardExports
  );
  fs.mkdirSync(path.join(fixtureRoot, 'node_modules/@stripe'), {
    recursive: true,
  });
  fs.symlinkSync(
    path.join(root, 'node_modules/typescript'),
    path.join(fixtureRoot, 'node_modules/typescript')
  );
  fs.symlinkSync(
    path.join(fixtureRoot, 'packages/core'),
    path.join(fixtureRoot, 'node_modules/@stripe/react-native-core')
  );
  return fixtureRoot;
}

function runGuard(fixtureRoot: string) {
  return spawnSync(
    process.execPath,
    [path.join(fixtureRoot, 'scripts/core-entry-does-not-load-ts.mjs')],
    { encoding: 'utf8' }
  );
}

describe('core entry guard', () => {
  const fixtures: string[] = [];

  afterEach(() => {
    while (fixtures.length > 0) {
      const fixtureRoot = fixtures.pop();
      if (fixtureRoot) {
        fs.rmSync(fixtureRoot, { recursive: true, force: true });
      }
    }
  });

  it('builds core with bob and points the runtime entry at the compiled host', () => {
    expect(
      packageJson.jest.moduleNameMapper['^@stripe/react-native-core$']
    ).toBe('<rootDir>/packages/core/src/index.ts');

    const corePackageJson = JSON.parse(
      fs.readFileSync(path.join(root, 'packages/core/package.json'), 'utf8')
    );
    expect(corePackageJson.main).toBe('lib/commonjs/index');
    expect(corePackageJson['react-native']).toBe('src/index.ts');
    expect(corePackageJson.scripts.build).toBe(
      'yarn run -T bob build && rm -rf lib/*/package.json lib/typescript'
    );
    expect(
      corePackageJson['react-native-builder-bob'].targets.map(
        (target: string | [string, unknown]) =>
          Array.isArray(target) ? target[0] : target
      )
    ).toEqual(['commonjs', 'module']);
    expect(corePackageJson.types).toBe('types/index.d.ts');
    expect(fs.existsSync(path.join(root, 'packages/core/entry/index.js'))).toBe(
      false
    );
    expect(fs.existsSync(path.join(root, 'scripts/emit-core-entry.mjs'))).toBe(
      false
    );
  });

  it('lets only the build task of a package write its lib, and runs it before the tests', () => {
    const graph = nxGraph(['build', 'lint', 'test', 'pack']);
    const builds = Object.keys(graph.tasks.tasks).filter((id) =>
      id.endsWith(':build')
    );
    expect(builds).toEqual(
      expect.arrayContaining([
        '@stripe/react-native-core:build',
        '@stripe/stripe-react-native:build',
      ])
    );

    for (const build of builds) {
      const project = build.slice(0, -':build'.length);
      expect(taskDependencies(graph, `${project}:test`)).toContain(build);
    }
    for (const target of ['build', 'test']) {
      expect(
        taskDependencies(graph, `@stripe/stripe-react-native:${target}`)
      ).toContain('@stripe/react-native-core:build');
    }

    for (const { project, target } of Object.values(graph.tasks.tasks).map(
      (task) => task.target
    )) {
      const { root: projectRoot, targets } = graph.graph.nodes[project].data;
      const { scripts } = JSON.parse(
        fs.readFileSync(path.join(root, projectRoot, 'package.json'), 'utf8')
      );
      const script = scripts[targets[target].options.script];
      // A script that calls Nx or another workspace writes outside its own task.
      expect(script).not.toMatch(/\bnx\b|\byarn workspace/);
      if (target !== 'build') {
        expect(script).not.toMatch(/\bbuild\b/);
      }
    }
  }, 30000);

  it('exports the seven error names from the compiled core entry', () => {
    const compiled = require(path.join(root, 'packages/core/lib/commonjs')) as {
      StripeError: new (...args: never[]) => Error;
      CanceledError: unknown;
      FailedError: new (...args: never[]) => Error;
      TimeoutError: unknown;
      UnknownError: unknown;
      StripeWebUnsupportedError: new (method: string) => Error;
      stripeErrorFromNative: (value: unknown) => unknown;
    };
    for (const name of [
      'StripeError',
      'CanceledError',
      'FailedError',
      'TimeoutError',
      'UnknownError',
      'StripeWebUnsupportedError',
      'stripeErrorFromNative',
    ] as const) {
      expect(compiled[name]).toBeDefined();
    }
    expect(
      compiled.stripeErrorFromNative({ code: 'Failed', message: 'x' })
    ).toBeInstanceOf(compiled.FailedError);
    expect(new compiled.StripeWebUnsupportedError('m')).not.toBeInstanceOf(
      compiled.StripeError
    );
  });

  it('throws when an index omits a StripeError export', () => {
    const fixtureRoot = copyAgreementFixture();
    fixtures.push(fixtureRoot);
    const baseline = runAgreement(fixtureRoot);
    expect(baseline.status).toBe(0);

    const indexPath = path.join(fixtureRoot, 'packages/core/src/index.ts');
    const typesIndexPath = path.join(
      fixtureRoot,
      'packages/core/types/index.d.ts'
    );
    const omitted = fs
      .readFileSync(indexPath, 'utf8')
      .replace('  StripeError,\n', '');
    fs.writeFileSync(indexPath, omitted);
    fs.writeFileSync(
      typesIndexPath,
      fs.readFileSync(typesIndexPath, 'utf8').replace('  StripeError,\n', '')
    );

    const result = runAgreement(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(
      /must re-export StripeError|does not match packages\/core\/src\/index\.ts/
    );
  });

  it('throws when errors.d.ts disagrees with errors.ts', () => {
    const fixtureRoot = copyAgreementFixture();
    fixtures.push(fixtureRoot);
    const baseline = runAgreement(fixtureRoot);
    expect(baseline.status).toBe(0);

    const declarationPath = path.join(
      fixtureRoot,
      'packages/core/types/errors.d.ts'
    );
    const drifted = fs
      .readFileSync(declarationPath, 'utf8')
      .replace("'WebUnsupported'", "'WebUnsupportedX'");
    fs.writeFileSync(declarationPath, drifted);

    const result = runAgreement(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'packages/core/types/errors.d.ts does not match packages/core/src/errors.ts'
    );
  });

  it('collects packages/core/__tests__ and packages/payments/__tests__ and ignores other packages tests', () => {
    const listed = listedTests();
    expect(listed.status).toBe(0);
    const files = listed.stdout.split('\n').filter(Boolean);
    const coreErrorsTest = path.join(
      root,
      'packages/core/__tests__/errors.test.ts'
    );
    expect(files).toContain(coreErrorsTest);

    const packageTests = files.filter((file) =>
      file.startsWith(`${path.join(root, 'packages')}${path.sep}`)
    );
    expect(packageTests.sort()).toEqual(
      [
        path.join(root, 'packages/core/__tests__/constants.test.ts'),
        coreErrorsTest,
        path.join(root, 'packages/core/__tests__/nativeModule.test.ts'),
        path.join(root, 'packages/core/__tests__/publicTypes.test.ts'),
        path.join(root, 'packages/core/__tests__/stripeClient.test.tsx'),
        path.join(root, 'packages/payments/__tests__/AddressSheet.test.tsx'),
        path.join(root, 'packages/payments/__tests__/CardField.test.tsx'),
        path.join(root, 'packages/payments/__tests__/CardForm.test.tsx'),
        path.join(root, 'packages/payments/__tests__/checkout.test.ts'),
        path.join(
          root,
          'packages/payments/__tests__/CheckoutElementViews.test.tsx'
        ),
        path.join(root, 'packages/payments/__tests__/customerSheet.test.ts'),
        path.join(
          root,
          'packages/payments/__tests__/paymentsDoesNotImportStripeReactNative.test.ts'
        ),
        path.join(
          root,
          'packages/payments/__tests__/paymentsDoesNotNameStripeSdk.test.ts'
        ),
        path.join(
          root,
          'packages/payments/__tests__/customerSheetTypes.test.ts'
        ),
        path.join(root, 'packages/payments/__tests__/headless.test.ts'),
        path.join(root, 'packages/payments/__tests__/hooks.test.tsx'),
        path.join(root, 'packages/payments/__tests__/nextAction.test.ts'),
        path.join(root, 'packages/payments/__tests__/platformPay.test.ts'),
        path.join(root, 'packages/payments/__tests__/platformPayTypes.test.ts'),
        path.join(
          root,
          'packages/payments/__tests__/createPlatformPay.test.ts'
        ),
        path.join(root, 'packages/payments/__tests__/usePlatformPay.test.tsx'),
        path.join(
          root,
          'packages/payments/__tests__/PlatformPayButton.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/PaymentMethodMessagingElement.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/paymentMethodMessaging.test.ts'
        ),
        path.join(root, 'packages/payments/__tests__/paymentSheet.test.ts'),
        path.join(
          root,
          'packages/payments/__tests__/paymentSheet.types.test.ts'
        ),
        path.join(
          root,
          'packages/payments/__tests__/embeddedPaymentElement.test.ts'
        ),
        path.join(
          root,
          'packages/payments/__tests__/useEmbeddedPaymentElement.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/EmbeddedPaymentElementView.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/useNativeController.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/usePaymentMethodMessaging.test.tsx'
        ),
        path.join(root, 'packages/payments/__tests__/useCheckout.test.tsx'),
        path.join(
          root,
          'packages/payments/__tests__/useCreatePlatformPayPaymentMethod.test.tsx'
        ),
        path.join(root, 'packages/payments/__tests__/linkController.test.ts'),
        path.join(
          root,
          'packages/payments/__tests__/useLinkController.test.tsx'
        ),
        path.join(
          root,
          'packages/payments/__tests__/useCustomerSheet.test.tsx'
        ),
        path.join(root, 'packages/payments/__tests__/withPayments.test.ts'),
        path.join(root, 'packages/payments/__tests__/usePaymentSheet.test.tsx'),
        path.join(
          root,
          'packages/payments/__tests__/useFlowController.test.tsx'
        ),
        path.join(root, 'packages/onramp/__tests__/onramp.test.ts'),
        path.join(root, 'packages/onramp/__tests__/hooks.test.tsx'),
        path.join(
          root,
          'packages/onramp/__tests__/onrampDoesNotImportStripeReactNative.test.ts'
        ),
      ].sort()
    );

    const ignored = listedTests([
      path.join(root, 'packages/core/src/index.ts'),
      path.join(root, 'packages/bridge-contracts/scripts/check.cli.test.mjs'),
    ]);
    expect(ignored.status).toBe(0);
    expect(ignored.stdout.trim()).toBe('');

    const ignorePatterns = packageJson.jest.testPathIgnorePatterns.map(
      (pattern) => new RegExp(pattern.replace('<rootDir>', root))
    );
    const isIgnored = (file: string) =>
      ignorePatterns.some((pattern) => pattern.test(file));
    expect(isIgnored(coreErrorsTest)).toBe(false);
    expect(
      isIgnored(path.join(root, 'packages/core/src/example.test.ts'))
    ).toBe(true);
    expect(
      isIgnored(path.join(root, 'packages/payments/__tests__/example.test.ts'))
    ).toBe(false);
    expect(
      isIgnored(path.join(root, 'packages/payments/src/example.test.ts'))
    ).toBe(true);
    expect(
      isIgnored(path.join(root, 'packages/connect/__tests__/example.test.ts'))
    ).toBe(false);
    expect(
      isIgnored(path.join(root, 'packages/connect/src/example.test.ts'))
    ).toBe(true);
    expect(
      isIgnored(path.join(root, 'packages/onramp/__tests__/example.test.ts'))
    ).toBe(false);
    expect(
      isIgnored(path.join(root, 'packages/onramp/src/example.test.ts'))
    ).toBe(true);
  }, 20000);

  it('fails the compiled-entry guard when core main is not lib/commonjs/index', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    const baseline = runGuard(fixtureRoot);
    expect(baseline.status).toBe(0);

    const packagePath = path.join(fixtureRoot, 'packages/core/package.json');
    const corePackageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    corePackageJson.main = 'src/index.ts';
    fs.writeFileSync(packagePath, JSON.stringify(corePackageJson, null, 2));

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      '@stripe/react-native-core main is src/index.ts, expected lib/commonjs/index'
    );
  });

  it('fails the compiled-entry guard when core react-native is not src/index.ts', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);

    const packagePath = path.join(fixtureRoot, 'packages/core/package.json');
    const corePackageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
    corePackageJson['react-native'] = 'lib/commonjs/index';
    fs.writeFileSync(packagePath, JSON.stringify(corePackageJson, null, 2));

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      '@stripe/react-native-core react-native is lib/commonjs/index, expected src/index.ts'
    );
  });

  it('fails the compiled-entry guard when lib/commonjs/index.js is missing', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    fs.unlinkSync(
      path.join(fixtureRoot, 'packages/core/lib/commonjs/index.js')
    );

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'Node resolves lib/commonjs. Build @stripe/react-native-core with bob before this check.'
    );
  });

  it('fails the compiled-entry guard when the ThreeDSecure load evaluates core TypeScript', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    fs.writeFileSync(
      path.join(fixtureRoot, 'packages/core/lib/commonjs/index.js'),
      "module.exports = require('../../src/index.ts');\n"
    );

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'importing the root ThreeDSecure entry evaluated core TypeScript: packages/core/src/index.ts'
    );
  });

  it('fails the compiled-entry guard when the value import does not load the compiled entry', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    const decoy = path.join(
      fixtureRoot,
      'src/types/node_modules/@stripe/react-native-core'
    );
    fs.mkdirSync(decoy, { recursive: true });
    fs.writeFileSync(
      path.join(decoy, 'package.json'),
      JSON.stringify({
        name: '@stripe/react-native-core',
        main: 'index.js',
      })
    );
    fs.writeFileSync(
      path.join(decoy, 'index.js'),
      'exports.NavigationBarStyle = { black: 1 };\n'
    );

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'value import did not load the compiled core entry'
    );
  });

  it('fails the compiled-entry guard when NavigationBarStyle.black is not 1', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    fs.writeFileSync(
      path.join(fixtureRoot, 'packages/core/lib/commonjs/index.js'),
      compiledGuardExports.replace(
        'exports.NavigationBarStyle = { black: 1 };',
        'exports.NavigationBarStyle = { black: 0 };'
      )
    );

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'NavigationBarStyle.black was 0, expected 1'
    );
  });

  it('fails the compiled-entry guard when the compiled entry omits StripeError', () => {
    const fixtureRoot = copyGuardFixture();
    fixtures.push(fixtureRoot);
    fs.writeFileSync(
      path.join(fixtureRoot, 'packages/core/lib/commonjs/index.js'),
      compiledGuardExports.replace(
        'exports.StripeError = class StripeError {};\n',
        ''
      )
    );

    const result = runGuard(fixtureRoot);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      'compiled @stripe/react-native-core entry does not export StripeError'
    );
  });
});
