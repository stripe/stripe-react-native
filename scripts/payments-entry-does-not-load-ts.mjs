import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';

// Node consumers resolve package.json "main" (lib/commonjs), which exists only
// after `bob build`. Metro reads package.json "react-native" (src/index.ts).
// `/checkout`, `/paymentSheetTypes`, and `/rootTypes` are directories: Node reads
// their package.json "main", Metro reads its "react-native" field (under src).

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const paymentsDir = path.join(root, 'packages/payments');

// The compiled payments entry loads native specs, which import React Native.
// Node cannot evaluate React Native's Flow sources, so this guard stubs those modules.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react-native' || request.startsWith('react-native/')) {
    const nativeComponent = () => null;
    return {
      __esModule: true,
      default: {
        get() {
          return nativeComponent;
        },
      },
      get() {
        return nativeComponent;
      },
      ConditionallyIgnoredEventHandlers(value) {
        return value;
      },
      dispatchCommand() {},
      codegenNativeComponent() {
        return nativeComponent;
      },
      codegenNativeCommands() {
        return {};
      },
      NativeModules: {},
      Platform: { OS: 'ios' },
      StyleSheet: {
        create(styles) {
          return styles;
        },
      },
      TurboModuleRegistry: {
        getEnforcing() {
          return {};
        },
        get() {
          return null;
        },
      },
    };
  }
  if (request === 'react' || request === 'react/jsx-runtime') {
    return {
      createContext() {
        return {};
      },
      useContext() {
        return null;
      },
      forwardRef(render) {
        return render;
      },
      jsx() {
        return null;
      },
    };
  }
  return originalLoad.apply(this, arguments);
};

const pkg = JSON.parse(
  fs.readFileSync(path.join(paymentsDir, 'package.json'), 'utf8')
);
if (pkg.main !== 'lib/commonjs/index') {
  throw new Error(
    `@stripe/react-native-payments main is ${pkg.main}, expected lib/commonjs/index`
  );
}
if (pkg['react-native'] !== 'src/index.ts') {
  throw new Error(
    `@stripe/react-native-payments react-native is ${pkg['react-native']}, expected src/index.ts`
  );
}
if (pkg.types !== 'lib/typescript/src/index.d.ts') {
  throw new Error(
    `@stripe/react-native-payments types is ${pkg.types}, expected lib/typescript/src/index.d.ts`
  );
}

const expected = path.join(paymentsDir, 'lib/commonjs/index.js');
if (!fs.existsSync(expected)) {
  throw new Error(
    'Node resolves lib/commonjs. Build @stripe/react-native-payments with bob before this check.'
  );
}
const typesEntry = path.join(paymentsDir, 'lib/typescript/src/index.d.ts');
if (!fs.existsSync(typesEntry)) {
  throw new Error(
    'TypeScript resolves lib/typescript. Build @stripe/react-native-payments with bob before this check.'
  );
}

const resolved = fs.realpathSync(
  require.resolve('@stripe/react-native-payments', { paths: [root] })
);
if (resolved !== fs.realpathSync(expected)) {
  throw new Error(
    `@stripe/react-native-payments resolved to ${resolved}, expected the compiled entry ${expected}`
  );
}

const loaded = [];
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  const filename = originalResolve.call(this, request, parent, isMain, options);
  if (
    filename.includes(
      `${path.sep}packages${path.sep}payments${path.sep}src${path.sep}`
    )
  ) {
    throw new Error(
      `requiring @stripe/react-native-payments evaluated payments TypeScript: ${path.relative(root, filename)}`
    );
  }
  if (filename.includes(`${path.sep}packages${path.sep}payments${path.sep}`)) {
    loaded.push(filename);
  }
  return filename;
};

const payments = require(expected);
const expectedReal = fs.realpathSync(expected);
if (!loaded.map((file) => fs.realpathSync(file)).includes(expectedReal)) {
  throw new Error(
    `require did not load the compiled payments entry. loaded=${loaded.map((filename) => path.relative(root, filename)).join(', ')}`
  );
}

