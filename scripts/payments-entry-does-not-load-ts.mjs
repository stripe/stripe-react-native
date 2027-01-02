import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { createRequire } from 'node:module';

// Node consumers resolve package.json "main" (lib/commonjs), which exists only
// after `bob build`. Metro reads package.json "react-native" (src/index.ts).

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

console.log(`payments entry: ${path.relative(root, resolved)}`);
console.log('payments-entry-does-not-load-ts: PASS');
