import React from 'react';
import {
  AppRegistry,
  DeviceEventEmitter,
  NativeModules,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  StripeClientProvider,
  createStripeClient,
} from '@stripe/react-native-core';
import { useStripe } from '../hooks/useStripe';
import { useLinkController } from '../hooks/useLinkController';
import { useCheckoutElements } from '../hooks/useCheckoutElements';
import { confirmPayment, initPaymentSheet } from '../functions';
import { CustomerSheet } from '../components/CustomerSheet';
import { NativeStripePaymentsModule as NativePayments } from '@stripe/react-native-payments';
import NativeStripeSdk from '../specs/NativeStripeSdkModule';
import { PlatformPay } from '../types';

const mockCreateRadarSession = jest.fn(async () => ({ id: 'rse_nested' }));

jest.mock(
  '@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule',
  () => ({
    __esModule: true,
    default: {
      createRadarSession: (...args: unknown[]) =>
        mockCreateRadarSession(...(args as [])),
    },
  })
);

jest.mock(
  '@stripe/react-native-payments/src/specs/NativeStripePaymentsModule',
  () => ({
    __esModule: true,
    default: {
      confirmPayment: jest.fn(async () => ({
        paymentIntent: { id: 'pi_native' },
      })),
      createPaymentMethod: jest.fn(async () => ({
        paymentMethod: { id: 'pm_native' },
      })),
      createToken: jest.fn(async () => ({ token: { id: 'tok_native' } })),
      retrievePaymentIntent: jest.fn(async () => ({
        paymentIntent: { id: 'pi_native' },
      })),
      retrieveSetupIntent: jest.fn(async () => ({
        setupIntent: { id: 'seti_native' },
      })),
      handleNextAction: jest.fn(async () => ({
        paymentIntent: { id: 'pi_native' },
      })),
      handleNextActionForSetup: jest.fn(async () => ({
        setupIntent: { id: 'seti_native' },
      })),
      confirmSetupIntent: jest.fn(async () => ({
        setupIntent: { id: 'seti_native' },
      })),
      createTokenForCVCUpdate: jest.fn(async () => ({ tokenId: 'tok_cvc' })),
      initPaymentSheet: jest.fn(async () => ({})),
      presentPaymentSheet: jest.fn(async () => ({})),
      confirmPaymentSheetPayment: jest.fn(async () => ({})),
      configureOrderTracking: jest.fn(async () => undefined),
      confirmPlatformPay: jest.fn(async () => ({
        paymentIntent: { id: 'pi_native' },
      })),
      createPlatformPayPaymentMethod: jest.fn(async () => ({
        paymentMethod: { id: 'pm_pp' },
      })),
      updatePlatformPaySheet: jest.fn(async () => undefined),
      resetPaymentSheetCustomer: jest.fn(async () => null),
      openApplePaySetup: jest.fn(async () => undefined),
      initLinkController: jest.fn(async () => ({})),
      presentLinkController: jest.fn(async () => ({})),
      confirmLinkControllerSetupIntent: jest.fn(async () => ({})),
      initCustomerSheet: jest.fn(async () => ({})),
      presentCustomerSheet: jest.fn(async () => ({})),
      createCheckout: jest.fn(
        async (_options: unknown, controllerId: string) => ({
          controllerId,
          session: {},
        })
      ),
      destroyCheckout: jest.fn(async () => undefined),
    },
  })
);

jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    confirmPayment: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    createPaymentMethod: jest.fn(async () => ({
      paymentMethod: { id: 'pm_native' },
    })),
    createToken: jest.fn(async () => ({ token: { id: 'tok_native' } })),
    retrievePaymentIntent: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    retrieveSetupIntent: jest.fn(async () => ({
      setupIntent: { id: 'seti_native' },
    })),
    handleNextAction: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    handleNextActionForSetup: jest.fn(async () => ({
      setupIntent: { id: 'seti_native' },
    })),
    confirmSetupIntent: jest.fn(async () => ({
      setupIntent: { id: 'seti_native' },
    })),
    createTokenForCVCUpdate: jest.fn(async () => ({ tokenId: 'tok_cvc' })),
    initPaymentSheet: jest.fn(async () => ({})),
    presentPaymentSheet: jest.fn(async () => ({})),
    confirmPaymentSheetPayment: jest.fn(async () => ({})),
    verifyMicrodeposits: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    collectBankAccount: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    collectBankAccountToken: jest.fn(async () => ({ token: {} })),
    collectFinancialConnectionsAccounts: jest.fn(async () => ({
      session: {},
    })),
    canAddCardToWallet: jest.fn(async () => ({ canAddCard: false })),
    confirmPlatformPay: jest.fn(async () => ({
      paymentIntent: { id: 'pi_native' },
    })),
    createPlatformPayPaymentMethod: jest.fn(async () => ({
      paymentMethod: { id: 'pm_pp' },
    })),
    updatePlatformPaySheet: jest.fn(async () => undefined),
    resetPaymentSheetCustomer: jest.fn(async () => null),
    openApplePaySetup: jest.fn(async () => undefined),
    initLinkController: jest.fn(async () => ({})),
    presentLinkController: jest.fn(async () => ({})),
    confirmLinkControllerSetupIntent: jest.fn(async () => ({})),
    initCustomerSheet: jest.fn(async () => ({})),
    presentCustomerSheet: jest.fn(async () => ({})),
    createCheckout: jest.fn(
      async (_options: unknown, controllerId: string) => ({
        controllerId,
        session: {},
      })
    ),
    destroyCheckout: jest.fn(async () => undefined),
    getConstants: () => ({
      API_VERSIONS: { CORE: '', ISSUING: '' },
      SYSTEM_INFO: {
        sdkVersion: '',
        osVersion: '',
        deviceType: '',
        appName: '',
        appVersion: '',
        isNewArchitecture: true,
        reactNativeVersion: '',
      },
    }),
  },
}));

const initialise = jest.fn(async () => undefined);

const mockConfirmPayment = NativePayments.confirmPayment as jest.Mock;
const mockCreatePaymentMethod = NativePayments.createPaymentMethod as jest.Mock;
const mockCreateToken = NativePayments.createToken as jest.Mock;
const mockRetrievePaymentIntent =
  NativePayments.retrievePaymentIntent as jest.Mock;
const mockRetrieveSetupIntent = NativePayments.retrieveSetupIntent as jest.Mock;
const mockHandleNextAction = NativePayments.handleNextAction as jest.Mock;
const mockHandleNextActionForSetup =
  NativePayments.handleNextActionForSetup as jest.Mock;
const mockConfirmSetupIntent = NativePayments.confirmSetupIntent as jest.Mock;
const mockCreateTokenForCVCUpdate =
  NativePayments.createTokenForCVCUpdate as jest.Mock;
const mockInitPaymentSheet = NativePayments.initPaymentSheet as jest.Mock;
const mockPresentPaymentSheet = NativePayments.presentPaymentSheet as jest.Mock;
const mockConfirmPaymentSheetPayment =
  NativePayments.confirmPaymentSheetPayment as jest.Mock;
const mockVerifyMicrodeposits =
  NativeStripeSdk.verifyMicrodeposits as jest.Mock;
const mockCollectBankAccount = NativeStripeSdk.collectBankAccount as jest.Mock;
const mockCollectBankAccountToken =
  NativeStripeSdk.collectBankAccountToken as jest.Mock;
const mockCollectFinancialConnectionsAccounts =
  NativeStripeSdk.collectFinancialConnectionsAccounts as jest.Mock;
const mockCanAddCardToWallet = NativeStripeSdk.canAddCardToWallet as jest.Mock;
const mockConfirmPlatformPay = NativePayments.confirmPlatformPay as jest.Mock;
const mockCreatePlatformPayPaymentMethod =
  NativePayments.createPlatformPayPaymentMethod as jest.Mock;
const mockUpdatePlatformPaySheet =
  NativePayments.updatePlatformPaySheet as jest.Mock;
