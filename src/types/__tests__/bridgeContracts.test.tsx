/**
 * Bridge contract fixtures, JS side: each fixture's input is passed through
 * the public API, and the test asserts the exact arguments that reach the
 * TurboModule. The native halves live in ios/Tests/BridgeContractTests.swift
 * and android/.../bridgecontracts/BridgeContractTest.kt; the fixture types
 * are checked by packages/bridge-contracts/scripts/check.mjs.
 */
import fs from 'fs';
import path from 'path';
import { TypeScriptParser } from '@react-native/codegen/lib/parsers/typescript/parser';
import * as ts from 'typescript';
import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import React from 'react';
import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  NativeApplePayButton,
  NativeAuBECSDebitForm,
  NativeCardField,
  NativeCardForm,
  NativeEmbeddedPaymentElement,
  NativePaymentMethodMessagingElement,
} from '@stripe/react-native-payments';
import { CardField } from '../../components/CardField';
import { CardForm } from '../../components/CardForm';
import { AuBECSDebitForm } from '../../components/AuBECSDebitForm';
import { PaymentMethodMessagingElement } from '../../components/PaymentMethodMessagingElement';
// eslint-disable-next-line import/no-relative-packages
import { AddressSheet as PaymentsAddressSheet } from '../../../packages/payments/src/AddressSheet';
import { PlatformPayButton } from '../../components/PlatformPayButton';
import { AddToWalletButton } from '../../components/AddToWalletButton';
import NativeAddToWalletButton from '../../specs/NativeAddToWalletButton';
import NativeStripeSdk from '../../specs/NativeStripeSdkModule';
import NativeOnrampSdk from '../../specs/NativeOnrampSdkModule';
import * as stripe from '../../functions';
import {
  configureStripe,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
} from '@stripe/react-native-core';
import {
  collectBankAccountForPayment,
  collectBankAccountForSetup,
  collectBankAccountToken,
  collectFinancialConnectionsAccounts,
  verifyMicrodepositsForPayment,
  verifyMicrodepositsForSetup,
} from '@stripe/react-native-financial-connections';
// eslint-disable-next-line import/no-relative-packages
import { createLinkController } from '../../../packages/payments/link';
import { CustomerSheet } from '../../components/CustomerSheet';
// eslint-disable-next-line import/no-relative-packages
import { createCustomerSheet } from '../../../packages/payments/src/customerSheet';
// eslint-disable-next-line import/no-relative-packages
import { createFlowController } from '../../../packages/payments/src/paymentSheet';
import { createCheckoutElements } from '../../checkout/createCheckoutElements';
import { useOnramp } from '../../hooks/useOnramp';
import { useEmbeddedPaymentElement } from '../EmbeddedPaymentElement';
import { CaptureMethod, type IntentConfiguration } from '../PaymentSheet';
import pjson from '../../../package.json';

const FUNCTION = '$function';

const mockListeners: Record<string, (payload: any) => void> = {};

