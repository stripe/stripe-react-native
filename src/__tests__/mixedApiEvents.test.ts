import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { renderHook, waitFor } from '@testing-library/react-native';
import { createStripeClient } from '@stripe/react-native-core';
import {
  createCustomerSheet,
  createEmbeddedPaymentElement,
} from '@stripe/react-native-payments';
import { CustomerSheet } from '../components/CustomerSheet';
import { initPaymentSheet } from '../functions';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

type Handler = (event: Record<string, unknown>) => unknown;

jest.mock('../nativeStripePayments', () => {
  const listeners = new Map<
    string,
    Array<(event: Record<string, unknown>) => unknown>
  >();
  const emitter =
    (name: string) =>
    (handler: (event: Record<string, unknown>) => unknown) => {
      const current = listeners.get(name) ?? [];
      current.push(handler);
      listeners.set(name, current);
      return {
        remove() {
          listeners.set(
            name,
            (listeners.get(name) ?? []).filter((item) => item !== handler)
          );
        },
      };
    };
  const native = {
    createEmbeddedPaymentElement: jest.fn(),
    confirmEmbeddedPaymentElement: jest.fn(),
    updateEmbeddedPaymentElement: jest.fn(),
    intentCreationCallback: jest.fn(),
    confirmationTokenCreationCallback: jest.fn(),
    customPaymentMethodResultCallback: jest.fn(),
    initCustomerSheet: jest.fn(),
    initPaymentSheet: jest.fn(),
    customerSheetRequestCallback: jest.fn(),
    clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(),
    onConfirmHandlerCallback: emitter('onConfirmHandlerCallback'),
    onConfirmationTokenHandlerCallback: emitter(
      'onConfirmationTokenHandlerCallback'
    ),
    onCustomPaymentMethodConfirmHandlerCallback: emitter(
      'onCustomPaymentMethodConfirmHandlerCallback'
    ),
    onEmbeddedPaymentElementDidUpdateHeight: emitter(
      'onEmbeddedPaymentElementDidUpdateHeight'
    ),
    onEmbeddedPaymentElementDidUpdatePaymentOption: emitter(
      'onEmbeddedPaymentElementDidUpdatePaymentOption'
    ),
    onEmbeddedPaymentElementLoadingFailed: emitter(
      'onEmbeddedPaymentElementLoadingFailed'
    ),
    onEmbeddedPaymentElementConfirmComplete: emitter(
      'onEmbeddedPaymentElementConfirmComplete'
    ),
    onEmbeddedPaymentElementUpdateComplete: emitter(
      'onEmbeddedPaymentElementUpdateComplete'
    ),
    onEmbeddedPaymentElementRowSelectionImmediateAction: emitter(
      'onEmbeddedPaymentElementRowSelectionImmediateAction'
    ),
    onCustomerAdapterFetchPaymentMethodsCallback: emitter(
      'onCustomerAdapterFetchPaymentMethodsCallback'
    ),
    onCustomerSessionProviderCustomerSessionClientSecret: emitter(
      'onCustomerSessionProviderCustomerSessionClientSecret'
    ),
    onCustomerSessionProviderSetupIntentClientSecret: emitter(
      'onCustomerSessionProviderSetupIntentClientSecret'
    ),
    __listeners: listeners,
  };
  return { __esModule: true, default: native };
});
jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => {
  const actual = jest.requireActual('@stripe/react-native-payments');
  return {
    ...actual,
    NativeEmbeddedPaymentElement: {},
    NativeEmbeddedPaymentElementCommands: {},
  };
});

const native = NativeStripePayments as typeof NativeStripePayments & {
  createEmbeddedPaymentElement: jest.Mock;
  intentCreationCallback: jest.Mock;
  initCustomerSheet: jest.Mock;
  initPaymentSheet: jest.Mock;
  customerSheetRequestCallback: jest.Mock;
  clientSecretProviderCustomerSessionClientSecretCallback: jest.Mock;
  __listeners: Map<string, Handler[]>;
};

function emit(name: string, event: Record<string, unknown>) {
  for (const handler of native.__listeners.get(name) ?? []) {
    handler(event);
  }
}

function client() {
  return createStripeClient({ publishableKey: 'pk_test_mixed' });
}

async function mountRootEmbedded(confirmHandler: jest.Mock) {
  renderHook(() =>
    useEmbeddedPaymentElement(
      {
        mode: { amount: 100, currencyCode: 'USD' },
        confirmHandler,
      } as any,
      { merchantDisplayName: 'Root' }
    )
  );
  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );
}