const mockResetPaymentSheetCustomer =
  NativePayments.resetPaymentSheetCustomer as jest.Mock;
const mockOpenApplePaySetup = NativePayments.openApplePaySetup as jest.Mock;
const mockInitLinkController = NativePayments.initLinkController as jest.Mock;
const mockPresentLinkController =
  NativePayments.presentLinkController as jest.Mock;
const mockConfirmLinkControllerSetupIntent =
  NativePayments.confirmLinkControllerSetupIntent as jest.Mock;
const mockInitCustomerSheet = NativePayments.initCustomerSheet as jest.Mock;
const mockCreateCheckout = NativePayments.createCheckout as jest.Mock;

const clientMismatchError = {
  code: 'Failed',
  stripeErrorCode: 'client_mismatch',
  message: expect.stringContaining('not the process client'),
};

function nestedProviders(rootKey: string, nestedKey: string) {
  const root = createStripeClient({ publishableKey: rootKey });
  const nested = createStripeClient({ publishableKey: nestedKey });
  return ({ children }: { children: React.ReactNode }) => (
    <StripeClientProvider client={root}>
      <StripeClientProvider client={nested}>{children}</StripeClientProvider>
    </StripeClientProvider>
  );
}

function clearNativeMocks() {
  mockConfirmPayment.mockClear();
  mockCreatePaymentMethod.mockClear();
  mockCreateToken.mockClear();
  mockRetrievePaymentIntent.mockClear();
  mockRetrieveSetupIntent.mockClear();
  mockHandleNextAction.mockClear();
  mockHandleNextActionForSetup.mockClear();
  mockConfirmSetupIntent.mockClear();
  mockCreateTokenForCVCUpdate.mockClear();
  mockInitPaymentSheet.mockClear();
  mockPresentPaymentSheet.mockClear();
  mockConfirmPaymentSheetPayment.mockClear();
  mockVerifyMicrodeposits.mockClear();
  mockCollectBankAccount.mockClear();
  mockCollectBankAccountToken.mockClear();
  mockCollectFinancialConnectionsAccounts.mockClear();
  mockCanAddCardToWallet.mockClear();
  mockConfirmPlatformPay.mockClear();
  mockCreatePlatformPayPaymentMethod.mockClear();
  mockUpdatePlatformPaySheet.mockClear();
  mockResetPaymentSheetCustomer.mockClear();
  mockOpenApplePaySetup.mockClear();
  mockInitLinkController.mockClear();
  mockPresentLinkController.mockClear();
  mockConfirmLinkControllerSetupIntent.mockClear();
  mockInitCustomerSheet.mockClear();
  mockCreateCheckout.mockClear();
  mockCreateRadarSession.mockClear();
}

beforeEach(() => {
  clearNativeMocks();
  initialise.mockClear();
  Platform.OS = 'ios';
  jest.spyOn(AppRegistry, 'registerHeadlessTask').mockImplementation(() => {});
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name !== 'StripeSdk') {
      throw new Error(`unexpected module ${name}`);
    }
    return { initialise, configure: jest.fn(async () => undefined) };
  }) as typeof TurboModuleRegistry.getEnforcing);
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
  delete NativeModules.NativeUnimoduleProxy;
});

afterEach(() => {
  jest.restoreAllMocks();
});

type StripeApi = ReturnType<typeof useStripe>;
type LinkApi = ReturnType<typeof useLinkController>;

