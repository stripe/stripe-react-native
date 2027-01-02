import { addPaymentsListener } from '../events';
import { initPaymentSheet } from '../functions';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../events', () => ({
  addPaymentsListener: jest.fn(),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  isPaymentsPackageEmbeddedId: (id?: string | null) =>
    typeof id === 'string' && id.startsWith('embedded-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: { getConstants: jest.fn(() => ({})) },
}));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    initPaymentSheet: jest.fn(),
    intentCreationCallback: jest.fn(),
    confirmationTokenCreationCallback: jest.fn(),
    createEmbeddedPaymentElement: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeEmbeddedPaymentElement: {},
  NativeEmbeddedPaymentElementCommands: {},
}));

const native = jest.mocked(NativeStripePayments);
const listeners = new Map<string, Array<(event: any) => void>>();

function emit(event: string, payload: any) {
  for (const handler of listeners.get(event) ?? []) {
    handler(payload);
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  native.initPaymentSheet.mockResolvedValue({});
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
  native.intentCreationCallback.mockResolvedValue(undefined);
  native.confirmationTokenCreationCallback.mockResolvedValue(undefined);
  jest.mocked(addPaymentsListener).mockImplementation((event, handler) => {
    const registered = listeners.get(event) ?? [];
    registered.push(handler as (payload: any) => void);
    listeners.set(event, registered);
    return {
      remove: jest.fn(() => {
        const current = listeners.get(event) ?? [];
        listeners.set(
          event,
          current.filter((registeredHandler) => registeredHandler !== handler)
        );
      }),
    } as any;
  });
});

async function mountEmbedded(intentConfig: Record<string, unknown>) {
  renderHook(() =>
    useEmbeddedPaymentElement(intentConfig as any, {
      merchantDisplayName: 'Test',
    })
  );
  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );
}

it('sends the Embedded Payment Element confirm request id back with the intent result', async () => {
  const confirmHandler = jest.fn((_method, _save, intentCreationCallback) => {
    intentCreationCallback({ clientSecret: 'pi_embedded_secret' });
  });

  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmHandler,
  });

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
    requestId: 'req_embedded_intent',
  });

  expect(confirmHandler).toHaveBeenCalledTimes(1);
  expect(confirmHandler.mock.calls[0][2]).not.toBe(
    native.intentCreationCallback
  );
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_embedded_secret',
    requestId: 'req_embedded_intent',
  });
});

it('passes the intent result through when the confirm event has no request id', async () => {
  const result = { clientSecret: 'pi_embedded_secret' };
  const confirmHandler = jest.fn((_method, _save, intentCreationCallback) => {
    intentCreationCallback(result);
  });

  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmHandler,
  });

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
  });

  expect(native.intentCreationCallback).toHaveBeenCalledWith(result);
});

it('sends the Embedded Payment Element confirm request id back with the confirmation token result', async () => {
  const confirmationTokenConfirmHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_embedded_secret' });
    }
  );

  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmationTokenConfirmHandler,
  });

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
    requestId: 'req_embedded_token',
  });

  expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_embedded_secret',
    requestId: 'req_embedded_token',
  });
});

it('passes the confirmation token result through when the confirm event has no request id', async () => {
  const result = { clientSecret: 'ct_embedded_secret' };
  const confirmationTokenConfirmHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback(result);
    }
  );

  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmationTokenConfirmHandler,
  });

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
  });

  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith(result);
});

it('sends the Payment Sheet confirm request id back with the intent result', async () => {
  const confirmHandler = jest.fn((_method, _save, intentCreationCallback) => {
    intentCreationCallback({ clientSecret: 'pi_sheet_secret' });
  });

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmHandler,
    },
  } as any);

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
    requestId: 'req_sheet_intent',
  });

  expect(confirmHandler).toHaveBeenCalledTimes(1);
  expect(confirmHandler.mock.calls[0][2]).not.toBe(
    native.intentCreationCallback
  );
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_sheet_secret',
    requestId: 'req_sheet_intent',
  });
});

it('sends the Payment Sheet confirm request id back with the confirmation token result', async () => {
  const confirmationTokenConfirmHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_sheet_secret' });
    }
  );

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmationTokenConfirmHandler,
    },
  } as any);

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
    requestId: 'req_sheet_token',
  });

  expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_sheet_secret',
    requestId: 'req_sheet_token',
  });
});

it('lets Payment Sheet and Embedded both echo a confirm event request id', async () => {
  const sheetConfirmHandler = jest.fn(
    (_method, _save, intentCreationCallback) => {
      intentCreationCallback({ clientSecret: 'pi_sheet_secret' });
    }
  );
  const embeddedConfirmHandler = jest.fn(
    (_method, _save, intentCreationCallback) => {
      intentCreationCallback({ clientSecret: 'pi_embedded_secret' });
    }
  );

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmHandler: sheetConfirmHandler,
    },
  } as any);
  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmHandler: embeddedConfirmHandler,
  });

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
    requestId: 'req_shared_intent',
  });

  expect(sheetConfirmHandler).toHaveBeenCalledTimes(1);
  expect(embeddedConfirmHandler).toHaveBeenCalledTimes(1);
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_sheet_secret',
    requestId: 'req_shared_intent',
  });
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_embedded_secret',
    requestId: 'req_shared_intent',
  });
});