async function createPaymentsEmbedded(onConfirm: jest.Mock) {
  return createEmbeddedPaymentElement(client(), {
    merchantDisplayName: 'Payments',
    intent: {
      mode: {
        type: 'payment',
        amount: 1099,
        currencyCode: 'USD',
      },
      onConfirm,
    },
  } as any);
}

function lastRootSurfaceId() {
  const calls = native.createEmbeddedPaymentElement.mock.calls;
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    const configuration = calls[i][1] as { confirmSurfaceId?: string };
    if (configuration?.confirmSurfaceId) {
      return configuration.confirmSurfaceId;
    }
  }
  throw new Error('root Embedded create had no confirmSurfaceId');
}

function paymentsSurfaceId() {
  const calls = native.createEmbeddedPaymentElement.mock.calls;
  for (const call of calls) {
    const intent = call[0] as { confirmSurfaceId?: string };
    if (intent?.confirmSurfaceId?.startsWith('embedded-')) {
      return intent.confirmSurfaceId;
    }
  }
  throw new Error('payments Embedded create had no confirmSurfaceId');
}

beforeEach(() => {
  native.__listeners.clear();
  Platform.OS = 'ios';
  native.createEmbeddedPaymentElement.mockReset();
  native.intentCreationCallback.mockReset();
  native.initCustomerSheet.mockReset();
  native.initPaymentSheet.mockReset();
  native.customerSheetRequestCallback.mockReset();
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockReset();
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
  native.intentCreationCallback.mockResolvedValue(undefined);
  native.initCustomerSheet.mockResolvedValue({});
  native.initPaymentSheet.mockResolvedValue({});
  native.customerSheetRequestCallback.mockResolvedValue(undefined);
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockResolvedValue(
    undefined
  );
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('lets only the root Embedded handler answer a root confirm after the payments element was used', async () => {
  const paymentsConfirm = jest.fn(async () => ({
    clientSecret: 'pi_payments',
  }));
  const rootConfirm = jest.fn((_method, _save, callback) => {
    callback({ clientSecret: 'pi_root' });
  });

  await createPaymentsEmbedded(paymentsConfirm);
  await mountRootEmbedded(rootConfirm);

  emit('onConfirmHandlerCallback', {
    paymentMethod: { id: 'pm_root' },
    shouldSavePaymentMethod: false,
    requestId: 'req_root',
    sheetId: lastRootSurfaceId(),
    source: 'embedded',
  });

  await waitFor(() => expect(rootConfirm).toHaveBeenCalledTimes(1));
  expect(paymentsConfirm).not.toHaveBeenCalled();
  expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
});

it('lets only the payments Embedded handler answer a payments confirm after the root element was used', async () => {
  const paymentsConfirm = jest.fn(async () => ({
    clientSecret: 'pi_payments',
  }));
  const rootConfirm = jest.fn((_method, _save, callback) => {
    callback({ clientSecret: 'pi_root' });
  });

  await mountRootEmbedded(rootConfirm);
  await createPaymentsEmbedded(paymentsConfirm);

  emit('onConfirmHandlerCallback', {
    paymentMethod: { id: 'pm_payments' },
    shouldSavePaymentMethod: false,
    requestId: 'req_payments',
    sheetId: paymentsSurfaceId(),
    source: 'embedded',
  });

  await waitFor(() => expect(paymentsConfirm).toHaveBeenCalledTimes(1));
  expect(rootConfirm).not.toHaveBeenCalled();
  expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
});

it('lets only the payments Embedded custom payment handler answer after root Payment Sheet was initialized', async () => {
  const rootCustom = jest.fn((_method, _billing, resultHandler) => {
    resultHandler({ status: 'completed' });
  });
  const paymentsCustom = jest.fn(async () => ({ status: 'completed' }));

  await initPaymentSheet({
    merchantDisplayName: 'Root',
    paymentIntentClientSecret: 'pi_root_secret',
    customPaymentMethodConfiguration: {
      customPaymentMethods: [{ id: 'cpmt_root' }],
      confirmCustomPaymentMethodCallback: rootCustom,
    },
  });
  await createEmbeddedPaymentElement(client(), {
    merchantDisplayName: 'Payments',
    customPaymentMethodConfiguration: {
      customPaymentMethods: [{ id: 'cpmt_payments' }],
      confirmCustomPaymentMethodCallback: paymentsCustom,
    },
    intent: {
      mode: {
        type: 'payment',
        amount: 1099,
        currencyCode: 'USD',
      },
      onConfirm: jest.fn(async () => ({ clientSecret: 'pi_payments' })),
    },
  } as any);

  emit('onCustomPaymentMethodConfirmHandlerCallback', {
    customPaymentMethod: { id: 'cpmt_payments' },
    billingDetails: null,
    requestId: 'req_cpm_payments',
    sheetId: paymentsSurfaceId(),
  });

  await waitFor(() => expect(paymentsCustom).toHaveBeenCalledTimes(1));
  expect(rootCustom).not.toHaveBeenCalled();
});

it('keeps payments Embedded form-sheet results and row selections from the root element on Android', async () => {
  Platform.OS = 'android';
  const rootFormSheet = jest.fn();
  const rootRowSelection = jest.fn();
  const paymentsConfirm = jest.fn(async () => ({
    clientSecret: 'pi_payments',
  }));

  renderHook(() =>
    useEmbeddedPaymentElement(
      {
        mode: { amount: 100, currencyCode: 'USD' },
        confirmHandler: jest.fn(),
      } as any,
      {
        merchantDisplayName: 'Root',
        formSheetAction: {
          type: 'confirm',
          onFormSheetConfirmComplete: rootFormSheet,
        },
        rowSelectionBehavior: {
          type: 'immediateAction',
          onSelectPaymentOption: rootRowSelection,
        },
      }
    )
  );
  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );
  await createPaymentsEmbedded(paymentsConfirm);

  emit('onEmbeddedPaymentElementConfirmComplete', {
    status: 'completed',
    confirmSurfaceId: paymentsSurfaceId(),
  });

  emit('onEmbeddedPaymentElementRowSelectionImmediateAction', {
    confirmSurfaceId: paymentsSurfaceId(),
  });

  expect(rootFormSheet).not.toHaveBeenCalled();
  expect(rootRowSelection).not.toHaveBeenCalled();
});

it('lets only the root Customer Sheet answer after the payments sheet was used', async () => {
  const paymentsAdapter = {
    fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_payments' }]),
  };
  const rootAdapter = {
    fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_root' }]),
  };

  await createCustomerSheet(client(), {
    customerId: 'cus_payments',
    customerEphemeralKeySecret: 'ek_payments',
    merchantDisplayName: 'Payments',
    customerAdapter: paymentsAdapter,
  });
  Platform.OS = 'android';
  await CustomerSheet.initialize({
    merchantDisplayName: 'Root',
    customerId: 'cus_root',
    customerEphemeralKeySecret: 'ek_root',
    customerAdapter: rootAdapter,
  });

  DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback', {
    requestId: 'req_root_cs',
  });

  await waitFor(() =>
    expect(native.customerSheetRequestCallback).toHaveBeenCalled()
  );
  expect(rootAdapter.fetchPaymentMethods).toHaveBeenCalledTimes(1);
  expect(paymentsAdapter.fetchPaymentMethods).not.toHaveBeenCalled();
  expect(native.customerSheetRequestCallback).toHaveBeenCalledTimes(1);
});

it('lets only the payments Customer Sheet answer after the root sheet was used', async () => {
  Platform.OS = 'android';
  const paymentsAdapter = {
    fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_payments' }]),
  };
  const rootAdapter = {
    fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_root' }]),
  };

  await CustomerSheet.initialize({
    merchantDisplayName: 'Root',
    customerId: 'cus_root',
    customerEphemeralKeySecret: 'ek_root',
    customerAdapter: rootAdapter,
  });
  await createCustomerSheet(client(), {
    customerId: 'cus_payments',
    customerEphemeralKeySecret: 'ek_payments',
    merchantDisplayName: 'Payments',
    customerAdapter: paymentsAdapter,
  });

  emit('onCustomerAdapterFetchPaymentMethodsCallback', {
    requestId: 'req_payments_cs',
  });

  await waitFor(() =>
    expect(native.customerSheetRequestCallback).toHaveBeenCalled()
  );
  expect(paymentsAdapter.fetchPaymentMethods).toHaveBeenCalledTimes(1);
  expect(rootAdapter.fetchPaymentMethods).not.toHaveBeenCalled();
  expect(native.customerSheetRequestCallback).toHaveBeenCalledTimes(1);
});