const platformPayParams = {
  applePay: {
    cartItems: [],
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
} as any;

const bankAccountCollectParams = {
  paymentMethodType: 'USBankAccount',
  paymentMethodData: { billingDetails: { name: 'Test' } },
} as any;

type GuardedNestedCase = {
  id: string;
  hook: 'stripe' | 'link';
  run: (api: StripeApi | LinkApi) => Promise<unknown>;
  nativeMock: jest.Mock;
};

const guardedNestedMismatchCases: GuardedNestedCase[] = [
  {
    id: 'useStripe.createPaymentMethod',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).createPaymentMethod({ paymentMethodType: 'Card' }),
    nativeMock: mockCreatePaymentMethod,
  },
  {
    id: 'useStripe.createToken',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).createToken({
        type: 'Card',
        name: 'Test',
      }),
    nativeMock: mockCreateToken,
  },
  {
    id: 'useStripe.retrievePaymentIntent',
    hook: 'stripe',
    run: (api) => (api as StripeApi).retrievePaymentIntent('pi_secret'),
    nativeMock: mockRetrievePaymentIntent,
  },
  {
    id: 'useStripe.retrieveSetupIntent',
    hook: 'stripe',
    run: (api) => (api as StripeApi).retrieveSetupIntent('seti_secret'),
    nativeMock: mockRetrieveSetupIntent,
  },
  {
    id: 'useStripe.confirmPayment',
    hook: 'stripe',
    run: (api) => (api as StripeApi).confirmPayment('pi_secret'),
    nativeMock: mockConfirmPayment,
  },
  {
    id: 'useStripe.handleNextAction',
    hook: 'stripe',
    run: (api) => (api as StripeApi).handleNextAction('pi_secret'),
    nativeMock: mockHandleNextAction,
  },
  {
    id: 'useStripe.handleNextActionForSetup',
    hook: 'stripe',
    run: (api) => (api as StripeApi).handleNextActionForSetup('seti_secret'),
    nativeMock: mockHandleNextActionForSetup,
  },
  {
    id: 'useStripe.confirmSetupIntent',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).confirmSetupIntent('seti_secret', {
        paymentMethodType: 'Card',
      }),
    nativeMock: mockConfirmSetupIntent,
  },
  {
    id: 'useStripe.createTokenForCVCUpdate',
    hook: 'stripe',
    run: (api) => (api as StripeApi).createTokenForCVCUpdate('123'),
    nativeMock: mockCreateTokenForCVCUpdate,
  },
  {
    id: 'useStripe.initPaymentSheet',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).initPaymentSheet({
        merchantDisplayName: 'Test',
      } as any),
    nativeMock: mockInitPaymentSheet,
  },
  {
    id: 'useStripe.presentPaymentSheet',
    hook: 'stripe',
    run: (api) => (api as StripeApi).presentPaymentSheet(),
    nativeMock: mockPresentPaymentSheet,
  },
  {
    id: 'useStripe.confirmPaymentSheetPayment',
    hook: 'stripe',
    run: (api) => (api as StripeApi).confirmPaymentSheetPayment(),
    nativeMock: mockConfirmPaymentSheetPayment,
  },
  {
    id: 'useStripe.collectBankAccountForPayment',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).collectBankAccountForPayment(
        'pi_secret',
        bankAccountCollectParams
      ),
    nativeMock: mockCollectBankAccount,
  },
  {
    id: 'useStripe.collectBankAccountForSetup',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).collectBankAccountForSetup(
        'seti_secret',
        bankAccountCollectParams
      ),
    nativeMock: mockCollectBankAccount,
  },
  {
    id: 'useStripe.verifyMicrodepositsForPayment',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).verifyMicrodepositsForPayment('pi_secret', {
        amounts: [32, 45],
      }),
    nativeMock: mockVerifyMicrodeposits,
  },
  {
    id: 'useStripe.verifyMicrodepositsForSetup',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).verifyMicrodepositsForSetup('seti_secret', {
        amounts: [32, 45],
      }),
    nativeMock: mockVerifyMicrodeposits,
  },
  {
    id: 'useStripe.collectBankAccountToken',
    hook: 'stripe',
    run: (api) => (api as StripeApi).collectBankAccountToken('pi_secret', {}),
    nativeMock: mockCollectBankAccountToken,
  },
  {
    id: 'useStripe.collectFinancialConnectionsAccounts',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).collectFinancialConnectionsAccounts('pi_secret', {}),
    nativeMock: mockCollectFinancialConnectionsAccounts,
  },
  {
    id: 'useStripe.confirmPlatformPaySetupIntent',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).confirmPlatformPaySetupIntent(
        'seti_secret',
        platformPayParams
      ),
    nativeMock: mockConfirmPlatformPay,
  },
  {
    id: 'useStripe.confirmPlatformPayPayment',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).confirmPlatformPayPayment(
        'pi_secret',
        platformPayParams
      ),
    nativeMock: mockConfirmPlatformPay,
  },
  {
    id: 'useStripe.createPlatformPayPaymentMethod',
    hook: 'stripe',
    run: (api) =>
      (api as StripeApi).createPlatformPayPaymentMethod(platformPayParams),
    nativeMock: mockCreatePlatformPayPaymentMethod,
  },
  {
    id: 'useStripe.createPlatformPayToken',
    hook: 'stripe',
    run: (api) => (api as StripeApi).createPlatformPayToken(platformPayParams),
    nativeMock: mockCreatePlatformPayPaymentMethod,
  },
  {
    id: 'useStripe.createRadarSession',
    hook: 'stripe',
    run: (api) => (api as StripeApi).createRadarSession(),
    nativeMock: mockCreateRadarSession,
  },
  {
    id: 'useLinkController.initLinkController',
    hook: 'link',
    run: (api) =>
      (api as LinkApi).initLinkController({ merchantDisplayName: 'Test' }),
    nativeMock: mockInitLinkController,
  },
  {
    id: 'useLinkController.presentLinkController',
    hook: 'link',
    run: (api) => (api as LinkApi).presentLinkController(),
    nativeMock: mockPresentLinkController,
  },
  {
    id: 'useLinkController.confirmLinkControllerSetupIntent',
    hook: 'link',
    run: (api) =>
      (api as LinkApi).confirmLinkControllerSetupIntent('seti_secret'),
    nativeMock: mockConfirmLinkControllerSetupIntent,
  },
];

