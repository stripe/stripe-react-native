/**
 * Bridge contract fixtures, JS side: each fixture's input is passed through
 * the public API, and the test asserts the exact arguments that reach the
 * TurboModule. The native halves live in ios/Tests/BridgeContractTests.swift
 * and android/.../bridgecontracts/BridgeContractTest.kt.
 * packages/bridge-contracts/scripts/check.mjs checks inventory, fixture
 * shape, and iOS/Android assertion-key parity against the untyped specs.
 * Root JS now calls StripePayments for payments methods. Remaining StripeSdk
 * methods stay on the root module.
 */
import fs from 'fs';
import path from 'path';
import { TypeScriptParser } from '@react-native/codegen/lib/parsers/typescript/parser';
import * as ts from 'typescript';
import { Platform, TurboModuleRegistry } from 'react-native';
import React from 'react';
import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import { CardField } from '../../components/CardField';
import { NativeCardField } from '@stripe/react-native-payments';
import { CardForm } from '../../components/CardForm';
import { NativeCardForm } from '@stripe/react-native-payments';
import { AuBECSDebitForm } from '../../components/AuBECSDebitForm';
import { NativeAuBECSDebitForm } from '@stripe/react-native-payments';
import { PaymentMethodMessagingElement } from '../../components/PaymentMethodMessagingElement';
import { NativePaymentMethodMessagingElement } from '@stripe/react-native-payments';
import { AddressSheet as RootAddressSheet } from '../../components/AddressSheet';
import {
  AddressSheet as PaymentsAddressSheet,
  NativeAddressSheet,
} from '@stripe/react-native-payments';
import { PlatformPayButton } from '../../components/PlatformPayButton';
import { NativeApplePayButton } from '@stripe/react-native-payments';
import { AddToWalletButton } from '../../components/AddToWalletButton';
import NativeAddToWalletButton from '../../specs/NativeAddToWalletButton';
import { NativeEmbeddedPaymentElement } from '@stripe/react-native-payments';
import NativeStripeSdk from '../../specs/NativeStripeSdkModule';
import NativeStripePayments from '../../nativeStripePayments';
import NativeOnrampSdk from '../../specs/NativeOnrampSdkModule';
import * as stripe from '../../functions';
import {
  configureStripe,
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { CustomerSheet } from '../../components/CustomerSheet';
import { createCheckoutElements } from '../../checkout/createCheckoutElements';
import { useOnramp } from '../../hooks/useOnramp';
import { useEmbeddedPaymentElement } from '../EmbeddedPaymentElement';
import { CaptureMethod } from '../PaymentSheet';
import pjson from '../../../package.json';

const FUNCTION = '$function';

const mockListeners: Record<string, (payload: any) => void> = {};

jest.mock('../../events', () => ({
  addListener: (event: string, handler: (payload: any) => void) => {
    mockListeners[event] = handler;
    return { remove: jest.fn() };
  },
  addPaymentsListener: (event: string, handler: (payload: any) => void) => {
    mockListeners[event] = handler;
    return { remove: jest.fn() };
  },
  isPaymentsPackageSheetId: () => false,
  isPaymentsPackageEmbeddedId: () => false,
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));

function mockTurboModule() {
  const methods: Record<string | symbol, jest.Mock> = {};
  return {
    __esModule: true,
    mockMethods: methods,
    default: new Proxy(
      {},
      {
        get: (_, name) => {
          methods[name] ??= jest.fn(async () => ({}));
          return methods[name];
        },
      }
    ),
  };
}

jest.mock('../../specs/NativeStripeSdkModule', () => mockTurboModule());
jest.mock('../../nativeStripePayments', () => mockTurboModule());
jest.mock('../../specs/NativeOnrampSdkModule', () => mockTurboModule());

type Fixture = {
  method: string;
  platforms?: Array<'ios' | 'android'>;
  input: Record<string, any>;
};

const fixturesDir = path.join(
  __dirname,
  '../../../packages/bridge-contracts/fixtures'
);
const fixtures = fs
  .readdirSync(fixturesDir)
  .flatMap((family) =>
    fs
      .readdirSync(path.join(fixturesDir, family))
      .filter((file) => file.endsWith('.json'))
      .map((file) => path.join(family, file))
  )
  .sort()
  .map((name) => ({
    name,
    fixture: JSON.parse(
      fs.readFileSync(path.join(fixturesDir, name), 'utf8')
    ) as Fixture,
  }));

/** Fixture input as an app would pass it: "$function" becomes a function. */
function toJs(value: any): any {
  if (value === FUNCTION) return jest.fn();
  if (Array.isArray(value)) return value.map(toJs);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toJs(item)])
    );
  }
  return value;
}

/** What reached native, written the way fixtures write it. */
function fromNative(value: any): any {
  if (typeof value === 'function') return FUNCTION;
  if (Array.isArray(value)) return value.map(fromNative);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fromNative(item)])
    );
  }
  return value;
}