for (const name of [
  'NativeCardField',
  'NativeCardFieldCommands',
  'NativeCardForm',
  'NativeCardFormCommands',
  'NativeAuBECSDebitForm',
  'NativeStripeContainer',
  'NativePaymentMethodMessagingElement',
  'createPaymentSheet',
  'createFlowController',
  'usePaymentSheet',
  'useFlowController',
  'resetPaymentSheetCustomer',
  'createEmbeddedPaymentElement',
  'useEmbeddedPaymentElement',
  'EmbeddedPaymentElementView',
  'createPaymentMethodMessaging',
  'PaymentMethodMessagingElement',
  'NativeAddressSheet',
  'AddressSheet',
  'CardField',
  'CardForm',
  'AuBECSDebitForm',
  'CardBrand',
  'CardFieldInput',
  'CardFormView',
  'AuBECSDebitFormComponent',
  'confirmPayment',
  'confirmSetupIntent',
  'handleNextAction',
  'handleNextActionForSetup',
  'retrievePaymentIntent',
  'retrieveSetupIntent',
  'createPaymentMethod',
  'createTokenForCVCUpdate',
  'createPlatformPayPaymentMethod',
  'createPlatformPay',
  'usePlatformPay',
  'PlatformPayButton',
  'createLinkController',
  'useLinkController',
  'useConfirmPayment',
  'useConfirmSetupIntent',
  'useHandleNextAction',
  'useHandleNextActionForSetup',
  'useCreatePaymentMethod',
  'useCreateTokenForCVCUpdate',
  'useCreatePlatformPayPaymentMethod',
  'SetupIntent',
  'PaymentMethod',
  'PlatformPay',
  'NativeApplePayButton',
  'NativeGooglePayButton',
  'NativeCheckoutPaymentElement',
  'NativeCheckoutCurrencySelectorElement',
  'NativeCheckoutExpressCheckoutElement',
  'NativeEmbeddedPaymentElement',
  'NativeEmbeddedPaymentElementCommands',
  'PaymentIntent',
  'createCustomerSheet',
  'useCustomerSheet',
]) {
  if (payments[name] === undefined) {
    throw new Error(
      `compiled @stripe/react-native-payments entry does not export ${name}`
    );
  }
}

const entries = [
  {
    name: 'checkout',
    module: 'checkout/index',
    exports: [
      'createCheckout',
      'useCheckout',
      'CheckoutPaymentElementView',
      'CheckoutCurrencySelectorElementView',
      'CheckoutExpressCheckoutElementView',
    ],
  },
  {
    name: 'paymentSheetTypes',
    module: 'types/paymentSheetTypes',
    exports: ['CollectionMode', 'CaptureMethod', 'RowStyle'],
  },
  {
    name: 'rootTypes',
    module: 'rootTypes',
    exports: ['ButtonType', 'PaymentRequestType', 'PaymentType'],
  },
];

for (const { name, module, exports } of entries) {
  const entry = `@stripe/react-native-payments/${name}`;
  const entryPkg = JSON.parse(
    fs.readFileSync(path.join(paymentsDir, name, 'package.json'), 'utf8')
  );
  for (const [field, expected] of [
    ['main', `../lib/commonjs/${module}.js`],
    ['types', `../${name}.d.ts`],
    ['react-native', `../src/${module}.ts`],
  ]) {
    if (entryPkg[field] !== expected) {
      throw new Error(
        `${entry} ${field} is ${entryPkg[field]}, expected ${expected}`
      );
    }
  }
  for (const file of [`${name}/package.json`, `${name}.d.ts`]) {
    if (!pkg.files.includes(file)) {
      throw new Error(
        `@stripe/react-native-payments files does not include ${file}`
      );
    }
  }
  if (!fs.existsSync(path.join(paymentsDir, `${name}.d.ts`))) {
    throw new Error(
      `TypeScript resolves ${name}.d.ts. That file is missing from packages/payments.`
    );
  }

  const expectedFile = path.join(paymentsDir, `lib/commonjs/${module}.js`);
  if (!fs.existsSync(expectedFile)) {
    throw new Error(
      `Node resolves lib/commonjs/${module}.js. Build @stripe/react-native-payments with bob before this check.`
    );
  }
  const resolvedEntry = fs.realpathSync(
    require.resolve(entry, { paths: [root] })
  );
  if (resolvedEntry !== fs.realpathSync(expectedFile)) {
    throw new Error(
      `${entry} resolved to ${resolvedEntry}, expected the compiled entry ${expectedFile}`
    );
  }

  Module._resolveFilename = function (request, parent, isMain, options) {
    const filename = originalResolve.call(
      this,
      request,
      parent,
      isMain,
      options
    );
    if (
      filename.includes(
        `${path.sep}packages${path.sep}payments${path.sep}src${path.sep}`
      )
    ) {
      throw new Error(
        `requiring ${entry} evaluated payments TypeScript: ${path.relative(root, filename)}`
      );
    }
    return filename;
  };
  const loaded = require(expectedFile);
  for (const exported of exports) {
    if (loaded[exported] === undefined) {
      throw new Error(`compiled ${entry} entry does not export ${exported}`);
    }
  }
  console.log(`payments ${name}: ${path.relative(root, resolvedEntry)}`);
}