describe.each(guardedNestedMismatchCases)(
  'guarded legacy hook nested mismatch ($id)',
  ({ id, hook, run, nativeMock }) => {
    it('short-circuits without calling native', async () => {
      const wrapper = nestedProviders(`pk_${id}_root`, `pk_${id}_nested`);
      const useHook = hook === 'stripe' ? useStripe : useLinkController;
      const { result } = renderHook(() => useHook(), { wrapper });
      // renderHook copies the hook result in an effect, and the root provider
      // mounts children only after initialise resolves. Waiting on initialise
      // alone can observe that call before the ref is assigned.
      await waitFor(() => {
        expect(initialise).toHaveBeenCalledTimes(1);
        expect(result.current).not.toBeNull();
      });

      let value: unknown;
      await act(async () => {
        value = await run(result.current);
      });

      expect(value).toEqual({ error: clientMismatchError });
      expect(
        (value as { error?: { stripeErrorCode?: string } }).error
          ?.stripeErrorCode
      ).toBe('client_mismatch');
      expect(nativeMock).not.toHaveBeenCalled();
    });
  }
);

const noClientNestedCases: {
  id: string;
  run: (api: StripeApi) => Promise<unknown>;
  nativeMock: jest.Mock;
  nativeArgs: unknown[];
  nativeResult: unknown;
  expected: unknown;
}[] = [
  {
    id: 'canAddCardToWallet',
    run: (api) =>
      (api as StripeApi).canAddCardToWallet({
        primaryAccountIdentifier: 'id',
        cardLastFour: '4242',
        cardBrand: 'Visa',
      }),
    nativeMock: mockCanAddCardToWallet,
    nativeArgs: [
      {
        primaryAccountIdentifier: 'id',
        cardLastFour: '4242',
        cardBrand: 'Visa',
      },
    ],
    nativeResult: { canAddCard: true, details: { token: null } },
    expected: { canAddCard: true, details: { token: null } },
  },
  {
    id: 'resetPaymentSheetCustomer',
    run: (api) => (api as StripeApi).resetPaymentSheetCustomer(),
    nativeMock: mockResetPaymentSheetCustomer,
    nativeArgs: [],
    nativeResult: null,
    expected: null,
  },
  {
    id: 'updatePlatformPaySheet',
    run: (api) =>
      (api as StripeApi).updatePlatformPaySheet({
        applePay: {
          cartItems: [
            {
              label: 'Total',
              amount: '1.00',
              paymentType: PlatformPay.PaymentType.Immediate,
            },
          ],
          shippingMethods: [],
          errors: [],
        },
      }),
    nativeMock: mockUpdatePlatformPaySheet,
    nativeArgs: [
      [
        {
          label: 'Total',
          amount: '1.00',
          paymentType: PlatformPay.PaymentType.Immediate,
        },
      ],
      [],
      [],
    ],
    nativeResult: undefined,
    expected: {},
  },
  {
    id: 'openPlatformPaySetup',
    run: (api) => (api as StripeApi).openPlatformPaySetup(),
    nativeMock: mockOpenApplePaySetup,
    nativeArgs: [],
    nativeResult: undefined,
    expected: undefined,
  },
];