const native = NativeStripeSdk as unknown as Record<string, jest.Mock>;
const paymentsNative = NativeStripePayments as unknown as Record<
  string,
  jest.Mock
>;
const onramp = NativeOnrampSdk as unknown as Record<string, jest.Mock>;
const coreNative: Record<string, jest.Mock> = {};

type RecordedMethods = { mockMethods: Record<string, jest.Mock> };
const recorded = {
  StripeSdk: jest.requireMock<RecordedMethods>(
    '../../specs/NativeStripeSdkModule'
  ).mockMethods,
  StripePayments: jest.requireMock<RecordedMethods>(
    '../../nativeStripePayments'
  ).mockMethods,
  OnrampSdk: jest.requireMock<RecordedMethods>(
    '../../specs/NativeOnrampSdkModule'
  ).mockMethods,
  StripeCoreSdk: coreNative,
};

/** Parameter count of each spec method, as codegen reads it for the native signature. */
function specArity(...specFiles: string[]): Record<string, number> {
  const parser = new TypeScriptParser();
  const arity: Record<string, number> = {};
  for (const file of specFiles) {
    const schema = parser.parseFile(path.join(__dirname, '../../..', file));
    for (const nativeModule of Object.values(schema.modules)) {
      if (nativeModule.type !== 'NativeModule') continue;
      for (const method of nativeModule.spec.methods) {
        const fn =
          method.typeAnnotation.type === 'NullableTypeAnnotation'
            ? method.typeAnnotation.typeAnnotation
            : method.typeAnnotation;
        arity[method.name] = fn.params.length;
      }
    }
  }
  return arity;
}

// Core registers as StripeCoreSdk. Each mock follows its own spec.
const specArities = {
  StripeSdk: specArity('src/specs/NativeStripeSdkModule.ts'),
  StripeCoreSdk: specArity(
    'packages/core/src/specs/NativeStripeCoreSdkModule.ts'
  ),
  OnrampSdk: specArity('packages/onramp/src/specs/NativeOnrampSdkModule.ts'),
  StripePayments: specArity(
    'packages/payments/src/specs/NativeStripePaymentsModule.ts'
  ),
};

/**
 * Native calls whose argument count differs from the spec. Android rejects a
 * short call and iOS shifts the promise blocks into the missing arguments.
 */
function arityMismatches(
  moduleName: keyof typeof specArities,
  methods: Record<string, jest.Mock>
): string[] {
  const arity = specArities[moduleName];
  return Object.entries(methods).flatMap(([name, mock]) =>
    mock.mock.calls
      .filter((call) => name in arity && call.length !== arity[name])
      .map(
        (call) =>
          `${moduleName}.${name} called with ${call.length} arguments; the spec declares ${arity[name]}`
      )
  );
}

type Call = { mock: jest.Mock; args: any[] };

/**
 * Calls the public API for a fixture and returns the TurboModule mock that
 * should have received the fixture input, with the expected arguments.
 */
