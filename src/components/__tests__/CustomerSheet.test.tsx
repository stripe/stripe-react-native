import type { EventSubscription } from 'react-native';
import { CustomerSheet } from '../CustomerSheet';
import { addListener } from '../../events';
import NativeStripePayments from '../../nativeStripePayments';
import type {
  ClientSecretProvider,
  CustomerSessionClientSecret,
} from '../../types/CustomerSheet';

jest.mock('../../events', () => ({
  addListener: jest.fn(),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    initCustomerSheet: jest.fn(),
    clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(),
    customerSheetRequestCallback: jest.fn(),
  },
}));

const native = jest.mocked(NativeStripePayments);
const eventName = 'onCustomerSessionProviderCustomerSessionClientSecret';
type Handler = (event: { requestId: string }) => Promise<void>;
const listeners = new Set<Handler>();
const responses: Promise<void>[] = [];
const cleanupProviders: (() => void)[] = [];

function deferredSecret() {
  let resolve!: (value: CustomerSessionClientSecret) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<CustomerSessionClientSecret>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  cleanupProviders.push(() => resolve(secret('cleanup')));
  return { promise, resolve, reject };
}

function secret(id: string): CustomerSessionClientSecret {
  return { customerId: `cus_${id}`, clientSecret: `cuss_secret_${id}` };
}

function provider(): jest.Mocked<ClientSecretProvider> {
  return {
    provideSetupIntentClientSecret: jest.fn(),
    provideCustomerSessionClientSecret: jest.fn(),
  };
}

function initialize(merchant: ClientSecretProvider) {
  return CustomerSheet.initialize({
    merchantDisplayName: 'Test',
    intentConfiguration: { paymentMethodTypes: ['card'] },
    clientSecretProvider: merchant,
  });
}

function emit(requestId: string) {
  expect(listeners.size).toBe(1);
  const response = [...listeners][0]!({ requestId });
  // Observe rejections immediately, including when a provider finishes after cleanup.
  responses.push(response);
  response.catch(() => {});
  return response;
}

beforeEach(() => {
  jest.resetAllMocks();
  native.initCustomerSheet.mockResolvedValue({});
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockResolvedValue();
  native.customerSheetRequestCallback.mockResolvedValue();
  jest.mocked(addListener).mockImplementation((event, handler) => {
    const listener = handler as Handler;
    if (event === eventName) {
      listeners.add(listener);
    }
    adapterListeners.set(event, handler as AdapterHandler);
    return {
      remove: () => {
        listeners.delete(listener);
        adapterListeners.delete(event);
      },
    } as EventSubscription;
  });
});

type AdapterHandler = (event: {
  requestId: string;
  paymentMethodId?: string;
}) => Promise<void>;
const adapterListeners = new Map<string, AdapterHandler>();

afterEach(async () => {
  cleanupProviders.splice(0).forEach((complete) => complete());
  await Promise.allSettled(responses.splice(0));
  listeners.clear();
  adapterListeners.clear();
});

it.each([
  ['A', 'B'],
  ['B', 'A'],
])(
  'correlates overlapping responses in order %s then %s',
  async (first, second) => {
    const pending = { A: deferredSecret(), B: deferredSecret() };
    const merchant = provider();
    merchant.provideCustomerSessionClientSecret
      .mockReturnValueOnce(pending.A.promise)
      .mockReturnValueOnce(pending.B.promise);
    await initialize(merchant);
    const handlers = { A: emit('A'), B: emit('B') };
    expect(merchant.provideCustomerSessionClientSecret.mock.calls).toEqual([
      [],
      [],
    ]);
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).not.toHaveBeenCalled();

    for (const id of [first, second] as ('A' | 'B')[]) {
      pending[id].resolve(secret(id));
      await handlers[id];
    }
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback.mock.calls
    ).toEqual([
      [{ requestId: first, ...secret(first) }],
      [{ requestId: second, ...secret(second) }],
    ]);
  }
);

it.each([new Error('Provider failed'), 'Provider failed'])(
  'returns a matching error response without affecting another request: %p',
  async (error) => {
    const first = deferredSecret();
    const second = deferredSecret();
    const merchant = provider();
    merchant.provideCustomerSessionClientSecret
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await initialize(merchant);
    const responseA = emit('A');
    const responseB = emit('B');
    first.reject(error);
    await responseA;
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback.mock.calls
    ).toEqual([[{ requestId: 'A', error: 'Provider failed' }]]);
    second.resolve(secret('B'));
    await responseB;
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenNthCalledWith(2, { requestId: 'B', ...secret('B') });
  }
);

it('returns a matching error when the merchant throws synchronously', async () => {
  const merchant = provider();
  merchant.provideCustomerSessionClientSecret.mockImplementation(() => {
    throw new Error('Synchronous failure');
  });
  await initialize(merchant);
  await emit('A');
  expect(
    native.clientSecretProviderCustomerSessionClientSecretCallback.mock.calls
  ).toEqual([[{ requestId: 'A', error: 'Synchronous failure' }]]);
});