jest.mock('../../events', () => ({
  addListener: (event: string, handler: (payload: any) => void) => {
    mockListeners[event] = handler;
    return { remove: jest.fn() };
  },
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
jest.mock(
  '@stripe/react-native-payments/src/specs/NativeStripePaymentsModule',
  () => mockTurboModule()
);
jest.mock('../../specs/NativeOnrampSdkModule', () => mockTurboModule());

type Fixture = {
  method: string;
  platforms?: Array<'ios' | 'android'>;
  input: Record<string, any>;
  expect?: { shared?: Record<string, unknown> };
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
const onramp = NativeOnrampSdk as unknown as Record<string, jest.Mock>;

type RecordedMethods = {
  mockMethods: Record<string, jest.Mock>;
  default: Record<string, jest.Mock>;
};
const paymentsModule = jest.requireMock<RecordedMethods>(
  '@stripe/react-native-payments/src/specs/NativeStripePaymentsModule'
);
const payments = paymentsModule.default;
const recorded = {
  StripeSdk: jest.requireMock<RecordedMethods>(
    '../../specs/NativeStripeSdkModule'
  ).mockMethods,
  StripePayments: paymentsModule.mockMethods,
  OnrampSdk: jest.requireMock<RecordedMethods>(
    '../../specs/NativeOnrampSdkModule'
  ).mockMethods,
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

// The core spec registers as StripeSdk too, so its methods share that mock.
const specArities = {
  StripeSdk: specArity(
    'src/specs/NativeStripeSdkModule.ts',
    'packages/core/src/specs/NativeStripeCoreSdkModule.ts'
  ),
  StripePayments: specArity(
    'packages/payments/src/specs/NativeStripePaymentsModule.ts'
  ),
  StripeFinancialConnections: specArity(
    'packages/financial-connections/src/specs/NativeStripeFinancialConnectionsModule.ts'
  ),
  OnrampSdk: specArity('src/specs/NativeOnrampSdkModule.ts'),
};

const financialConnectionsMethods: Record<string, jest.Mock> = {};
const financialConnections = new Proxy({} as Record<string, jest.Mock>, {
  get(_target, name) {
    const key = String(name);
    financialConnectionsMethods[key] ??= jest.fn(async () => ({}));
    return financialConnectionsMethods[key];
  },
});

function bridgeFinancialConnectionsClient(client: unknown) {
  if (client === null) {
    return null;
  }
  if (client != null && typeof client === 'object') {
    return createStripeClient(
      client as {
        publishableKey: string;
        stripeAccountId?: string;
        merchantIdentifier?: string;
        urlScheme?: string;
      }
    );
  }
  return createStripeClient({ publishableKey: 'pk_test_bridge_contracts' });
}

async function financialConnectionsCall(
  method: jest.Mock,
  run: () => Promise<unknown>,
  args: unknown[]
): Promise<Call> {
  try {
    await run();
  } catch (error) {
    if (method.mock.calls.length > 0) {
      throw error;
    }
    const failed = error as { code?: string; message?: string };
    return {
      mock: method,
      args: [],
      preNativeError: {
        code: String(failed.code),
        message: String(failed.message),
      },
    };
  }
  return { mock: method, args };
}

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
      .filter((call) => call.length !== arity[name])
      .map(
        (call) =>
          `${moduleName}.${name} called with ${call.length} arguments; the spec declares ${arity[name]}`
      )
  );
}

type Call = {
  mock: jest.Mock;
  args: any[];
  preNativeError?: { code: string; message: string };
};

/**
 * Calls the public API for a fixture and returns the TurboModule mock that
 * should have received the fixture input, with the expected arguments.
 */
const adapters: Record<string, (input: Record<string, any>) => Promise<Call>> =
  {
    'StripeSdk.initialise': async ({ params }) => {
      const client = createStripeClient({
        publishableKey: params.publishableKey,
        stripeAccountId: params.stripeAccountId,
        iosMerchantIdentifier: params.merchantIdentifier,
        iosUrlScheme: params.urlScheme,
      });
      await installStripeClient(client);
      const sent = native.initialise.mock.calls[0][0];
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
      return { mock: native.initialise, args: [expected] };
    },
    'StripeSdk.configure': async ({ params }) => {
      await configureStripe({
        threeDSecure: params.threeDSecureParams,
        advancedFraudSignalsEnabled: params.advancedFraudSignalsEnabled,
      });
      return { mock: native.configure, args: [params] };
    },
    'StripeSdk.getConstants': async () => {
      native.getConstants();
      return { mock: native.getConstants, args: [] };
    },
    'StripeSdk.createRadarSession': async ({ client }) => {
      if (client === undefined) {
        await stripe.createRadarSession();
        return { mock: native.createRadarSession, args: [null] };
      }
      await createStripeClient(client).createRadarSession();
      return { mock: native.createRadarSession, args: [client] };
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
      return { mock: payments.createPaymentMethod, args: [params, options] };
    },
    'StripePayments.confirmPayment': async (input) => {
      const { paymentIntentClientSecret, params, options } = input;
      await stripe.confirmPayment(
        paymentIntentClientSecret,
        toJs(params ?? undefined),
        toJs(options)
      );
      return {
        mock: payments.confirmPayment,
        args: [paymentIntentClientSecret, params, options],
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
        mock: payments.confirmSetupIntent,
        args: [paymentIntentClientSecret, params, options],
      };
    },
    'StripePayments.handleNextAction': async ({
      paymentIntentClientSecret,
    }) => {
      await stripe.handleNextAction(paymentIntentClientSecret);
      return {
        mock: payments.handleNextAction,
        args: [paymentIntentClientSecret, null],
      };
    },
    'StripePayments.handleNextActionForSetup': async ({
      setupIntentClientSecret,
    }) => {
      await stripe.handleNextActionForSetup(setupIntentClientSecret);
      return {
        mock: payments.handleNextActionForSetup,
        args: [setupIntentClientSecret, null],
      };
    },
    'StripePayments.retrievePaymentIntent': async ({ clientSecret }) => {
      await stripe.retrievePaymentIntent(clientSecret);
      return { mock: payments.retrievePaymentIntent, args: [clientSecret] };
    },
    'StripePayments.retrieveSetupIntent': async ({ clientSecret }) => {
      await stripe.retrieveSetupIntent(clientSecret);
      return { mock: payments.retrieveSetupIntent, args: [clientSecret] };
    },
    'StripePayments.createTokenForCVCUpdate': async ({ cvc }) => {
      await stripe.createTokenForCVCUpdate(cvc);
      return { mock: payments.createTokenForCVCUpdate, args: [cvc] };
    },
    'StripePayments.createToken': async ({ params }) => {
      await stripe.createToken(toJs(params));
      return { mock: payments.createToken, args: [params] };
    },
    'StripeFinancialConnections.verifyMicrodeposits': async (input) => {
      const { isPaymentIntent, clientSecret, params, client } = input;
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.verifyMicrodeposits,
        () =>
          isPaymentIntent
            ? verifyMicrodepositsForPayment(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              )
            : verifyMicrodepositsForSetup(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              ),
        stripeClient
          ? [
              isPaymentIntent,
              clientSecret,
              params,
              resolveClientArgs(stripeClient),
            ]
          : []
      );
    },
    'StripeFinancialConnections.collectBankAccount': async (input) => {
      const { isPaymentIntent, clientSecret, params, client } = input;
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectBankAccount,
        () =>
          isPaymentIntent
            ? collectBankAccountForPayment(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              )
            : collectBankAccountForSetup(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              ),
        stripeClient
          ? [
              isPaymentIntent,
              clientSecret,
              params,
              resolveClientArgs(stripeClient),
            ]
          : []
      );
    },
    'StripePayments.initPaymentSheet': async ({ params }) => {
      await stripe.initPaymentSheet(toJs(params));
      return { mock: payments.initPaymentSheet, args: [params] };
    },
    'StripePayments.presentPaymentSheet': async ({ options }) => {
      await stripe.presentPaymentSheet(toJs(options));
      return { mock: payments.presentPaymentSheet, args: [options] };
    },
    'StripePayments.confirmPaymentSheetPayment': async () => {
      await stripe.confirmPaymentSheetPayment();
      expect(payments.confirmPaymentSheetPayment).toHaveBeenCalledTimes(1);
      expect(payments.confirmPaymentSheetPayment).toHaveBeenCalledWith(null);
      expect(native.confirmPaymentSheetPayment).not.toHaveBeenCalled();
      payments.confirmPaymentSheetPayment.mockClear();

      const flow = await withPlatform('android', () =>
        createFlowController(
          createStripeClient({ publishableKey: 'pk_test_bridge_contracts' }),
          {
            merchantDisplayName: 'Bridge Contracts',
            paymentIntentClientSecret: 'pi_bridge_secret_contracts',
            returnURL: 'example://stripe',
          }
        )
      );
      await flow.confirm();
      const initCalls = payments.initPaymentSheet.mock.calls;
      const initParams = initCalls[initCalls.length - 1]?.[0] as {
        confirmSurfaceId?: string;
      };
      const confirmSurfaceId = initParams?.confirmSurfaceId;
      expect(typeof confirmSurfaceId).toBe('string');
      expect(confirmSurfaceId).not.toBe('');
      await flow.destroy();
      return {
        mock: payments.confirmPaymentSheetPayment,
        args: [{ confirmSurfaceId }],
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
      return { mock: payments.intentCreationCallback, args: [result] };
    },
    'StripePayments.platformPayIntentCreationCallback': async ({ result }) => {
      await payments.platformPayIntentCreationCallback(toJs(result));
      return {
        mock: payments.platformPayIntentCreationCallback,
        args: [result],
      };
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
        mock: payments.confirmationTokenCreationCallback,
        args: [result],
      };
    },
    'StripePayments.customPaymentMethodResultCallback': async ({ result }) => {
      await stripe.initPaymentSheet({
        merchantDisplayName: 'Bridge Contracts',
        paymentIntentClientSecret: 'pi_bridge_secret_contracts',
        customPaymentMethodConfiguration: {
          customPaymentMethods: [{ id: 'cpmt_bridge' }],
          confirmCustomPaymentMethodCallback: (
            _customPaymentMethod,
            _billingDetails,
            resultHandler
          ) => resultHandler(toJs(result)),
        },
      });
      mockListeners.onCustomPaymentMethodConfirmHandlerCallback({
        customPaymentMethod: {},
        billingDetails: null,
      });
      return {
        mock: payments.customPaymentMethodResultCallback,
        args: [result],
      };
    },
    'StripePayments.createEmbeddedPaymentElement': async (input) => {
      const { intentConfig, configuration } = input;
      const jsIntent = toJs(intentConfig);
      const jsConfiguration = toJs(configuration);
      renderHook(() => useEmbeddedPaymentElement(jsIntent, jsConfiguration));
      await waitFor(() =>
        expect(payments.createEmbeddedPaymentElement).toHaveBeenCalled()
      );
      return {
        mock: payments.createEmbeddedPaymentElement,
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
        expect(payments.createEmbeddedPaymentElement).toHaveBeenCalled()
      );
      await act(async () => {
        await result.current.update(jsIntent);
      });
      return {
        mock: payments.updateEmbeddedPaymentElement,
        args: [intentConfig],
      };
    },
    'StripePayments.confirmEmbeddedPaymentElement': async ({
      viewTag,
      confirmSurfaceId,
    }) =>
      withPlatform('ios', async () => {
        const jsIntent: IntentConfiguration = {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: CaptureMethod.Automatic,
          },
          confirmHandler: jest.fn(),
        };
        const configuration = { merchantDisplayName: 'Bridge Contracts' };
        const { result } = renderHook(() =>
          useEmbeddedPaymentElement(jsIntent, configuration)
        );
        await waitFor(async () => {
          await result.current.confirm();
        });
        return {
          mock: payments.confirmEmbeddedPaymentElement,
          args: [viewTag, confirmSurfaceId],
        };
      }),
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

function componentAdapters(): typeof adapters {
  const component =
    (
      Component: React.ComponentType<any>,
      nativeComponent: React.ComponentType<any>,
      publicProps: (input: Record<string, any>) => Record<string, any> = toJs
    ) =>
    async (input: Record<string, any>) => {
      const call = renderedProps(
        <Component {...publicProps(input)} />,
        nativeComponent,
        Object.keys(input)
      );
      return { ...call, args: [input] };
    };
  return {
    'component:CardField': component(CardField, NativeCardField),
    'component:CardForm': component(CardForm, NativeCardForm),
    'component:PaymentMethodMessagingElementView': component(
      PaymentMethodMessagingElement,
      NativePaymentMethodMessagingElement
    ),
    'component:AddressSheetView': async (input) => {
      const call = renderedProps(
        <PaymentsAddressSheet
          visible={false}
          appearance={toJs(input.appearance)}
          defaultValues={toJs(input.defaultValues)}
          additionalFields={toJs(input.additionalFields)}
          client={
            input.client == null
              ? undefined
              : createStripeClient(toJs(input.client))
          }
          onSubmit={jest.fn()}
          onError={jest.fn()}
        />,
        'AddressSheetView' as never,
        Object.keys(input)
      );
      return { ...call, args: [input] };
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
          Object.keys(input)
        )
      );
      return { ...call, args: [input] };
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
  return { controller, controllerId: payments.createCheckout.mock.calls[0][1] };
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
      const controllerId = payments.createCheckout.mock.calls[0][1];
      return { mock: payments.createCheckout, args: [params, controllerId] };
    },
    'StripePayments.updateCheckoutShippingAddress': async ({ params }) => {
      const { controller, controllerId } = await checkoutController();
      await controller.updateShippingAddress(toJs(params));
      return {
        mock: payments.updateCheckoutShippingAddress,
        args: [controllerId, params],
      };
    },
    'StripePayments.confirmCheckout': async () => {
      const { controller, controllerId } = await checkoutController();
      await controller.confirm();
      return { mock: payments.confirmCheckout, args: [controllerId] };
    },
    'StripeFinancialConnections.collectBankAccountToken': async ({
      clientSecret,
      params,
      client,
    }) => {
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectBankAccountToken,
        () =>
          collectBankAccountToken(
            stripeClient as NonNullable<typeof stripeClient>,
            clientSecret,
            toJs(params)
          ),
        stripeClient
          ? [clientSecret, params, resolveClientArgs(stripeClient)]
          : []
      );
    },
    'StripeFinancialConnections.collectFinancialConnectionsAccounts': async ({
      clientSecret,
      params,
      client,
    }) => {
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectFinancialConnectionsAccounts,
        () =>
          collectFinancialConnectionsAccounts(
            stripeClient as NonNullable<typeof stripeClient>,
            clientSecret,
            toJs(params)
          ),
        stripeClient
          ? [clientSecret, params, resolveClientArgs(stripeClient)]
          : []
      );
    },
    'StripeSdk.canAddCardToWallet': async ({ params }) => {
      await stripe.canAddCardToWallet(toJs(params));
      return { mock: native.canAddCardToWallet, args: [params] };
    },
    'StripeSdk.isCardInWallet': async ({ params }) => {
      await stripe.isCardInWallet(toJs(params));
      return { mock: native.isCardInWallet, args: [params] };
    },
    'OnrampSdk.configureOnramp': onrampCall(
      (hook, { config }) => hook.configure(toJs(config)),
      'configureOnramp',
      ['config']
    ),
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
      const configuration = toJs(params);
      const linkClient = createStripeClient({
        publishableKey: 'pk_test_link_controller_bridge',
      });
      if (configuration.merchantDisplayName == null) {
        await stripe.initLinkController(configuration);
        return { mock: payments.initLinkController, args: [params, null] };
      }
      await createLinkController(linkClient, configuration);
      return {
        mock: payments.initLinkController,
        args: [params, { publishableKey: 'pk_test_link_controller_bridge' }],
      };
    },
    'StripePayments.presentLinkController': async () => {
      const link = await createLinkController(
        createStripeClient({
          publishableKey: 'pk_test_link_controller_bridge',
        }),
        { merchantDisplayName: 'Bridge Contracts, Inc.' }
      );
      await link.present();
      return { mock: payments.presentLinkController, args: [] };
    },
    'StripePayments.confirmLinkControllerSetupIntent': async ({ params }) => {
      const link = await createLinkController(
        createStripeClient({
          publishableKey: 'pk_test_link_controller_bridge',
        }),
        { merchantDisplayName: 'Bridge Contracts, Inc.' }
      );
      await link.confirmSetupIntent(params.clientSecret);
      return {
        mock: payments.confirmLinkControllerSetupIntent,
        args: [params],
      };
    },
  };
}