const adapters: Record<string, (input: Record<string, any>) => Promise<Call>> =
  {
    // Root initialise has no remaining public JS caller. The fixture still
    // pins the native StripeSdk.initialise method.
    'StripeSdk.initialise': async ({ params }) => {
      await native.initialise(params);
      return { mock: native.initialise, args: [params] };
    },
    'StripeCoreSdk.initialise': async ({ params }) => {
      const client = createStripeClient({
        publishableKey: params.publishableKey,
        stripeAccountId: params.stripeAccountId,
        iosMerchantIdentifier: params.merchantIdentifier,
        iosUrlScheme: params.urlScheme,
      });
      await installStripeClient(client);
      const sent = coreNative.initialise.mock.calls[0][0];
      const expected: Record<string, unknown> = {
        publishableKey: params.publishableKey,
        appInfo: sent.appInfo,
      };
      if (params.stripeAccountId !== undefined) {
        expected.stripeAccountId = params.stripeAccountId;
      }
      if (params.urlScheme !== undefined) {
        expected.urlScheme = params.urlScheme;
      }
      if (Platform.OS === 'ios' && params.merchantIdentifier !== undefined) {
        expected.merchantIdentifier = params.merchantIdentifier;
      }
      return { mock: coreNative.initialise, args: [expected] };
    },
    'StripeCoreSdk.configure': async ({ params }) => {
      await configureStripe({
        threeDSecure: params.threeDSecureParams,
        advancedFraudSignalsEnabled: params.advancedFraudSignalsEnabled,
      });
      return { mock: coreNative.configure, args: [params] };
    },
    'StripeCoreSdk.getConstants': async () => {
      const core = TurboModuleRegistry.getEnforcing(
        'StripeCoreSdk'
      ) as unknown as Record<string, jest.Mock>;
      core.getConstants();
      return { mock: coreNative.getConstants, args: [] };
    },
    'StripeSdk.createRadarSession': async () => {
      await stripe.createRadarSession();
      return { mock: native.createRadarSession, args: [] };
    },
    'StripeCoreSdk.createRadarSession': async ({ client }) => {
      const options = client ?? { publishableKey: 'pk_test_bridge_contracts' };
      const stripeClient = createStripeClient(options);
      await stripeClient.createRadarSession();
      const sent = coreNative.createRadarSession.mock.calls[0][0];
      return { mock: coreNative.createRadarSession, args: [sent] };
    },
    'OnrampSdk.initialise': async ({ params }) => {
      await withPlatform('android', async () => {
        const client = createStripeClient({
          publishableKey: params.publishableKey,
          stripeAccountId: params.stripeAccountId,
        });
        await installStripeClient(client);
      });
      const { appInfo } = onramp.initialise.mock.calls[0][0];
      return {
        mock: onramp.initialise,
        args: [
          {
            publishableKey: params.publishableKey,
            stripeAccountId: params.stripeAccountId,
            appInfo,
          },
        ],
      };
    },
    'StripePayments.createPaymentMethod': async ({ params, options }) => {
      await stripe.createPaymentMethod(toJs(params), toJs(options));
      return {
        mock: paymentsNative.createPaymentMethod,
        args: [params, options, null],
      };
    },
    'StripePayments.confirmPayment': async (input) => {
      const { paymentIntentClientSecret, params, options } = input;
      await stripe.confirmPayment(
        paymentIntentClientSecret,
        toJs(params ?? undefined),
        toJs(options)
      );
      return {
        mock: paymentsNative.confirmPayment,
        args: [paymentIntentClientSecret, params, options, null],
      };
    },
    'StripePayments.confirmSetupIntent': async (input) => {
      const { paymentIntentClientSecret, params, options } = input;
      await stripe.confirmSetupIntent(
        paymentIntentClientSecret,
        toJs(params),
        toJs(options)
      );
      return {
        mock: paymentsNative.confirmSetupIntent,
        args: [paymentIntentClientSecret, params, options, null],
      };
    },
    'StripePayments.createToken': async ({ params }) => {
      await stripe.createToken(toJs(params));
      return { mock: paymentsNative.createToken, args: [params] };
    },
    'StripeSdk.verifyMicrodeposits': async (input) => {
      const { isPaymentIntent, clientSecret, params } = input;
      await (isPaymentIntent
        ? stripe.verifyMicrodepositsForPayment(clientSecret, toJs(params))
        : stripe.verifyMicrodepositsForSetup(clientSecret, toJs(params)));
      return {
        mock: native.verifyMicrodeposits,
        args: [isPaymentIntent, clientSecret, params],
      };
    },
    'StripeSdk.collectBankAccount': async (input) => {
      const { isPaymentIntent, clientSecret, params } = input;
      await (isPaymentIntent
        ? stripe.collectBankAccountForPayment(clientSecret, toJs(params))
        : stripe.collectBankAccountForSetup(clientSecret, toJs(params)));
      return {
        mock: native.collectBankAccount,
        args: [isPaymentIntent, clientSecret, params],
      };
    },
    'StripePayments.initPaymentSheet': async ({ params }) => {
      await stripe.initPaymentSheet(toJs(params));
      return {
        mock: paymentsNative.initPaymentSheet,
        args: [{ ...params, sheetId: 'legacy-root-payment-sheet' }],
      };
    },
    'StripePayments.presentPaymentSheet': async ({ options }) => {
      await stripe.presentPaymentSheet(toJs(options));
      return {
        mock: paymentsNative.presentPaymentSheet,
        args: [{ ...options, sheetId: 'legacy-root-payment-sheet' }],
      };
    },
    'StripePayments.retrievePaymentIntent': async ({ clientSecret }) => {
      await stripe.retrievePaymentIntent(clientSecret);
      return {
        mock: paymentsNative.retrievePaymentIntent,
        args: [clientSecret, null],
      };
    },
    'StripePayments.retrieveSetupIntent': async ({ clientSecret }) => {
      await stripe.retrieveSetupIntent(clientSecret);
      return {
        mock: paymentsNative.retrieveSetupIntent,
        args: [clientSecret, null],
      };
    },
    'StripePayments.createTokenForCVCUpdate': async ({ cvc }) => {
      await stripe.createTokenForCVCUpdate(cvc);
      return {
        mock: paymentsNative.createTokenForCVCUpdate,
        args: [cvc, null],
      };
    },
    'StripePayments.handleNextAction': async ({
      paymentIntentClientSecret,
      returnURL,
    }) => {
      await stripe.handleNextAction(paymentIntentClientSecret, returnURL);
      return {
        mock: paymentsNative.handleNextAction,
        args: [paymentIntentClientSecret, returnURL ?? null, null],
      };
    },
    'StripePayments.handleNextActionForSetup': async ({
      setupIntentClientSecret,
      returnURL,
    }) => {
      await stripe.handleNextActionForSetup(setupIntentClientSecret, returnURL);
      return {
        mock: paymentsNative.handleNextActionForSetup,
        args: [setupIntentClientSecret, returnURL ?? null, null],
      };
    },
    'StripePayments.intentCreationCallback': async ({ result }) => {
      await stripe.initPaymentSheet({
        merchantDisplayName: 'Bridge Contracts',
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: CaptureMethod.Automatic,
          },
          confirmHandler: (_paymentMethod, _save, intentCreationCallback) =>
            intentCreationCallback(toJs(result)),
        },
      });
      mockListeners.onConfirmHandlerCallback({
        paymentMethod: {},
        shouldSavePaymentMethod: false,
      });
      return { mock: paymentsNative.intentCreationCallback, args: [result] };
    },
    'StripePayments.confirmationTokenCreationCallback': async ({ result }) => {
      await stripe.initPaymentSheet({
        merchantDisplayName: 'Bridge Contracts',
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: CaptureMethod.Automatic,
          },
          confirmationTokenConfirmHandler: (_token, intentCreationCallback) =>
            intentCreationCallback(toJs(result)),
        },
      });
      mockListeners.onConfirmationTokenHandlerCallback({
        confirmationToken: {},
      });
      return {
        mock: paymentsNative.confirmationTokenCreationCallback,
        args: [result],
      };
    },
    'StripePayments.customPaymentMethodResultCallback': async ({ result }) => {
      const requestId =
        result &&
        typeof result === 'object' &&
        typeof result.requestId === 'string'
          ? result.requestId
          : undefined;
      await stripe.initPaymentSheet({
        merchantDisplayName: 'Bridge Contracts',
        paymentIntentClientSecret: 'pi_bridge_secret_contracts',
        customPaymentMethodConfiguration: {
          customPaymentMethods: [{ id: 'cpmt_bridge' }],
          confirmCustomPaymentMethodCallback: (
            _customPaymentMethod,
            _billingDetails,
            resultHandler
          ) => {
            const appResult = toJs(result);
            if (appResult && typeof appResult === 'object') {
              delete appResult.requestId;
            }
            resultHandler(appResult);
          },
        },
      });
      mockListeners.onCustomPaymentMethodConfirmHandlerCallback({
        customPaymentMethod: {},
        billingDetails: null,
        requestId,
      });
      return {
        mock: paymentsNative.customPaymentMethodResultCallback,
        args: [result],
      };
    },
    'StripePayments.createEmbeddedPaymentElement': async (input) => {
      const { intentConfig, configuration } = input;
      const jsIntent = toJs(intentConfig);
      const jsConfiguration = toJs(configuration);
      renderHook(() => useEmbeddedPaymentElement(jsIntent, jsConfiguration));
      await waitFor(() =>
        expect(paymentsNative.createEmbeddedPaymentElement).toHaveBeenCalled()
      );
      return {
        mock: paymentsNative.createEmbeddedPaymentElement,
        args: [intentConfig, configuration],
      };
    },
    'StripePayments.updateEmbeddedPaymentElement': async ({ intentConfig }) => {
      const jsIntent = toJs(intentConfig);
      const configuration = { merchantDisplayName: 'Bridge Contracts' };
      const { result } = renderHook(() =>
        useEmbeddedPaymentElement(jsIntent, configuration)
      );
      await waitFor(() =>
        expect(paymentsNative.createEmbeddedPaymentElement).toHaveBeenCalled()
      );
      await act(async () => {
        await result.current.update(jsIntent);
      });
      return {
        mock: paymentsNative.updateEmbeddedPaymentElement,
        args: [intentConfig],
      };
    },
    ...customerSheetAndPlatformPayAdapters(),
    ...checkoutAndVerticalAdapters(),
    ...componentAdapters(),
  };

