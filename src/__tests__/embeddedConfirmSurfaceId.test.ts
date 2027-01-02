import { addPaymentsListener } from '../events';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

jest.mock('../events', () => ({
  addPaymentsListener: jest.fn(),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  isPaymentsPackageEmbeddedId: (id?: string | null) =>
    typeof id === 'string' && id.startsWith('embedded-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    createEmbeddedPaymentElement: jest.fn(),
    updateEmbeddedPaymentElement: jest.fn(),
    confirmEmbeddedPaymentElement: jest.fn(),
    clearEmbeddedPaymentOption: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeEmbeddedPaymentElement: {},
  NativeEmbeddedPaymentElementCommands: {},
}));

const native = jest.mocked(NativeStripePayments);
const listeners = new Map<string, Array<(event: any) => void>>();
const intentConfig = { mode: { amount: 100, currencyCode: 'USD' } } as any;
const configuration = { merchantDisplayName: 'Test' };

function emit(event: string, payload: any) {
  for (const handler of listeners.get(event) ?? []) {
    handler(payload);
  }
}

function createdSurfaceId() {
  return (
    native.createEmbeddedPaymentElement.mock.calls[0][1] as unknown as {
      confirmSurfaceId: string;
    }
  ).confirmSurfaceId;
}

beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  Platform.OS = 'ios';
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
  native.updateEmbeddedPaymentElement.mockResolvedValue({
    status: 'succeeded',
  });
  native.confirmEmbeddedPaymentElement.mockResolvedValue({
    status: 'completed',
  });
  native.clearEmbeddedPaymentOption.mockResolvedValue(undefined);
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

async function mountEmbedded() {
  const rendered = renderHook(() =>
    useEmbeddedPaymentElement(intentConfig, configuration)
  );
  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );
  await act(async () => {
    await Promise.resolve();
  });
  return rendered;
}

it('sends one confirmSurfaceId with create, update, confirm, and clear on iOS', async () => {
  const { result } = await mountEmbedded();
  const confirmSurfaceId = createdSurfaceId();
  expect(confirmSurfaceId).toEqual(expect.any(String));
  expect(confirmSurfaceId.length).toBeGreaterThan(0);

  await act(async () => {
    await result.current.update({
      mode: { amount: 200, currencyCode: 'USD' },
    } as any);
  });
  expect(native.updateEmbeddedPaymentElement).toHaveBeenCalledWith(
    expect.objectContaining({ confirmSurfaceId })
  );

  await act(async () => {
    await result.current.confirm();
  });
  expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledWith(
    -1,
    confirmSurfaceId
  );

  await act(async () => {
    await result.current.clearPaymentOption();
  });
  expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(
    -1,
    confirmSurfaceId
  );
});

it('ignores Embedded events that carry another confirmSurfaceId', async () => {
  const { result } = await mountEmbedded();
  const confirmSurfaceId = createdSurfaceId();

  act(() => {
    emit('onEmbeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: { label: 'Visa', paymentMethodType: 'card' },
      confirmSurfaceId: 'other-screen',
    });
    emit('onEmbeddedPaymentElementDidUpdateHeight', {
      height: 120,
      confirmSurfaceId: 'other-screen',
    });
  });
  expect(result.current.paymentOption).toBeNull();
  expect(result.current.isLoaded).toBe(false);

  act(() => {
    emit('onEmbeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: { label: 'Visa', paymentMethodType: 'card' },
      confirmSurfaceId,
    });
    emit('onEmbeddedPaymentElementDidUpdateHeight', {
      height: 120,
      confirmSurfaceId,
    });
  });
  expect(result.current.paymentOption).toEqual({
    label: 'Visa',
    paymentMethodType: 'card',
  });
  expect(result.current.isLoaded).toBe(true);
});

it('loads the element again when its view reports that it was replaced', async () => {
  await mountEmbedded();
  const confirmSurfaceId = createdSurfaceId();
  native.createEmbeddedPaymentElement.mockClear();

  await act(async () => {
    emit('onEmbeddedPaymentElementDidUpdateHeight', {
      height: 120,
      confirmSurfaceId,
    });
  });

  await act(async () => {
    emit('onEmbeddedPaymentElementLoadingFailed', {
      message:
        'This Embedded Payment Element is no longer loaded. Load it again.',
      confirmSurfaceId,
    });
  });

  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1)
  );
  expect(createdSurfaceId()).toBe(confirmSurfaceId);
  expect(native.createEmbeddedPaymentElement.mock.calls[0][0]).toEqual(
    expect.objectContaining({ mode: { amount: 100, currencyCode: 'USD' } })
  );
});

it('reloads with the last successful update amount', async () => {
  const { result } = await mountEmbedded();
  const confirmSurfaceId = createdSurfaceId();

  await act(async () => {
    emit('onEmbeddedPaymentElementDidUpdateHeight', {
      height: 120,
      confirmSurfaceId,
    });
  });

  await act(async () => {
    await result.current.update({
      mode: { amount: 200, currencyCode: 'USD' },
    } as any);
  });

  native.createEmbeddedPaymentElement.mockClear();
  await act(async () => {
    emit('onEmbeddedPaymentElementLoadingFailed', {
      message:
        'This Embedded Payment Element is no longer loaded. Load it again.',
      confirmSurfaceId,
    });
  });

  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1)
  );
  expect(native.createEmbeddedPaymentElement.mock.calls[0][0]).toEqual(
    expect.objectContaining({ mode: { amount: 200, currencyCode: 'USD' } })
  );
});

it('asks Android native to emit typed Embedded events', async () => {
  Platform.OS = 'android';
  await mountEmbedded();
  expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      paymentsTypedEvents: true,
    })
  );
});

it('turns a string confirm error into an Error', async () => {
  const { result } = await mountEmbedded();
  native.confirmEmbeddedPaymentElement.mockResolvedValue({
    status: 'failed',
    error: 'This Embedded Payment Element is no longer loaded. Load it again.',
  } as any);

  let confirmed: { status: string; error?: Error } | undefined;
  await act(async () => {
    confirmed = (await result.current.confirm()) as {
      status: string;
      error?: Error;
    };
  });
  expect(confirmed?.status).toBe('failed');
  expect(confirmed?.error).toBeInstanceOf(Error);
  expect(confirmed?.error?.message).toBe(
    'This Embedded Payment Element is no longer loaded. Load it again.'
  );
});
