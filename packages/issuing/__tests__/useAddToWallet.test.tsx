import { TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { AddToWalletController } from '../src/createAddToWallet';
import { createAddToWallet } from '../src/createAddToWallet';
import { useAddToWallet } from '../src/useAddToWallet';
import type { CreateAddToWalletOptions } from '../src/types';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

jest.mock('../src/createAddToWallet', () => {
  const actual = jest.requireActual('../src/createAddToWallet');
  return {
    ...actual,
    createAddToWallet: jest.fn(),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const create = createAddToWallet as jest.MockedFunction<
  typeof createAddToWallet
>;

const card = {
  primaryAccountIdentifier: null,
  name: 'Ada Lovelace',
  description: 'Company card',
  lastFour: '4242',
  brand: 'Visa',
};

function stripe(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_issuing' });
}

function controller(
  status: 'ready' | 'ineligible',
  client: StripeClient = stripe()
): AddToWalletController {
  const handle = new AddToWalletController(
    client,
    status,
    {
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
      testEnv: true,
      isBounceProvisioned: true,
    },
    card,
    status === 'ineligible'
      ? { status: 'UNSUPPORTED_DEVICE' }
      : { token: { id: 'tok_yellow', network: 4, serviceProvider: 4 } }
  );
  jest.spyOn(handle, 'destroy');
  return handle;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  create.mockReset();
});

describe('useAddToWallet', () => {
  it('stays idle and does not load while disabled', async () => {
    const getConfiguration = jest.fn();
    const { result } = renderHook(() =>
      useAddToWallet({
        client: stripe(),
        enabled: false,
        getConfiguration,
      })
    );
    await flush();
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('loads from context and exposes an ineligible controller', async () => {
    const current = stripe();
    contextClient.mockReturnValue(current);
    const handle = controller('ineligible');
    create.mockResolvedValue(handle);
    const getConfiguration = jest.fn(async () => ({
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    }));

    const { result } = renderHook(() => useAddToWallet({ getConfiguration }));
    await flush();

    expect(create).toHaveBeenCalledWith(current, {
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    });
    expect(result.current.status).toBe('ineligible');
    expect(result.current.details?.status).toBe('UNSUPPORTED_DEVICE');
    expect(result.current.error).toBeNull();
    expect(result.current.testEnv).toBe(true);
  });

  it('reports a ready controller and destroys it on reload and unmount', async () => {
    const current = stripe();
    const first = controller('ready', current);
    const second = controller('ready', current);
    create.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const getConfiguration = jest.fn(async () => ({
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    }));

    const { result, unmount } = renderHook(() =>
      useAddToWallet({ client: current, getConfiguration })
    );
    await flush();
    expect(result.current.status).toBe('ready');
    expect(result.current.details?.token).toEqual({
      id: 'tok_yellow',
      network: 4,
      serviceProvider: 4,
    });
    expect(result.current.isBounceProvisioned).toBe(true);
    expect(result.current.client).toBe(current);

    await act(async () => {
      await result.current.reload();
    });
    expect(first.destroy).toHaveBeenCalledWith();
    expect(result.current.ephemeralKey).toEqual({ secret: 'ek_test' });
    expect(create).toHaveBeenCalledTimes(2);

    unmount();
    expect(second.destroy).toHaveBeenCalledWith();
  });

  it('surfaces a missing client and a configuration failure as error', async () => {
    const missing = renderHook(() =>
      useAddToWallet({
        getConfiguration: async () => ({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        }),
      })
    );
    await flush();
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toBeInstanceOf(FailedError);
    expect(missing.result.current.error?.message).toBe(
      'useAddToWallet requires a StripeClient. Pass { client } or mount StripeClientProvider.'
    );
    expect(create).not.toHaveBeenCalled();

    const current = stripe();
    create.mockRejectedValue(new FailedError('ephemeral key expired'));
    const failed = renderHook(() =>
      useAddToWallet({
        client: current,
        getConfiguration: async () => ({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        }),
      })
    );
    await flush();
    expect(failed.result.current.status).toBe('error');
    expect(failed.result.current.error?.message).toBe('ephemeral key expired');
    expect(failed.result.current.details).toBeUndefined();

    create.mockRejectedValue('nope');
    const unknown = renderHook(() =>
      useAddToWallet({
        client: current,
        getConfiguration: async () => ({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        }),
      })
    );
    await flush();
    expect(unknown.result.current.status).toBe('error');
    expect(unknown.result.current.error?.message).toBe('The operation failed');
  });

  it('destroys a controller that resolves after unmount and ignores a late failure', async () => {
    const current = stripe();
    let resolveCreate: (value: AddToWalletController) => void = () => undefined;
    let rejectCreate: (error: unknown) => void = () => undefined;
    create
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCreate = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectCreate = reject;
          })
      );

    const late = renderHook(() =>
      useAddToWallet({
        client: current,
        getConfiguration: async () => ({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        }),
      })
    );
    await flush();
    late.unmount();
    const created = controller('ready');
    await act(async () => {
      resolveCreate(created);
    });
    expect(created.destroy).toHaveBeenCalledWith();

    const failed = renderHook(() =>
      useAddToWallet({
        client: current,
        getConfiguration: async () => ({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        }),
      })
    );
    await flush();
    const before = failed.result.current;
    expect(before.status).toBe('loading');
    expect(before.error).toBeNull();
    failed.unmount();
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    await act(async () => {
      rejectCreate(new Error('late'));
    });
    expect(failed.result.current).toBe(before);
    expect(failed.result.current.status).toBe('loading');
    expect(failed.result.current.error).toBeNull();
    expect(create).toHaveBeenCalledTimes(2);
    const stateUpdates = consoleError.mock.calls.filter((call) =>
      call.some((part) =>
        /Can't perform a React state update on an unmounted component|state update on an unmounted/i.test(
          String(part)
        )
      )
    );
    expect(stateUpdates).toEqual([]);
    consoleError.mockRestore();
  });

  it('never checks the card when the configuration resolves after unmount', async () => {
    const native = { canAddCardToWallet: jest.fn() };
    const getEnforcing = jest
      .spyOn(TurboModuleRegistry, 'getEnforcing')
      .mockImplementation((() => native) as never);
    create.mockImplementation(
      jest.requireActual('../src/createAddToWallet').createAddToWallet
    );
    try {
      let resolveConfiguration: (
        value: CreateAddToWalletOptions
      ) => void = () => undefined;
      const { result, unmount } = renderHook(() =>
        useAddToWallet({
          client: stripe(),
          getConfiguration: () =>
            new Promise<CreateAddToWalletOptions>((resolve) => {
              resolveConfiguration = resolve;
            }),
        })
      );
      await flush();
      const before = result.current;
      unmount();
      await act(async () => {
        resolveConfiguration({
          ephemeralKey: { secret: 'ek_test' },
          cardDetails: card,
        });
      });
      await flush();

      expect(native.canAddCardToWallet).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(result.current).toBe(before);
    } finally {
      getEnforcing.mockRestore();
    }
  });

  it('skips the idle update when a newer load replaces a disabled one', async () => {
    const current = stripe();
    let finishDestroy: (value?: unknown) => void = () => undefined;
    const first = controller('ready');
    (first.destroy as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishDestroy = resolve;
        })
    );
    create.mockResolvedValue(first);
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useAddToWallet({
          client: current,
          enabled,
          getConfiguration: async () => ({
            ephemeralKey: { secret: 'ek_test' },
            cardDetails: card,
          }),
        }),
      { initialProps: { enabled: true } }
    );
    await flush();
    expect(result.current.status).toBe('ready');

    let reload: Promise<void> = Promise.resolve();
    await act(async () => {
      reload = result.current.reload();
      await Promise.resolve();
    });
    rerender({ enabled: false });
    finishDestroy();
    await act(async () => {
      await reload;
    });
    await flush();
    expect(result.current.status).toBe('idle');
    expect(first.destroy).toHaveBeenCalledWith();
  });

  function slowDestroy(handle: AddToWalletController) {
    let finish: (value?: unknown) => void = () => undefined;
    (handle.destroy as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    return () => finish();
  }

  it('loads the configuration only for the newest of rapid reloads', async () => {
    const current = stripe();
    const first = controller('ready', current);
    const finishDestroy = slowDestroy(first);
    create
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(controller('ready', current));
    const getConfiguration = jest.fn(async () => ({
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    }));
    const { result } = renderHook(() =>
      useAddToWallet({ client: current, getConfiguration })
    );
    await flush();
    expect(getConfiguration).toHaveBeenCalledTimes(1);

    let stale: Promise<void> = Promise.resolve();
    let newest: Promise<void> = Promise.resolve();
    await act(async () => {
      stale = result.current.reload();
      newest = result.current.reload();
      await newest;
    });
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    finishDestroy();
    await act(async () => {
      await stale;
    });
    await flush();
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
  });

  it('stops a reload when the hook unmounts while the old controller is destroyed', async () => {
    const current = stripe();
    const first = controller('ready', current);
    const finishDestroy = slowDestroy(first);
    create.mockResolvedValueOnce(first);
    const getConfiguration = jest.fn(async () => ({
      ephemeralKey: { secret: 'ek_test' },
      cardDetails: card,
    }));
    const { result, unmount } = renderHook(() =>
      useAddToWallet({ client: current, getConfiguration })
    );
    await flush();

    let reload: Promise<void> = Promise.resolve();
    await act(async () => {
      reload = result.current.reload();
      await Promise.resolve();
    });
    unmount();
    finishDestroy();
    await act(async () => {
      await reload;
    });
    await flush();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
