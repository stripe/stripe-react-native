import { addPaymentsListener } from '../events';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

jest.mock('../events', () => ({ addPaymentsListener: jest.fn() }));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    createEmbeddedPaymentElement: jest.fn(),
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
const nextConfiguration = { merchantDisplayName: 'Retry' };

function emit(event: string, payload: any) {
  for (const handler of listeners.get(event) ?? []) {
    handler(payload);
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  Platform.OS = 'ios';
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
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

it('creates once and never reports an error when configurations arrive later', async () => {
  const errors: Array<Error | null> = [];
  const { result, rerender } = renderHook(
    ({
      intent,
      config,
    }: {
      intent: typeof intentConfig | null;
      config: typeof configuration | null;
    }) => {
      const hook = useEmbeddedPaymentElement(intent as any, config as any);
      errors.push(hook.loadingError);
      return hook;
    },
    { initialProps: { intent: null, config: null } }
  );

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(native.createEmbeddedPaymentElement).not.toHaveBeenCalled();
  expect(result.current.loadingError).toBeNull();

  rerender({ intent: intentConfig, config: configuration });

  await waitFor(() =>
    expect(result.current.embeddedPaymentElementView).not.toBeNull()
  );
  expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
  expect(errors.every((error) => error == null)).toBe(true);
  expect(result.current.loadingError).toBeNull();
});

it('clears a load error when a later configuration loads', async () => {
  native.createEmbeddedPaymentElement
    .mockRejectedValueOnce({
      message:
        "Cannot read property 'customPaymentMethodConfiguration' of null",
    })
    .mockResolvedValueOnce(undefined);

  const { result, rerender } = renderHook(
    ({ config }: { config: typeof configuration }) =>
      useEmbeddedPaymentElement(intentConfig, config),
    { initialProps: { config: configuration } }
  );

  await waitFor(() =>
    expect(result.current.loadingError?.message).toBe(
      "Cannot read property 'customPaymentMethodConfiguration' of null"
    )
  );

  rerender({ config: nextConfiguration });

  await waitFor(() =>
    expect(result.current.embeddedPaymentElementView).not.toBeNull()
  );
  expect(result.current.loadingError).toBeNull();
  expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(2);
});

it('clears a load error when the configuration goes away', async () => {
  native.createEmbeddedPaymentElement.mockRejectedValue({
    message: 'No such customer',
  });
  const { result, rerender } = renderHook(
    ({ config }: { config: typeof configuration | null }) =>
      useEmbeddedPaymentElement(intentConfig, config as any),
    { initialProps: { config: configuration as typeof configuration | null } }
  );
  await waitFor(() =>
    expect(result.current.loadingError?.message).toBe('No such customer')
  );

  rerender({ config: null });

  expect(result.current.loadingError).toBeNull();
  expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
});

it('keeps an Android load error until the native view loads', async () => {
  Platform.OS = 'android';
  const { result, rerender } = renderHook(
    ({ config }: { config: typeof configuration }) =>
      useEmbeddedPaymentElement(intentConfig, config),
    { initialProps: { config: configuration } }
  );
  await act(async () => {
    emit('onEmbeddedPaymentElementLoadingFailed', {
      message: 'No such customer',
    });
  });

  // React Native sends no prop for an equal configuration, so nothing reloads.
  rerender({ config: { ...configuration } });
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.loadingError?.message).toBe('No such customer');

  await act(async () => {
    emit('onEmbeddedPaymentElementDidUpdateHeight', { height: 1 });
  });
  expect(result.current.loadingError).toBeNull();
});

it('still shows a native load failure for the current attempt, including when it arrives early', async () => {
  let finishCreate: (() => void) | undefined;
  native.createEmbeddedPaymentElement.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishCreate = resolve;
      })
  );

  const { result } = renderHook(() =>
    useEmbeddedPaymentElement(intentConfig, configuration)
  );

  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );
  const confirmSurfaceId = (
    native.createEmbeddedPaymentElement.mock.calls[0][1] as unknown as {
      confirmSurfaceId: string;
    }
  ).confirmSurfaceId;

  await act(async () => {
    emit('onEmbeddedPaymentElementLoadingFailed', {
      confirmSurfaceId,
      message: 'The card form failed to load.',
    });
  });
  expect(result.current.loadingError?.message).toBe(
    'The card form failed to load.'
  );

  await act(async () => {
    finishCreate?.();
    await Promise.resolve();
  });
  expect(result.current.loadingError?.message).toBe(
    'The card form failed to load.'
  );
});