it('lets Payment Sheet and Embedded both echo a confirmation token event request id', async () => {
  const sheetConfirmationTokenHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_sheet_secret' });
    }
  );
  const embeddedConfirmationTokenHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_embedded_secret' });
    }
  );

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmationTokenConfirmHandler: sheetConfirmationTokenHandler,
    },
  } as any);
  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmationTokenConfirmHandler: embeddedConfirmationTokenHandler,
  });

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
    requestId: 'req_shared_token',
  });

  expect(sheetConfirmationTokenHandler).toHaveBeenCalledTimes(1);
  expect(embeddedConfirmationTokenHandler).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_sheet_secret',
    requestId: 'req_shared_token',
  });
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_embedded_secret',
    requestId: 'req_shared_token',
  });
});

async function mountBothConfirmHandlers() {
  const sheetConfirmHandler = jest.fn(
    (_method, _save, intentCreationCallback) => {
      intentCreationCallback({ clientSecret: 'pi_sheet_secret' });
    }
  );
  const embeddedConfirmHandler = jest.fn(
    (_method, _save, intentCreationCallback) => {
      intentCreationCallback({ clientSecret: 'pi_embedded_secret' });
    }
  );

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmHandler: sheetConfirmHandler,
    },
  } as any);
  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmHandler: embeddedConfirmHandler,
  });

  return { sheetConfirmHandler, embeddedConfirmHandler };
}

async function mountBothConfirmationTokenHandlers() {
  const sheetConfirmationTokenHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_sheet_secret' });
    }
  );
  const embeddedConfirmationTokenHandler = jest.fn(
    (_token, confirmationTokenCreationCallback) => {
      confirmationTokenCreationCallback({ clientSecret: 'ct_embedded_secret' });
    }
  );

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    intentConfiguration: {
      mode: { amount: 100, currencyCode: 'USD' },
      confirmationTokenConfirmHandler: sheetConfirmationTokenHandler,
    },
  } as any);
  await mountEmbedded({
    mode: { amount: 100, currencyCode: 'USD' },
    confirmationTokenConfirmHandler: embeddedConfirmationTokenHandler,
  });

  return { sheetConfirmationTokenHandler, embeddedConfirmationTokenHandler };
}

it('runs only the Embedded confirm handler for an Embedded intent event', async () => {
  const { sheetConfirmHandler, embeddedConfirmHandler } =
    await mountBothConfirmHandlers();

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
    requestId: 'req_embedded_intent',
    source: 'embedded',
  });

  expect(embeddedConfirmHandler).toHaveBeenCalledTimes(1);
  expect(sheetConfirmHandler).not.toHaveBeenCalled();
  expect(embeddedConfirmHandler.mock.calls[0]).toHaveLength(3);
  expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_embedded_secret',
    requestId: 'req_embedded_intent',
  });
});

it('runs only the Payment Sheet confirm handler for a Payment Sheet intent event', async () => {
  const { sheetConfirmHandler, embeddedConfirmHandler } =
    await mountBothConfirmHandlers();

  emit('onConfirmHandlerCallback', {
    paymentMethod: {},
    shouldSavePaymentMethod: false,
    requestId: 'req_sheet_intent',
    source: 'paymentSheet',
  });

  expect(sheetConfirmHandler).toHaveBeenCalledTimes(1);
  expect(embeddedConfirmHandler).not.toHaveBeenCalled();
  expect(sheetConfirmHandler.mock.calls[0]).toHaveLength(3);
  expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_sheet_secret',
    requestId: 'req_sheet_intent',
  });
});

it('runs only the Embedded confirmation token handler for an Embedded token event', async () => {
  const { sheetConfirmationTokenHandler, embeddedConfirmationTokenHandler } =
    await mountBothConfirmationTokenHandlers();

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
    requestId: 'req_embedded_token',
    source: 'embedded',
  });

  expect(embeddedConfirmationTokenHandler).toHaveBeenCalledTimes(1);
  expect(sheetConfirmationTokenHandler).not.toHaveBeenCalled();
  expect(embeddedConfirmationTokenHandler.mock.calls[0]).toHaveLength(2);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_embedded_secret',
    requestId: 'req_embedded_token',
  });
});

it('runs only the Payment Sheet confirmation token handler for a Payment Sheet token event', async () => {
  const { sheetConfirmationTokenHandler, embeddedConfirmationTokenHandler } =
    await mountBothConfirmationTokenHandlers();

  emit('onConfirmationTokenHandlerCallback', {
    confirmationToken: {},
    requestId: 'req_sheet_token',
    source: 'paymentSheet',
  });

  expect(sheetConfirmationTokenHandler).toHaveBeenCalledTimes(1);
  expect(embeddedConfirmationTokenHandler).not.toHaveBeenCalled();
  expect(sheetConfirmationTokenHandler.mock.calls[0]).toHaveLength(2);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_sheet_secret',
    requestId: 'req_sheet_token',
  });
});