const metroResolve = createRequire(
  path.join(root, 'node_modules/metro/package.json')
)('metro-resolver').resolve;
const metroOrigin = path.join(
  root,
  'example/src/screens/PaymentsCheckoutScreen.tsx'
);
const metroLookup = (filePath) => {
  try {
    const stat = fs.statSync(filePath);
    return {
      exists: true,
      type: stat.isDirectory() ? 'd' : 'f',
      realPath: fs.realpathSync(filePath),
    };
  } catch {
    return { exists: false };
  }
};
const metroContext = {
  allowHaste: false,
  assetExts: new Set(),
  customResolverOptions: {},
  disableHierarchicalLookup: false,
  doesFileExist: (filePath) => {
    const result = metroLookup(filePath);
    return result.exists && result.type === 'f';
  },
  extraNodeModules: {
    '@stripe/react-native-payments': paymentsDir,
  },
  fileSystemLookup: metroLookup,
  getPackage: (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8')),
  getPackageForModule: (modulePath) => {
    let dir = path.dirname(modulePath);
    while (dir !== path.dirname(dir)) {
      const packageJsonPath = path.join(dir, 'package.json');
      if (
        fs.existsSync(packageJsonPath) &&
        fs.statSync(packageJsonPath).isFile()
      ) {
        return {
          rootPath: dir,
          packageJson: JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')),
          packageRelativePath: path.relative(dir, modulePath),
        };
      }
      dir = path.dirname(dir);
    }
    return null;
  },
  mainFields: ['react-native', 'browser', 'main'],
  nodeModulesPaths: [
    path.join(root, 'example/node_modules'),
    path.join(root, 'node_modules'),
  ],
  originModulePath: metroOrigin,
  preferNativePlatform: true,
  resolveAsset: () => null,
  resolveHasteModule: () => null,
  resolveHastePackage: () => null,
  sourceExts: ['js', 'jsx', 'json', 'ts', 'tsx'],
  unstable_conditionNames: ['require', 'react-native'],
  unstable_conditionsByPlatform: {},
  unstable_enablePackageExports: true,
  unstable_logWarning: () => {},
};
for (const { name, module } of entries) {
  const entry = `@stripe/react-native-payments/${name}`;
  const inMetro = metroResolve(metroContext, entry, 'ios');
  const expectedSource = fs.realpathSync(
    path.join(paymentsDir, `src/${module}.ts`)
  );
  if (
    inMetro.type !== 'sourceFile' ||
    fs.realpathSync(inMetro.filePath) !== expectedSource
  ) {
    throw new Error(
      `Metro resolved ${entry} to ${inMetro.filePath}, expected ${expectedSource}`
    );
  }
  console.log(`metro ${name}: ${path.relative(root, inMetro.filePath)}`);
}

console.log(`payments entry: ${path.relative(root, resolved)}`);
console.log('payments-entry-does-not-load-ts: PASS');
