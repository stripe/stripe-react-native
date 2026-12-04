import { Platform, TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useAddressSheet } from '../src';
import type { AddressSheetController, CreateAddressSheetOptions } from '../src';
import * as addressSheetModule from '../src/addressSheet';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  presentAddressSheet: jest.fn(),
  dismissAddressSheet: jest.fn(async () => undefined),
};

const ready: CreateAddressSheetOptions = {
  sheetTitle: 'Shipping address',
  defaultValues: { name: 'Jane Doe' },
};

const collected = {
  name: 'Jane Doe',
  address: {
    city: 'San Francisco',
    country: 'US',
    line1: '510 Townsend',
    line2: '',
    postalCode: '94103',
    state: 'CA',
  },
  phone: '+15551212',
  isCheckboxSelected: false,
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

async function flush(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  Platform.OS = 'android';
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  native.presentAddressSheet.mockReset();
  native.dismissAddressSheet.mockReset();
  native.presentAddressSheet.mockResolvedValue({});
  native.dismissAddressSheet.mockResolvedValue(undefined);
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

describe('useAddressSheet', () => {
  it('stays idle during render while disabled', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const seen: string[] = [];
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) => {
        const sheet = useAddressSheet({
          enabled: props.enabled,
          getConfiguration,
        });
        seen.push(sheet.status);
        return sheet;
      },
      { initialProps: { enabled: false } }
    );
    expect(seen[0]).toBe('idle');
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Address Sheet is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Address Sheet is disabled.',
    });
    expect(result.current.status).toBe('idle');

    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(native.presentAddressSheet).not.toHaveBeenCalled();

    rerender({ enabled: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);
  });

  it('prefers the client passed to the hook', async () => {
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() =>
      useAddressSheet({
        client: inner,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(result.current.controller?.status).toBe('ready');

    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await act(async () => {
      await result.current.present();
    });
    expect(native.presentAddressSheet).toHaveBeenCalledWith(
      expect.any(Object),
      resolveClientArgs(inner)
    );
  });

  it('reports a load failure and a missing client', async () => {
    const stripe = client('pk_load_error');
    const { result } = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('address lookup failed');
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
    expect(result.current.error?.message).toBe('address lookup failed');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Address Sheet is not ready.',
    });

    const missing = renderHook(() =>
      useAddressSheet({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toMatchObject({
      message:
        'useAddressSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });

    const wrapped = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(wrapped.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('surfaces a configuration/appearance error at present time, not at create time', async () => {
    const stripe = client('pk_present_error');
    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad appearance' },
    });
    const { result } = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).not.toBeNull();

    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({
          code: 'Failed',
          message: 'Bad appearance',
        }),
      });
    });
    expect(result.current.status).toBe('ready');
  });

  it('resolves completed, canceled, and failed when the sheet is dismissed', async () => {
    const stripe = client('pk_present');
    let release: (value: object) => void = () => undefined;
    native.presentAddressSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let settled = false;
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current
        .present({
          defaultValues: { name: 'Updated' },
          iosPresentationStyle: 'formSheet',
          iosAnimationStyle: 'dissolve',
        })
        .then((value) => {
          settled = true;
          return value;
        });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(settled).toBe(false);
    expect(result.current.status).toBe('presenting');
    expect(native.presentAddressSheet).toHaveBeenCalledWith(
      { sheetTitle: 'Shipping address', defaultValues: { name: 'Updated' } },
      resolveClientArgs(stripe)
    );
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Address Sheet is not ready.',
    });
    await act(async () => {
      release({ result: collected });
      await presented;
    });
    expect(settled).toBe(true);
    expect(result.current.status).toBe('ready');
    await expect(presented).resolves.toEqual({
      status: 'completed',
      address: collected,
    });

    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The flow has been canceled.' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'canceled',
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();

    native.presentAddressSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'No publishable key set.' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({
          code: 'Failed',
          message: 'No publishable key set.',
        }),
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();

    native.presentAddressSheet.mockRejectedValueOnce(
      new Error('sheet failed to open')
    );
    await act(async () => {
      await expect(result.current.present()).rejects.toMatchObject({
        code: 'Failed',
        message: 'sheet failed to open',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('sheet failed to open');
  });

  it('reloads configuration and destroys the previous sheet', async () => {
    const stripe = client('pk_reload');
    const configs = [ready, { ...ready, sheetTitle: 'Billing address' }];
    const getConfiguration = jest.fn(async () => {
      const next = configs.shift();
      if (next == null) {
        throw new Error('no configuration');
      }
      return next;
    });
    const { result, rerender } = renderHook(
      (props: { getConfiguration: () => Promise<CreateAddressSheetOptions> }) =>
        useAddressSheet({
          client: stripe,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const first = result.current.controller;

    const rebound = jest.fn(() => getConfiguration());
    rerender({ getConfiguration: rebound });
    await act(async () => {
      await Promise.resolve();
    });
    expect(rebound).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);

    let reloaded: Promise<void> = Promise.resolve();
    await act(async () => {
      reloaded = result.current.reload();
      await flush();
    });
    await reloaded;
    expect(rebound).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
    expect(first?.status).toBe('destroyed');
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);
    expect(result.current.controller?.status).toBe('ready');

    native.presentAddressSheet.mockResolvedValueOnce({ result: collected });
    await act(async () => {
      await result.current.present();
    });
    expect(native.presentAddressSheet).toHaveBeenLastCalledWith(
      { sheetTitle: 'Billing address', defaultValues: { name: 'Jane Doe' } },
      resolveClientArgs(stripe)
    );
  });

  it('destroys the sheet on unmount and when configuration resolves late', async () => {
    const stripe = client('pk_unmount');
    const mounted = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mounted.result.current.status).toBe('ready');
    const created = mounted.result.current.controller;
    mounted.unmount();
    await act(async () => {
      await flush();
    });
    expect(created?.status).toBe('destroyed');
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(1);

    let resolveConfiguration: (value: CreateAddressSheetOptions) => void = () =>
      undefined;
    const late = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolveConfiguration = resolve;
          }),
      })
    );
    late.unmount();
    await act(async () => {
      resolveConfiguration(ready);
      await flush();
    });
    expect(native.dismissAddressSheet).toHaveBeenCalledTimes(2);
  });

  it('drops a superseded load and destroys a sheet whose close throws', async () => {
    const stripe = client('pk_stale_load');
    const originalCreate = addressSheetModule.createAddressSheet;
    const created: AddressSheetController[] = [];
    jest
      .spyOn(addressSheetModule, 'createAddressSheet')
      .mockImplementation(async (stripeClient, options) => {
        const controller = await originalCreate(stripeClient, options);
        created.push(controller);
        if (created.length === 1) {
          jest
            .spyOn(controller, 'destroy')
            .mockRejectedValueOnce(new Error('destroy failed'));
        }
        return controller;
      });

    const resolvers: Array<(value: CreateAddressSheetOptions) => void> = [];
    const { result } = renderHook(() =>
      useAddressSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          }),
      })
    );
    expect(resolvers).toHaveLength(1);

    let settled = false;
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload().then(() => {
        settled = true;
      });
    });
    expect(resolvers).toHaveLength(2);

    await act(async () => {
      resolvers[0]?.(ready);
      await flush();
    });
    expect(settled).toBe(false);
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(created[0]?.destroy).toHaveBeenCalledTimes(2);
    expect(created[0]?.status).toBe('destroyed');

    await act(async () => {
      resolvers[1]?.({ sheetTitle: 'Billing address' });
      await flush();
      await reloaded;
    });
    expect(settled).toBe(true);
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(created[1]?.status).toBe('ready');
  });
});