/**
 * Renders the public component with the fixture props and records the props
 * its native component receives, keyed like the fixture input.
 */
function renderedProps(
  element: React.ReactElement,
  nativeComponent: React.ComponentType<any>,
  keys: string[]
): Call {
  const { UNSAFE_getByType } = render(element);
  const props = UNSAFE_getByType(nativeComponent).props;
  const mock = jest.fn();
  mock(Object.fromEntries(keys.map((key) => [key, props[key]])));
  return { mock, args: [] };
}

/** A null per-call client is omitted. */
function comparedInput(input: Record<string, any>) {
  if (!('client' in input) || input.client != null) return input;
  const rest = { ...input };
  delete rest.client;
  return rest;
}

function componentAdapters(): typeof adapters {
  const component =
    (
      Component: React.ComponentType<any>,
      nativeComponent: React.ComponentType<any>,
      publicProps: (input: Record<string, any>) => Record<string, any> = toJs
    ) =>
    async (input: Record<string, any>) => {
      const compared = comparedInput(input);
      const call = renderedProps(
        <Component {...publicProps(input)} />,
        nativeComponent,
        Object.keys(compared)
      );
      return { ...call, args: [compared] };
    };
  return {
    'component:CardField': component(CardField, NativeCardField),
    'component:CardForm': component(CardForm, NativeCardForm),
    'component:PaymentMethodMessagingElementView': component(
      PaymentMethodMessagingElement,
      NativePaymentMethodMessagingElement,
      ({ appearance, configuration }) => ({
        appearance: toJs(appearance),
        configuration: toJs(configuration),
        onStateChange: jest.fn(),
      })
    ),
    'component:AddressSheetView': async (input) => {
      const compared = comparedInput(input);
      const Component =
        input.client != null ? PaymentsAddressSheet : RootAddressSheet;
      const publicProps = {
        visible: false,
        client: toJs(input.client),
        appearance: toJs(input.appearance),
        defaultValues: toJs(input.defaultValues),
        additionalFields: toJs(input.additionalFields),
        onSubmit: jest.fn(),
        onError: jest.fn(),
      };
      const call = renderedProps(
        <Component {...publicProps} />,
        NativeAddressSheet,
        Object.keys(compared)
      );
      return { ...call, args: [compared] };
    },
    'component:ApplePayButton': component(
      PlatformPayButton,
      NativeApplePayButton,
      () => ({
        onPress: jest.fn(),
        onShippingMethodSelected: jest.fn(),
        onShippingContactSelected: jest.fn(),
      })
    ),
    'component:AddToWalletButton': component(
      AddToWalletButton,
      NativeAddToWalletButton,
      ({ cardDetails, token, ephemeralKey }) => ({
        cardDetails: toJs(cardDetails),
        token: toJs(token),
        ephemeralKey: toJs(ephemeralKey),
        androidAssetSource: { uri: 'bridge-contracts.png' },
        onComplete: jest.fn(),
      })
    ),
    'component:EmbeddedPaymentElementView': async (input) => {
      const compared = comparedInput(input);
      const intentConfig = toJs(input.intentConfiguration);
      const configuration = toJs(input.configuration);
      // On Android the hook renders the native view directly from its props.
      const Host = () =>
        useEmbeddedPaymentElement(intentConfig, configuration)
          .embeddedPaymentElementView;
      const call = await withPlatform('android', async () =>
        renderedProps(
          <Host />,
          NativeEmbeddedPaymentElement,
          Object.keys(compared)
        )
      );
      return { ...call, args: [compared] };
    },
    'component:AuBECSDebitForm': component(
      AuBECSDebitForm,
      NativeAuBECSDebitForm,
      (input) => ({
        companyName: 'Bridge Contracts, Inc.',
        onComplete: jest.fn(),
        ...toJs(input),
      })
    ),
  };
}