describe.each(noClientNestedCases)(
  'no-client legacy hook call under a differing nested provider ($id)',
  ({ id, run, nativeMock, nativeArgs, nativeResult, expected }) => {
    it('calls native and returns its result', async () => {
      nativeMock.mockResolvedValueOnce(nativeResult);
      const { result } = renderHook(() => useStripe(), {
        wrapper: nestedProviders(`pk_${id}_root`, `pk_${id}_nested`),
      });
      await waitFor(() => {
        expect(initialise).toHaveBeenCalledTimes(1);
        expect(result.current).not.toBeNull();
      });

      let value: unknown;
      await act(async () => {
        value = await run(result.current);
      });

      expect(nativeMock).toHaveBeenCalledWith(...nativeArgs);
      expect(value).toEqual(expected);
    });
  }
);

it('useStripe confirmPayment returns client_mismatch under a nested provider without calling native', async () => {
  const { result } = renderHook(() => useStripe(), {
    wrapper: nestedProviders('pk_hook_root', 'pk_hook_nested'),
  });
  await waitFor(() => {
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(result.current).not.toBeNull();
  });

  let confirmResult: Awaited<ReturnType<typeof result.current.confirmPayment>>;
  await act(async () => {
    confirmResult = await result.current.confirmPayment('pi_secret');
  });

  expect(confirmResult!).toEqual({ error: clientMismatchError });
  expect(mockConfirmPayment).not.toHaveBeenCalled();
});

it('useStripe createPaymentMethod returns client_mismatch under a nested provider without calling native', async () => {
  const { result } = renderHook(() => useStripe(), {
    wrapper: nestedProviders('pk_pm_root', 'pk_pm_nested'),
  });
  await waitFor(() => {
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(result.current).not.toBeNull();
  });

  let createResult: Awaited<
    ReturnType<typeof result.current.createPaymentMethod>
  >;
  await act(async () => {
    createResult = await result.current.createPaymentMethod({
      paymentMethodType: 'Card',
    });
  });

  expect(createResult!).toEqual({ error: clientMismatchError });
  expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
});

const checkoutOptions = {
  clientSecret: 'cs_secret',
  returnURL: 'example://checkout',
};

it('useCheckoutElements reports client_mismatch under a nested provider without calling native', async () => {
  const { result } = renderHook(
    () =>
      useCheckoutElements({
        getConfiguration: async () => checkoutOptions,
      }),
    { wrapper: nestedProviders('pk_checkout_root', 'pk_checkout_nested') }
  );

  await waitFor(() => expect(result.current.status).toBe('error'));
  expect(result.current.error).toMatchObject(clientMismatchError);
  expect(mockCreateCheckout).not.toHaveBeenCalled();
});

it('useCheckoutElements creates Checkout with no client under a nested provider with the same key as the process client', async () => {
  const { result } = renderHook(
    () =>
      useCheckoutElements({
        getConfiguration: async () => checkoutOptions,
      }),
    { wrapper: nestedProviders('pk_checkout_same', 'pk_checkout_same') }
  );

  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(mockCreateCheckout).toHaveBeenCalledWith(
    checkoutOptions,
    expect.any(String),
    null
  );
});