/** Lets awaited listener handlers run after a mocked native event. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function customerSheetAndPlatformPayAdapters(): typeof adapters {
  const adapterCallback =
    (
      adapterMethod: 'attachPaymentMethod' | 'detachPaymentMethod',
      event: string,
      nativeMethod: string
    ) =>
    async ({ paymentMethod }: Record<string, any>) => {
      await CustomerSheet.initialize({
        customerId: 'cus_bridge_contracts',
        customerEphemeralKeySecret: 'ek_test_bridge_contracts',
        customerAdapter: { [adapterMethod]: async () => toJs(paymentMethod) },
      });
      mockListeners[event]({ paymentMethodId: 'pm_bridge_contracts' });
      await flush();
      return { mock: payments[nativeMethod], args: [paymentMethod] };
    };
  return {
    'StripePayments.initCustomerSheet': async ({ params }) => {
      await CustomerSheet.initialize(toJs(params));
      const overrides = payments.initCustomerSheet.mock.calls[0][1];
      return { mock: payments.initCustomerSheet, args: [params, overrides] };
    },
    'StripePayments.presentCustomerSheet': async ({ params }) => {
      await CustomerSheet.present(toJs(params));
      return { mock: payments.presentCustomerSheet, args: [params] };
    },
    'StripePayments.customerAdapterFetchPaymentMethodsCallback': async ({
      paymentMethods,
    }) => {
      await CustomerSheet.initialize({
        customerId: 'cus_bridge_contracts',
        customerEphemeralKeySecret: 'ek_test_bridge_contracts',
        customerAdapter: {
          fetchPaymentMethods: async () => toJs(paymentMethods),
        },
      });
      mockListeners.onCustomerAdapterFetchPaymentMethodsCallback({});
      await flush();
      return {
        mock: payments.customerAdapterFetchPaymentMethodsCallback,
        args: [paymentMethods],
      };
    },
    'StripePayments.customerAdapterAttachPaymentMethodCallback':
      adapterCallback(
        'attachPaymentMethod',
        'onCustomerAdapterAttachPaymentMethodCallback',
        'customerAdapterAttachPaymentMethodCallback'
      ),
    'StripePayments.customerAdapterDetachPaymentMethodCallback':
      adapterCallback(
        'detachPaymentMethod',
        'onCustomerAdapterDetachPaymentMethodCallback',
        'customerAdapterDetachPaymentMethodCallback'
      ),
    'StripePayments.customerAdapterCallbackFailed': async ({
      callback,
      message,
    }) => {
      await withPlatform('android', async () => {
        const sheet = await createCustomerSheet(
          createStripeClient({ publishableKey: 'pk_test_bridge_contracts' }),
          {
            customerId: 'cus_bridge_contracts',
            customerEphemeralKeySecret: 'ek_test_bridge_contracts',
            customerAdapter: {
              fetchPaymentMethods: async () => {
                throw new Error(message);
              },
            },
          }
        );
        DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
        await flush();
        await sheet.destroy();
      });
      return {
        mock: payments.customerAdapterCallbackFailed,
        args: [callback, message],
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
          mock: payments.clientSecretProviderCustomerSessionClientSecretCallback,
          args: [customerSessionClientSecret],
        };
      },
    'StripePayments.isPlatformPaySupported': async ({ params }) => {
      await stripe.isPlatformPaySupported(toJs(params));
      return { mock: payments.isPlatformPaySupported, args: [params] };
    },
    'StripePayments.createPlatformPayPaymentMethod': async (input) => {
      const { params, usesDeprecatedTokenFlow } = input;
      await (usesDeprecatedTokenFlow
        ? stripe.createPlatformPayToken(toJs(params))
        : stripe.createPlatformPayPaymentMethod(toJs(params)));
      return {
        mock: payments.createPlatformPayPaymentMethod,
        args: [params, usesDeprecatedTokenFlow],
      };
    },
    'StripePayments.confirmPlatformPay': async (input) => {
      const { clientSecret, params, isPaymentIntent } = input;
      await (isPaymentIntent
        ? stripe.confirmPlatformPayPayment(clientSecret, toJs(params))
        : stripe.confirmPlatformPaySetupIntent(clientSecret, toJs(params)));
      return {
        mock: payments.confirmPlatformPay,
        args: [clientSecret, params, isPaymentIntent],
      };
    },
    'StripePayments.confirmPlatformPayDeferred': async (input) => {
      const { params, isPaymentIntent, client } = input;
      await payments.confirmPlatformPayDeferred(
        toJs(params),
        isPaymentIntent,
        toJs(client)
      );
      return {
        mock: payments.confirmPlatformPayDeferred,
        args: [params, isPaymentIntent, client],
      };
    },
    'StripePayments.updatePlatformPaySheet': async (input) => {
      const { summaryItems, shippingMethods, errors } = input;
      await stripe.updatePlatformPaySheet({
        applePay: { cartItems: summaryItems, shippingMethods, errors },
      });
      return {
        mock: payments.updatePlatformPaySheet,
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
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return payments;
    }
    if (name === 'StripeFinancialConnections') {
      return financialConnections;
    }
    if (name === 'StripeSdk' || name === 'StripeUnextracted') {
      return NativeStripeSdk;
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
  financialConnections.collectBankAccountToken.mockResolvedValue({
    session: { id: 'fcsess_bridge' },
    token: { id: 'btok_bridge' },
  });
  financialConnections.collectFinancialConnectionsAccounts.mockResolvedValue({
    session: { id: 'fcsess_bridge' },
  });
  financialConnections.collectBankAccount.mockResolvedValue({
    paymentIntent: { id: 'pi_bridge' },
    setupIntent: { id: 'seti_bridge' },
  });
  financialConnections.verifyMicrodeposits.mockResolvedValue({
    paymentIntent: { id: 'pi_bridge' },
    setupIntent: { id: 'seti_bridge' },
  });
});

afterEach(() => {
  try {
    expect([
      ...arityMismatches('StripeSdk', recorded.StripeSdk),
      ...arityMismatches('StripePayments', recorded.StripePayments),
      ...arityMismatches(
        'StripeFinancialConnections',
        financialConnectionsMethods
      ),
      ...arityMismatches('OnrampSdk', recorded.OnrampSdk),
    ]).toEqual([]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('finds the shared fixtures', () => {
  expect(fixtures.length).toBeGreaterThan(0);
});

it('reports a native call whose argument count differs from the spec', () => {
  const createToken = jest.fn();
  createToken({ type: 'Card' });
  const configureOnramp = jest.fn();
  configureOnramp({}, null);
  expect(arityMismatches('StripePayments', { createToken })).toEqual([
    'StripePayments.createToken called with 1 arguments; the spec declares 2',
  ]);
  expect(arityMismatches('OnrampSdk', { configureOnramp })).toEqual([]);
});

/**
 * Native calls written in root `src/`, `packages/payments/src`, and
 * `packages/financial-connections/src` (outside tests and specs), with their
 * argument count, so call sites that no fixture adapter drives are checked
 * too. Payment calls live in the payments package. Financial Connections
 * calls live in that package.
 */