/** A controller with a mocked native session; JS generates its controller ID. */
async function checkoutController() {
  const controller = await createCheckoutElements({
    clientSecret: 'cs_test_bridge_secret_contracts',
    returnURL: 'bridgecontracts://stripe-redirect',
  });
  return {
    controller,
    controllerId: paymentsNative.createCheckout.mock.calls[0][1],
  };
}

function checkoutAndVerticalAdapters(): typeof adapters {
  const onrampCall =
    (
      run: (hook: ReturnType<typeof useOnramp>, input: any) => Promise<unknown>,
      nativeMethod: string,
      params: string[]
    ) =>
    async (input: Record<string, any>) => {
      const { result } = renderHook(() => useOnramp());
      await run(result.current, input);
      return { mock: onramp[nativeMethod], args: params.map((p) => input[p]) };
    };
  return {
    'StripePayments.createCheckout': async ({ params }) => {
      await createCheckoutElements(toJs(params)).catch(() => undefined);
      const controllerId = paymentsNative.createCheckout.mock.calls[0]?.[1];
      expect(typeof controllerId).toBe('string');
      expect(controllerId.length).toBeGreaterThan(0);
      return {
        mock: paymentsNative.createCheckout,
        args: [params, expect.stringMatching(/\S/), null, true],
      };
    },
    'StripePayments.updateCheckoutShippingAddress': async ({ params }) => {
      const { controller, controllerId } = await checkoutController();
      await controller.updateShippingAddress(toJs(params));
      return {
        mock: paymentsNative.updateCheckoutShippingAddress,
        args: [controllerId, params],
      };
    },
    'StripePayments.confirmCheckout': async () => {
      const { controller, controllerId } = await checkoutController();
      await controller.confirm();
      return { mock: paymentsNative.confirmCheckout, args: [controllerId] };
    },
    'StripeSdk.collectBankAccountToken': async ({ clientSecret, params }) => {
      await stripe.collectBankAccountToken(clientSecret, toJs(params));
      return {
        mock: native.collectBankAccountToken,
        args: [clientSecret, params],
      };
    },
    'StripeSdk.collectFinancialConnectionsAccounts': async ({
      clientSecret,
      params,
    }) => {
      await stripe.collectFinancialConnectionsAccounts(
        clientSecret,
        toJs(params)
      );
      return {
        mock: native.collectFinancialConnectionsAccounts,
        args: [clientSecret, params],
      };
    },
    'StripeSdk.canAddCardToWallet': async ({ params }) => {
      await stripe.canAddCardToWallet(toJs(params));
      return { mock: native.canAddCardToWallet, args: [params] };
    },
    'StripeSdk.isCardInWallet': async ({ params }) => {
      await stripe.isCardInWallet(toJs(params));
      return { mock: native.isCardInWallet, args: [params] };
    },
    'OnrampSdk.configureOnramp': async ({ config, client }) => {
      if (client !== undefined) {
        await NativeOnrampSdk!.configureOnramp(toJs(config), client);
        return { mock: onramp.configureOnramp, args: [config, client] };
      }
      const { result } = renderHook(() => useOnramp());
      await result.current.configure(toJs(config));
      return { mock: onramp.configureOnramp, args: [config, null] };
    },
    'OnrampSdk.registerLinkUser': onrampCall(
      (hook, { info }) => hook.registerLinkUser(toJs(info)),
      'registerLinkUser',
      ['info']
    ),
    'OnrampSdk.attachKycInfo': onrampCall(
      (hook, { kycInfo }) => hook.attachKycInfo(toJs(kycInfo)),
      'attachKycInfo',
      ['kycInfo']
    ),
    'OnrampSdk.submitIdentifiers': onrampCall(
      (hook, { identifiers }) => hook.submitIdentifiers(toJs(identifiers)),
      'submitIdentifiers',
      ['identifiers']
    ),
    'OnrampSdk.presentKycInfoVerification': onrampCall(
      (hook, { updatedAddress }) =>
        hook.presentKycInfoVerification(toJs(updatedAddress)),
      'presentKycInfoVerification',
      ['updatedAddress']
    ),
    'OnrampSdk.collectPaymentMethod': onrampCall(
      (hook, { paymentMethod, platformPayParams }) =>
        hook.collectPaymentMethod(paymentMethod, toJs(platformPayParams)),
      'collectPaymentMethod',
      ['paymentMethod', 'platformPayParams']
    ),
    'OnrampSdk.getCryptoTokenDisplayData': onrampCall(
      (hook, { token }) => hook.getCryptoTokenDisplayData(toJs(token)),
      'getCryptoTokenDisplayData',
      ['token']
    ),
    'StripePayments.initLinkController': async ({ params }) => {
      await stripe.initLinkController(toJs(params));
      return { mock: paymentsNative.initLinkController, args: [params, null] };
    },
    'StripePayments.presentLinkController': async () => {
      await stripe.presentLinkController();
      return { mock: paymentsNative.presentLinkController, args: [] };
    },
    'StripePayments.confirmLinkControllerSetupIntent': async ({ params }) => {
      await stripe.confirmLinkControllerSetupIntent(params.clientSecret);
      return {
        mock: paymentsNative.confirmLinkControllerSetupIntent,
        args: [params, null],
      };
    },
  };
}