it('useLinkController initLinkController returns client_mismatch under a nested provider without calling native', async () => {
  const { result } = renderHook(() => useLinkController(), {
    wrapper: nestedProviders('pk_link_root', 'pk_link_nested'),
  });
  await waitFor(() => {
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(result.current).not.toBeNull();
  });

  let initResult: Awaited<ReturnType<typeof result.current.initLinkController>>;
  await act(async () => {
    initResult = await result.current.initLinkController({
      merchantDisplayName: 'Test',
    });
  });

  expect(initResult!).toEqual({ error: clientMismatchError });
  expect(mockInitLinkController).not.toHaveBeenCalled();
});

it('CustomerSheet Component reports client_mismatch when visible under a nested provider without calling native', async () => {
  const onResult = jest.fn();
  render(
    <StripeClientProvider
      client={createStripeClient({ publishableKey: 'pk_cs_root' })}
    >
      <StripeClientProvider
        client={createStripeClient({ publishableKey: 'pk_cs_nested' })}
      >
        <CustomerSheet.Component
          visible
          merchantDisplayName="Test"
          customerId="cus_1"
          setupIntentClientSecret="seti_secret"
          customerEphemeralKeySecret="ek_secret"
          onResult={onResult}
        />
      </StripeClientProvider>
    </StripeClientProvider>
  );

  await waitFor(() =>
    expect(onResult).toHaveBeenCalledWith({ error: clientMismatchError })
  );
  expect(mockInitCustomerSheet).not.toHaveBeenCalled();
});

it('useStripe confirmPayment calls native under a nested provider with the same key as the process client', async () => {
  const { result } = renderHook(() => useStripe(), {
    wrapper: nestedProviders('pk_hook_same', 'pk_hook_same'),
  });
  await waitFor(() => {
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(result.current).not.toBeNull();
  });

  await act(async () => {
    await result.current.confirmPayment('pi_secret');
  });

  expect(mockConfirmPayment).toHaveBeenCalledTimes(1);
});

it('useStripe confirmPayment is unchanged with no provider', async () => {
  const { result } = renderHook(() => useStripe());
  await act(async () => {
    await result.current.confirmPayment('pi_secret');
  });
  expect(mockConfirmPayment).toHaveBeenCalledTimes(1);
});

it('imperative confirmPayment still calls native under a nested provider', async () => {
  const root = createStripeClient({ publishableKey: 'pk_imperative_root' });
  const nested = createStripeClient({ publishableKey: 'pk_imperative_nested' });

  function ImperativeProbe() {
    React.useEffect(() => {
      confirmPayment('pi_imperative').catch(() => undefined);
    }, []);
    return null;
  }

  render(
    <StripeClientProvider client={root}>
      <StripeClientProvider client={nested}>
        <ImperativeProbe />
      </StripeClientProvider>
    </StripeClientProvider>
  );

  await waitFor(() => expect(mockConfirmPayment).toHaveBeenCalledTimes(1));
});

describe('legacy initPaymentSheet order tracking', () => {
  async function initWithOrderTracking(): Promise<jest.Mock> {
    const setOrderTracking = jest.fn();
    await initPaymentSheet({
      merchantDisplayName: 'Test',
      returnURL: 'example://stripe',
      applePay: { merchantCountryCode: 'US', setOrderTracking },
    } as any);
    return setOrderTracking;
  }

  it('ignores an event tagged for a payments surface', async () => {
    const setOrderTracking = await initWithOrderTracking();
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: 'payment-sheet-1',
    });
    expect(setOrderTracking).not.toHaveBeenCalled();
  });

  it('answers an untagged event with configureOrderTracking', async () => {
    const setOrderTracking = await initWithOrderTracking();
    DeviceEventEmitter.emit('onOrderTrackingCallback');
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: '',
    });
    expect(setOrderTracking).toHaveBeenCalledTimes(2);
    expect(setOrderTracking).toHaveBeenCalledWith(
      NativePayments.configureOrderTracking
    );
  });
});
