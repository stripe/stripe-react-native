import { TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useLinkController } from '../link';
import type { LinkController, LinkControllerConfiguration } from '../src/link';
import * as linkModule from '../src/link/createLinkController';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
    useStripeClient: jest.fn(() => null),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initLinkController: jest.fn(),
  presentLinkController: jest.fn(),
  confirmLinkControllerSetupIntent: jest.fn(),
};

const ready: LinkControllerConfiguration = {
  merchantDisplayName: 'Example Ltd.',
  email: 'jenny@example.com',
};

const paymentMethod = {
  id: 'pm_hook',
  liveMode: false,
  customerId: '',
  billingDetails: {},
  paymentMethodType: 'Card',
  AuBecsDebit: {},
  BacsDebit: {},
  Card: {},
  Fpx: {},
  Ideal: {},
  SepaDebit: {},
  USBankAccount: {},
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
  install.mockReset();
  install.mockResolvedValue(undefined);
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  native.initLinkController.mockReset();
  native.presentLinkController.mockReset();
  native.confirmLinkControllerSetupIntent.mockReset();
  native.initLinkController.mockResolvedValue({});
  native.presentLinkController.mockResolvedValue({ paymentMethod });
  native.confirmLinkControllerSetupIntent.mockResolvedValue({});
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

describe('useLinkController', () => {
  it('starts loading, then presents after the configuration resolves', async () => {
    const stripe = client('pk_link_hook');
    const seen: string[] = [];
    let earlyPresent: Promise<unknown> | null = null;
    let resolveConfiguration: (
      value: LinkControllerConfiguration
    ) => void = () => undefined;
    const getConfiguration = jest.fn(
      () =>
        new Promise<LinkControllerConfiguration>((resolve) => {
          resolveConfiguration = resolve;
        })
    );
    const { result } = renderHook(() => {
      const link = useLinkController({ client: stripe, getConfiguration });
      seen.push(link.status);
      if (link.status === 'loading' && earlyPresent == null) {
        earlyPresent = link.present().catch((error: unknown) => error);
      }
      return link;
    });
    expect(seen).toEqual(['loading']);
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await expect(earlyPresent).resolves.toMatchObject({
      code: 'Failed',
      message: 'Link is not ready.',
    });
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link is not ready.',
    });
    await expect(
      result.current.confirmSetupIntent('seti_early')
    ).rejects.toMatchObject({
      message: 'Link is not ready.',
    });
    expect(native.initLinkController).not.toHaveBeenCalled();

    await act(async () => {
      resolveConfiguration(ready);
      await flush();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(install).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(native.initLinkController).toHaveBeenCalledWith(
      ready,
      resolveClientArgs(stripe)
    );

    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
        paymentMethod,
      });
    });
    expect(native.presentLinkController).toHaveBeenCalledWith();
    expect(result.current.status).toBe('ready');

    await act(async () => {
      await expect(
        result.current.confirmSetupIntent('seti_hook')
      ).resolves.toEqual({ status: 'completed' });
    });
    expect(native.confirmLinkControllerSetupIntent).toHaveBeenCalledWith({
      clientSecret: 'seti_hook',
    });
  });

  it('prefers the client passed to the hook', async () => {
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() =>
      useLinkController({
        client: inner,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await flush();
    });
    expect(install).not.toHaveBeenCalled();
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(native.initLinkController).toHaveBeenCalledWith(
      ready,
      resolveClientArgs(inner)
    );
  });

  it('uses the provider client when the hook does not receive one', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() =>
      useLinkController({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await flush();
    });
    expect(install).not.toHaveBeenCalled();
    expect(result.current.status).toBe('ready');
  });

  it('reports a missing client without calling native', async () => {
    const seen: string[] = [];
    const getConfiguration = jest.fn(async () => ready);
    const { result } = renderHook(() => {
      const link = useLinkController({ getConfiguration });
      seen.push(link.status);
      return link;
    });
    expect(seen).toEqual(['error']);
    expect(seen).not.toContain('idle');
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      code: 'Failed',
      message:
        'useLinkController requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Link is not ready.',
    });
    expect(getConfiguration).not.toHaveBeenCalled();
    expect(native.initLinkController).not.toHaveBeenCalled();
  });

  it('reports configuration and init failures', async () => {
    const stripe = client('pk_link_error');
    const thrown = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('Link configuration failed.');
        },
      })
    );
    await act(async () => {
      await flush();
    });
    expect(thrown.result.current.status).toBe('error');
    expect(thrown.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'Link configuration failed.',
    });
    await expect(
      thrown.result.current.confirmSetupIntent('seti')
    ).rejects.toMatchObject({
      message: 'Link is not ready.',
    });

    const wrapped = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await act(async () => {
      await flush();
    });
    expect(wrapped.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });

    native.initLinkController.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Activity is not available.' },
    });
    const nativeError = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await flush();
    });
    expect(nativeError.result.current.status).toBe('error');
    expect(nativeError.result.current.error).toMatchObject({
      message: 'Activity is not available.',
    });
  });

  it('drops a configuration that resolves after unmount', async () => {
    const stripe = client('pk_unmount_config');
    let resolveConfiguration: (
      value: LinkControllerConfiguration
    ) => void = () => undefined;
    const { unmount } = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolveConfiguration = resolve;
          }),
      })
    );
    unmount();
    await act(async () => {
      resolveConfiguration(ready);
      await flush();
    });
    expect(native.initLinkController).not.toHaveBeenCalled();
  });

  it('destroys a controller that finishes loading after unmount', async () => {
    const stripe = client('pk_unmount_init');
    const original = linkModule.createLinkController;
    const created: LinkController[] = [];
    jest
      .spyOn(linkModule, 'createLinkController')
      .mockImplementation(async (stripeClient, configuration) => {
        const controller = await original(stripeClient, configuration);
        created.push(controller);
        return controller;
      });
    let resolveInit: (value: unknown) => void = () => undefined;
    native.initLinkController.mockReturnValue(
      new Promise((resolve) => {
        resolveInit = resolve;
      })
    );
    const { unmount } = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    unmount();
    await act(async () => {
      resolveInit({});
      await flush();
    });
    expect(created).toHaveLength(1);
    await expect(created[0]?.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'This Link controller was destroyed.',
      }),
    });
    expect(native.presentLinkController).not.toHaveBeenCalled();
  });

  it('destroys the controller on unmount and when the client changes', async () => {
    const stripe = client('pk_live');
    const original = linkModule.createLinkController;
    const created: LinkController[] = [];
    jest
      .spyOn(linkModule, 'createLinkController')
      .mockImplementation(async (stripeClient, configuration) => {
        const controller = await original(stripeClient, configuration);
        created.push(controller);
        return controller;
      });
    const { unmount, rerender } = renderHook(
      (props: { stripe: StripeClient }) =>
        useLinkController({
          client: props.stripe,
          getConfiguration: async () => ready,
        }),
      { initialProps: { stripe } }
    );
    await act(async () => {
      await flush();
    });
    expect(created).toHaveLength(1);

    const next = client('pk_next');
    rerender({ stripe: next });
    await act(async () => {
      await flush();
    });
    expect(install).not.toHaveBeenCalled();
    expect(created).toHaveLength(2);
    await expect(created[0]?.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'This Link controller was destroyed.',
      }),
    });

    unmount();
    await expect(created[1]?.confirmSetupIntent('seti_gone')).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'This Link controller was destroyed.',
      }),
    });
    expect(native.presentLinkController).not.toHaveBeenCalled();
    expect(native.confirmLinkControllerSetupIntent).not.toHaveBeenCalled();
  });

  it('ignores a configuration failure after unmount', async () => {
    const stripe = client('pk_unmount_throw');
    let rejectConfiguration: (error: unknown) => void = () => undefined;
    const { unmount } = renderHook(() =>
      useLinkController({
        client: stripe,
        getConfiguration: () =>
          new Promise((_, reject) => {
            rejectConfiguration = reject;
          }),
      })
    );
    unmount();
    await act(async () => {
      rejectConfiguration(new Error('late failure'));
      await flush();
    });
    expect(native.initLinkController).not.toHaveBeenCalled();
  });

  it('does not load again when only the configuration function changes', async () => {
    const stripe = client('pk_stable');
    const { rerender } = renderHook(
      (props: { label: string }) =>
        useLinkController({
          client: stripe,
          getConfiguration: async () => ({
            merchantDisplayName: props.label,
          }),
        }),
      { initialProps: { label: 'Example Ltd.' } }
    );
    await act(async () => {
      await flush();
    });
    rerender({ label: 'Next Ltd.' });
    await act(async () => {
      await flush();
    });
    expect(native.initLinkController).toHaveBeenCalledTimes(1);
    expect(native.initLinkController).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
      },
      resolveClientArgs(stripe)
    );
  });

  it('records every render across ready and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      nativeClient: unknown;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { stripe: StripeClient }) => {
        const link = useLinkController({
          client: props.stripe,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: link.status,
          stripe: props.stripe,
          nativeClient:
            native.initLinkController.mock.calls[
              native.initLinkController.mock.calls.length - 1
            ]?.[1],
        });
        return link;
      },
      { initialProps: { stripe } }
    );
    await act(async () => {
      await flush();
    });
    expect(result.current.status).toBe('ready');
    const present = result.current.present;
    const beforeSwap = frames.length;
    rerender({ stripe: next });
    expect(frames[beforeSwap]?.status).not.toBe('ready');
    await act(async () => {
      await flush();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.present).toBe(present);
    for (const frame of frames) {
      if (frame.status !== 'ready') {
        continue;
      }
      expect(frame.nativeClient).toEqual(resolveClientArgs(frame.stripe));
    }
  });

  it('stays loading when a client returns before the other create settles', async () => {
    const stripeA = client('pk_epoch_a');
    const stripeB = client('pk_epoch_b');
    let resolveFirst: (value: unknown) => void = () => undefined;
    let resolveSecond: (value: unknown) => void = () => undefined;
    let resolveThird: (value: unknown) => void = () => undefined;
    let initCalls = 0;
    native.initLinkController.mockImplementation(
      () =>
        new Promise((resolve) => {
          initCalls += 1;
          if (initCalls === 1) {
            resolveFirst = resolve;
          } else if (initCalls === 2) {
            resolveSecond = resolve;
          } else {
            resolveThird = resolve;
          }
        })
    );
    const { result, rerender } = renderHook(
      (props: { stripe: StripeClient }) =>
        useLinkController({
          client: props.stripe,
          getConfiguration: async () => ready,
        }),
      { initialProps: { stripe: stripeA } }
    );
    await act(async () => {
      await flush();
    });
    expect(initCalls).toBe(1);
    await act(async () => {
      resolveFirst({});
      await flush();
    });
    expect(result.current.status).toBe('ready');

    rerender({ stripe: stripeB });
    await act(async () => {
      await flush();
    });
    expect(initCalls).toBe(2);
    expect(result.current.status).toBe('loading');

    rerender({ stripe: stripeA });
    expect(result.current.status).toBe('loading');
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Link is not ready.',
    });
    await act(async () => {
      await flush();
    });
    expect(initCalls).toBe(3);
    expect(result.current.status).toBe('loading');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Link is not ready.',
    });

    await act(async () => {
      resolveThird({});
      await flush();
    });
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
        paymentMethod,
      });
    });

    await act(async () => {
      resolveSecond({});
      await flush();
    });
    expect(result.current.status).toBe('ready');
  });
});