/** Lets awaited listener handlers run after a mocked native event. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function customerSheetAndPlatformPayAdapters(): typeof adapters {
  return {
    'StripePayments.initCustomerSheet': async ({
      params,
      customerAdapterOverrides,
    }) => {
      await CustomerSheet.initialize(toJs(params));
      return {
        mock: paymentsNative.initCustomerSheet,
        args: [params, customerAdapterOverrides, null, false],
      };
    },
    'StripePayments.presentCustomerSheet': async ({ params }) => {
      await CustomerSheet.present(toJs(params));
      return { mock: paymentsNative.presentCustomerSheet, args: [params] };
    },
    'StripePayments.customerSheetRequestCallback': async ({ response }) => {
      const { requestId, paymentMethods, paymentMethod } = response;
      if (paymentMethods) {
        await CustomerSheet.initialize({
          customerId: 'cus_bridge_contracts',
          customerEphemeralKeySecret: 'ek_test_bridge_contracts',
          customerAdapter: {
            fetchPaymentMethods: async () => toJs(paymentMethods),
          },
        });
        mockListeners.onCustomerAdapterFetchPaymentMethodsCallback({
          requestId,
        });
        await flush();
      } else if (paymentMethod) {
        await CustomerSheet.initialize({
          customerId: 'cus_bridge_contracts',
          customerEphemeralKeySecret: 'ek_test_bridge_contracts',
          customerAdapter: {
            attachPaymentMethod: async () => toJs(paymentMethod),
          },
        });
        mockListeners.onCustomerAdapterAttachPaymentMethodCallback({
          requestId,
          paymentMethodId: 'pm_bridge_contracts',
        });
        await flush();
      } else {
        await paymentsNative.customerSheetRequestCallback(response);
      }
      return {
        mock: paymentsNative.customerSheetRequestCallback,
        args: [response],
      };
    },
    'StripePayments.clientSecretProviderCustomerSessionClientSecretCallback':
      async ({ customerSessionClientSecret }) => {
        const { requestId, customerId, clientSecret, error } =
          customerSessionClientSecret;
        await CustomerSheet.initialize({
          intentConfiguration: {},
          clientSecretProvider: {
            provideSetupIntentClientSecret: async () => '',
            provideCustomerSessionClientSecret: async () => {
              if (error) throw new Error(error);
              return { customerId, clientSecret };
            },
          },
        });
        mockListeners.onCustomerSessionProviderCustomerSessionClientSecret({
          requestId,
        });
        await flush();
        return {
          mock: paymentsNative.clientSecretProviderCustomerSessionClientSecretCallback,
          args: [customerSessionClientSecret],
        };
      },
    'StripePayments.isPlatformPaySupported': async ({ params }) => {
      await stripe.isPlatformPaySupported(toJs(params));
      return { mock: paymentsNative.isPlatformPaySupported, args: [params] };
    },
    'StripePayments.createPlatformPayPaymentMethod': async (input) => {
      const { params, usesDeprecatedTokenFlow } = input;
      await (usesDeprecatedTokenFlow
        ? stripe.createPlatformPayToken(toJs(params))
        : stripe.createPlatformPayPaymentMethod(toJs(params)));
      return {
        mock: paymentsNative.createPlatformPayPaymentMethod,
        args: [params, usesDeprecatedTokenFlow, null],
      };
    },
    'StripePayments.confirmPlatformPay': async (input) => {
      const { clientSecret, params, isPaymentIntent } = input;
      await (isPaymentIntent
        ? stripe.confirmPlatformPayPayment(clientSecret, toJs(params))
        : stripe.confirmPlatformPaySetupIntent(clientSecret, toJs(params)));
      return {
        mock: paymentsNative.confirmPlatformPay,
        args: [clientSecret, params, isPaymentIntent],
      };
    },
    'StripePayments.updatePlatformPaySheet': async (input) => {
      const { summaryItems, shippingMethods, errors } = input;
      await stripe.updatePlatformPaySheet({
        applePay: { cartItems: summaryItems, shippingMethods, errors },
      });
      return {
        mock: paymentsNative.updatePlatformPaySheet,
        args: [summaryItems, shippingMethods, errors],
      };
    },
  };
}

async function withPlatform<T>(
  os: typeof Platform.OS,
  run: () => Promise<T>
): Promise<T> {
  const original = Platform.OS;
  Platform.OS = os;
  try {
    return await run();
  } finally {
    Platform.OS = original;
  }
}

const originalGetEnforcing =
  TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);
const originalGet = TurboModuleRegistry.get.bind(TurboModuleRegistry);

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of Object.keys(coreNative)) {
    delete coreNative[key];
  }
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeSdk') {
      return NativeStripeSdk;
    }
    if (name === 'StripePayments') {
      return NativeStripePayments;
    }
    if (name === 'StripeCoreSdk') {
      return new Proxy(
        {},
        {
          get: (_, method) => {
            const key = String(method);
            coreNative[key] ??= jest.fn(async () => ({}));
            return coreNative[key];
          },
        }
      );
    }
    return originalGetEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(((name: string) => {
    if (name === 'OnrampSdk') {
      return NativeOnrampSdk;
    }
    return originalGet(name);
  }) as typeof TurboModuleRegistry.get);
  (native.createRadarSession as jest.Mock).mockResolvedValue({
    id: 'rse_bridge',
  });
  coreNative.createRadarSession = jest.fn(async () => ({ id: 'rse_bridge' }));
});

afterEach(() => {
  try {
    expect([
      ...arityMismatches('StripeSdk', recorded.StripeSdk),
      ...arityMismatches('StripeCoreSdk', recorded.StripeCoreSdk),
      ...arityMismatches('OnrampSdk', recorded.OnrampSdk),
      ...arityMismatches('StripePayments', recorded.StripePayments),
    ]).toEqual([]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('finds the shared fixtures', () => {
  expect(fixtures.length).toBeGreaterThan(0);
  expect(Object.keys(adapters).length).toBeGreaterThan(0);
});

it('reports a native call whose argument count differs from the spec', () => {
  const collectBankAccount = jest.fn();
  collectBankAccount();
  const configureOnramp = jest.fn();
  configureOnramp({}, null);
  expect(arityMismatches('StripeSdk', { collectBankAccount })).toEqual([
    'StripeSdk.collectBankAccount called with 0 arguments; the spec declares 3',
  ]);
  expect(arityMismatches('OnrampSdk', { configureOnramp })).toEqual([]);
});

/**
 * Native calls written in root `src/` (outside tests and specs), with their
 * argument count, so call sites that no fixture adapter drives are checked too.
 */