function sourceNativeCalls(): {
  site: string;
  moduleName: keyof typeof specArities;
  name: string;
  args: number;
}[] {
  const roots: Array<{
    dir: string;
    sitePrefix: string;
    extraReceivers?: Record<string, keyof typeof specArities>;
  }> = [
    { dir: path.join(__dirname, '../..'), sitePrefix: 'src' },
    {
      dir: path.join(__dirname, '../../../packages/payments/src'),
      sitePrefix: 'packages/payments/src',
      extraReceivers: {
        nativeSdk: 'StripePayments',
        sdk: 'StripePayments',
      },
    },
    {
      dir: path.join(__dirname, '../../../packages/financial-connections/src'),
      sitePrefix: 'packages/financial-connections/src',
      extraReceivers: {
        sdk: 'StripeFinancialConnections',
        getNativeFinancialConnections: 'StripeFinancialConnections',
      },
    },
  ];
  const calls: ReturnType<typeof sourceNativeCalls> = [];
  for (const root of roots) {
    const files = (fs.readdirSync(root.dir, { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => !/(^|\/)(__tests__|specs)\//.test(file));
    for (const file of files) {
      collectSourceNativeCalls(
        calls,
        root.dir,
        root.sitePrefix,
        file,
        root.extraReceivers
      );
    }
  }
  return calls;
}

function collectSourceNativeCalls(
  calls: ReturnType<typeof sourceNativeCalls>,
  srcDir: string,
  sitePrefix: string,
  file: string,
  extraReceivers?: Record<string, keyof typeof specArities>
): void {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(srcDir, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const receivers: Record<string, keyof typeof specArities> = {
    NativeOnrampSdk: 'OnrampSdk',
    requireOnrampModule: 'OnrampSdk',
    nativeUnextracted: 'StripeSdk',
    ...extraReceivers,
  };
  source.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !node.importClause?.name) return;
    if (!ts.isStringLiteral(node.moduleSpecifier)) return;
    const from = node.moduleSpecifier.text;
    const local = node.importClause.name.text;
    if (from.includes('NativeStripePaymentsModule')) {
      receivers[local] = 'StripePayments';
    } else if (
      from.endsWith('NativeStripeSdkModule') ||
      local === 'NativeStripeSdk' ||
      local === 'NativeStripeSdkModule'
    ) {
      receivers[local] = 'StripeSdk';
    } else if (from.endsWith('NativeOnrampSdkModule')) {
      receivers[local] = 'OnrampSdk';
    }
  });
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
          site: `${sitePrefix}/${file}:${line + 1}`,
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

it('passes every spec argument at each native call site in src', () => {
  const calls = sourceNativeCalls();
  expect(calls.length).toBeGreaterThan(60);
  expect(
    calls.some(
      (call) =>
        call.site.startsWith(
          'packages/financial-connections/src/functions.ts'
        ) &&
        call.moduleName === 'StripeFinancialConnections' &&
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

// Android TurboModules reject a call with fewer arguments than the spec
// declares, so the root API passes these methods' trailing client as null.
const callClientMethods = new Set([
  'StripePayments.createPaymentMethod',
  'StripePayments.handleNextAction',
  'StripePayments.handleNextActionForSetup',
  'StripePayments.confirmPayment',
  'StripePayments.confirmSetupIntent',
  'StripePayments.retrievePaymentIntent',
  'StripePayments.retrieveSetupIntent',
  'StripePayments.initPaymentSheet',
  'StripePayments.createTokenForCVCUpdate',
  'StripePayments.createToken',
  'StripePayments.createPlatformPayPaymentMethod',
  'StripePayments.confirmPlatformPay',
  'StripePayments.initCustomerSheet',
  'StripePayments.createEmbeddedPaymentElement',
  'StripePayments.createCheckout',
  'OnrampSdk.configureOnramp',
]);

describe.each(fixtures)('$name', ({ fixture }) => {
  it('passes the fixture input to the TurboModule unchanged', async () => {
    const adapter = adapters[fixture.method];
    if (!adapter) {
      throw new Error(`No JS adapter for ${fixture.method}`);
    }
    const { mock, args, preNativeError } = await adapter(fixture.input);
    if (preNativeError) {
      expect(mock).not.toHaveBeenCalled();
      const shared = fixture.expect?.shared ?? {};
      const expectedMessage = shared['result.error.message'];
      if (typeof expectedMessage === 'string') {
        expect(preNativeError).toEqual({
          code: shared['result.error.code'],
          message: expectedMessage,
        });
      } else {
        expect(preNativeError).toEqual({
          code: 'Failed',
          message: 'A StripeClient is required.',
        });
      }
      return;
    }
    const expected = callClientMethods.has(fixture.method)
      ? [...args, null]
      : args;
    expect(mock).toHaveBeenCalledTimes(1);
    const methodName = fixture.method.startsWith('StripePayments.')
      ? fixture.method.slice('StripePayments.'.length)
      : fixture.method.startsWith('StripeSdk.')
        ? fixture.method.slice('StripeSdk.'.length)
        : '';
    if (methodName && methodName in specArities.StripePayments) {
      expect(payments[methodName]).toHaveBeenCalledTimes(1);
      expect(native[methodName]).not.toHaveBeenCalled();
    }
    const received = fromNative(mock.mock.calls[0]);
    while (received.length > expected.length && received.at(-1) === undefined) {
      received.pop();
    }
    expect(received).toEqual(expected);
  });
});

it('sends appInfo from package.json with the Stripe client', async () => {
  const client = createStripeClient({
    publishableKey: 'pk_test_bridge_contracts',
  });
  await installStripeClient(client);
  expect(native.initialise.mock.calls[0][0].appInfo).toEqual(
    expect.objectContaining({
      name: pjson.name,
      version: pjson.version,
      url: pjson.repository,
    })
  );
});
