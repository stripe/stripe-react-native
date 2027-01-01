import { addListener } from '../events';
import { initPaymentSheet } from '../functions';
import NativeStripeSdk from '../specs/NativeStripeSdkModule';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../events', () => ({ addListener: jest.fn() }));
jest.mock('../specs/NativeStripeSdkModule', () => ({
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

const native = jest.mocked(NativeStripeSdk);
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
  jest.mocked(addListener).mockImplementation((event, handler) => {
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

it('does not let Payment Sheet answer an Embedded confirm event that carries a request id', async () => {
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
    requestId: 'req_embedded_intent',
  });

  expect(sheetConfirmHandler).not.toHaveBeenCalled();
  expect(
    native.intentCreationCallback.mock.calls.filter(
      ([result]) => !(result as { requestId?: string } | undefined)?.requestId
    )
  ).toEqual([]);
  expect(embeddedConfirmHandler).toHaveBeenCalledTimes(1);
  expect(native.intentCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'pi_embedded_secret',
    requestId: 'req_embedded_intent',
  });
});

it('does not let Payment Sheet answer an Embedded confirmation token event that carries a request id', async () => {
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
    requestId: 'req_embedded_token',
  });

  expect(sheetConfirmationTokenHandler).not.toHaveBeenCalled();
  expect(
    native.confirmationTokenCreationCallback.mock.calls.filter(
      ([result]) => !(result as { requestId?: string } | undefined)?.requestId
    )
  ).toEqual([]);
  expect(embeddedConfirmationTokenHandler).toHaveBeenCalledTimes(1);
  expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
    clientSecret: 'ct_embedded_secret',
    requestId: 'req_embedded_token',
  });
});