function sourceNativeCalls(): {
  site: string;
  moduleName: keyof typeof specArities;
  name: string;
  args: number;
}[] {
  const receivers: Record<string, keyof typeof specArities> = {
    NativeStripeSdk: 'StripeSdk',
    NativeStripeSdkModule: 'StripeSdk',
    NativeStripePayments: 'StripePayments',
    NativeStripePaymentsModule: 'StripePayments',
    NativeOnrampSdk: 'OnrampSdk',
    requireOnrampModule: 'OnrampSdk',
  };
  const srcDir = path.join(__dirname, '../..');
  const files = (fs.readdirSync(srcDir, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => !/(^|\/)(__tests__|specs)\//.test(file));
  const calls: ReturnType<typeof sourceNativeCalls> = [];
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(path.join(srcDir, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const target = node.expression.expression;
        const receiver = ts.isCallExpression(target)
          ? target.expression.getText(source)
          : target.getText(source);
        const moduleName = receivers[receiver];
        const name = node.expression.name.text;
        if (moduleName && name in specArities[moduleName]) {
          const { line } = source.getLineAndCharacterOfPosition(
            node.getStart(source)
          );
          calls.push({
            site: `src/${file}:${line + 1}`,
            moduleName,
            name,
            args: node.arguments.some(ts.isSpreadElement)
              ? -1
              : node.arguments.length,
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

it('passes every spec argument at each native call site in src', () => {
  const calls = sourceNativeCalls();
  expect(calls.length).toBeGreaterThan(60);
  expect(
    calls.some(
      (call) =>
        call.site.startsWith('src/connect/EmbeddedComponent.tsx') &&
        call.name === 'collectBankAccountToken'
    )
  ).toBe(true);
  expect(
    calls
      .filter((call) => call.args !== specArities[call.moduleName][call.name])
      .map(
        (call) =>
          `${call.site}: ${call.moduleName}.${call.name} called with ${call.args} arguments; the spec declares ${specArities[call.moduleName][call.name]}`
      )
  ).toEqual([]);
});

const paymentsPackageOnlyMethods = new Set([
  'StripePayments.presentPlatformPay',
  'StripePayments.platformPayIntentCreationCallback',
  'StripePayments.platformPaySheetUpdateCallback',
]);

describe.each(
  fixtures.filter(
    ({ fixture }) => !paymentsPackageOnlyMethods.has(fixture.method)
  )
)('$name', ({ fixture }) => {
  it('passes the fixture input to the TurboModule unchanged', async () => {
    const adapter = adapters[fixture.method];
    if (!adapter) {
      throw new Error(`No JS adapter for ${fixture.method}`);
    }
    const { mock, args } = await adapter(fixture.input);
    // Heads do not append a trailing null for a per-call client.
    const expected = args;
    expect(mock).toHaveBeenCalledTimes(1);
    const received = fromNative(mock.mock.calls[0]);
    while (received.length > expected.length && received.at(-1) === undefined) {
      received.pop();
    }
    if (fixture.method === 'StripePayments.createEmbeddedPaymentElement') {
      expect(received[1]?.confirmSurfaceId).toEqual(expect.any(String));
      delete received[1]?.confirmSurfaceId;
      expect(received[1]?.paymentsTypedEvents).toBe(true);
      delete received[1]?.paymentsTypedEvents;
    }
    if (fixture.method === 'StripePayments.updateEmbeddedPaymentElement') {
      expect(received[0]?.confirmSurfaceId).toEqual(expect.any(String));
      delete received[0]?.confirmSurfaceId;
      if (received[0]?.paymentsTypedEvents !== undefined) {
        expect(received[0]?.paymentsTypedEvents).toBe(true);
        delete received[0]?.paymentsTypedEvents;
      }
    }
    if (fixture.method === 'component:EmbeddedPaymentElementView') {
      expect(received[0]?.configuration?.paymentsTypedEvents).toBe(true);
      delete received[0]?.configuration?.paymentsTypedEvents;
    }
    expect(received).toEqual(expected);
  });
});

it('sends appInfo from package.json with the Stripe client', async () => {
  const client = createStripeClient({
    publishableKey: 'pk_test_bridge_contracts',
  });
  await installStripeClient(client);
  expect(coreNative.initialise.mock.calls[0][0].appInfo).toEqual(
    expect.objectContaining({
      name: pjson.name,
      version: pjson.version,
      url: pjson.repository,
    })
  );
});