it('keeps the previous listeners when a later initialize fails', async () => {
  const merchant = provider();
  merchant.provideCustomerSessionClientSecret.mockResolvedValue(secret('old'));
  await initialize(merchant);
  native.initCustomerSheet.mockResolvedValueOnce({
    error: { code: 'Failed', message: 'bad config' },
  } as never);
  await expect(
    CustomerSheet.initialize({
      merchantDisplayName: 'Test',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: provider(),
    })
  ).resolves.toMatchObject({ error: { message: 'bad config' } });
  await emit('old');
  expect(merchant.provideCustomerSessionClientSecret).toHaveBeenCalledTimes(1);
});

it('replaces the listener while preserving IDs of already running requests', async () => {
  const pending = deferredSecret();
  const oldProvider = provider();
  oldProvider.provideCustomerSessionClientSecret.mockReturnValue(
    pending.promise
  );
  await initialize(oldProvider);
  const oldResponse = emit('old');

  const newProvider = provider();
  newProvider.provideCustomerSessionClientSecret.mockResolvedValue(
    secret('new')
  );
  await initialize(newProvider);
  await emit('new');
  pending.resolve(secret('old'));
  await oldResponse;

  expect(oldProvider.provideCustomerSessionClientSecret).toHaveBeenCalledTimes(
    1
  );
  expect(newProvider.provideCustomerSessionClientSecret).toHaveBeenCalledTimes(
    1
  );
  expect(
    native.clientSecretProviderCustomerSessionClientSecretCallback.mock.calls
  ).toEqual([
    [{ requestId: 'new', ...secret('new') }],
    [{ requestId: 'old', ...secret('old') }],
  ]);
});

it('does not send a second response when the native callback rejects', async () => {
  const merchant = provider();
  merchant.provideCustomerSessionClientSecret.mockResolvedValue(secret('A'));
  await initialize(merchant);
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockRejectedValueOnce(
    new Error('Bridge failed')
  );
  await expect(emit('A')).rejects.toThrow('Bridge failed');
  expect(
    native.clientSecretProviderCustomerSessionClientSecretCallback
  ).toHaveBeenCalledTimes(1);
});

it('answers overlapping adapter requests with the matching request id', async () => {
  let resolveFirst!: (value: unknown) => void;
  let resolveSecond!: (value: unknown) => void;
  const first = new Promise((resolve) => {
    resolveFirst = resolve;
  });
  const second = new Promise((resolve) => {
    resolveSecond = resolve;
  });
  await CustomerSheet.initialize({
    merchantDisplayName: 'Test',
    customerId: 'cus_test',
    customerEphemeralKeySecret: 'ek_test',
    customerAdapter: {
      fetchPaymentMethods: jest
        .fn()
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(second),
    },
  });
  const handler = adapterListeners.get(
    'onCustomerAdapterFetchPaymentMethodsCallback'
  )!;
  const responseA = handler({ requestId: 'A' });
  const responseB = handler({ requestId: 'B' });
  resolveSecond([{ id: 'pm_B' }]);
  await responseB;
  resolveFirst([{ id: 'pm_A' }]);
  await responseA;
  expect(native.customerSheetRequestCallback.mock.calls).toEqual([
    [{ requestId: 'B', paymentMethods: [{ id: 'pm_B' }] }],
    [{ requestId: 'A', paymentMethods: [{ id: 'pm_A' }] }],
  ]);
});

it('sends the adapter error message with the matching request id', async () => {
  await CustomerSheet.initialize({
    merchantDisplayName: 'Test',
    customerId: 'cus_test',
    customerEphemeralKeySecret: 'ek_test',
    customerAdapter: {
      fetchPaymentMethods: async () => {
        throw new Error('Adapter failed');
      },
    },
  });
  await adapterListeners.get('onCustomerAdapterFetchPaymentMethodsCallback')!({
    requestId: 'A',
  });
  expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
    requestId: 'A',
    error: 'Adapter failed',
  });
});

it('answers attach and detach with the payment method and request id', async () => {
  const paymentMethod = { id: 'pm_attached' };
  await CustomerSheet.initialize({
    merchantDisplayName: 'Test',
    customerId: 'cus_test',
    customerEphemeralKeySecret: 'ek_test',
    customerAdapter: {
      attachPaymentMethod: async () => paymentMethod as any,
      detachPaymentMethod: async () => paymentMethod as any,
    },
  });
  await adapterListeners.get('onCustomerAdapterAttachPaymentMethodCallback')!({
    requestId: 'attach',
    paymentMethodId: 'pm_attached',
  });
  await adapterListeners.get('onCustomerAdapterDetachPaymentMethodCallback')!({
    requestId: 'detach',
    paymentMethodId: 'pm_attached',
  });
  expect(native.customerSheetRequestCallback.mock.calls).toEqual([
    [{ requestId: 'attach', paymentMethod }],
    [{ requestId: 'detach', paymentMethod }],
  ]);
});

it('sends a SetupIntent secret with the request id from the session provider', async () => {
  const merchant = provider();
  merchant.provideSetupIntentClientSecret.mockResolvedValue('seti_secret');
  await initialize(merchant);
  await adapterListeners.get(
    'onCustomerSessionProviderSetupIntentClientSecret'
  )!({ requestId: 'setup' });
  expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
    requestId: 'setup',
    clientSecret: 'seti_secret',
  });
});
