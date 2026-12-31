import React from 'react';
import { Text } from 'react-native';
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  installStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PaymentMethodMessagingElement,
  usePaymentMethodMessaging,
} from '../src';
import type {
  CreatePaymentMethodMessagingOptions,
  PaymentMethodMessagingController,
  UsePaymentMethodMessagingResult,
} from '../src';
import * as paymentMethodMessaging from '../src/paymentMethodMessaging';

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

const ready: CreatePaymentMethodMessagingOptions = {
  amount: 5000,
  currency: 'usd',
  locale: 'en',
  country: 'US',
  paymentMethodTypes: ['klarna', 'affirm'],
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_messaging' });
}

function node(view: ReturnType<typeof render>): { props: Record<string, any> } {
  return view.UNSAFE_getByType('PaymentMethodMessagingElementView' as never);
}

function emit(
  view: ReturnType<typeof render>,
  result: Record<string, unknown> | undefined
) {
  act(() => {
    fireEvent(node(view) as never, 'configureResult', {
      nativeEvent: { result },
    });
  });
}

describe('usePaymentMethodMessaging', () => {
  const stripe = client();
  const latest = { current: null as UsePaymentMethodMessagingResult | null };

  function Host({
    enabled = true,
    useClient = stripe,
    getConfiguration,
  }: {
    enabled?: boolean;
    useClient?: StripeClient | null;
    getConfiguration: () => Promise<CreatePaymentMethodMessagingOptions>;
  }) {
    const messaging = usePaymentMethodMessaging({
      client: useClient ?? undefined,
      enabled,
      getConfiguration,
    });
    latest.current = messaging;
    if (messaging.controller == null) {
      return <Text>{messaging.status}</Text>;
    }
    return (
      <PaymentMethodMessagingElement element={messaging} testID="messaging" />
    );
  }

  beforeEach(() => {
    install.mockReset();
    install.mockResolvedValue(undefined);
    contextClient.mockReset();
    contextClient.mockReturnValue(null);
    latest.current = null;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates a controller without installing a client and follows native results', async () => {
    const getConfiguration = jest.fn(async () => ready);
    const view = render(<Host getConfiguration={getConfiguration} />);

    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject(ready);
    });
    expect(install).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(latest.current?.status).toBe('loading');
    expect(latest.current?.controller).not.toBeNull();

    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    expect(latest.current?.error).toBeNull();

    emit(view, { status: 'no_content' });
    await waitFor(() => expect(latest.current?.status).toBe('no_content'));

    emit(view, { status: 'failed', message: 'currency is required' });
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error).toBeInstanceOf(FailedError);
    expect(latest.current?.error?.message).toBe('currency is required');
  });

  it('reloads by updating the current controller with a new configuration', async () => {
    const configurations = [ready, { amount: 2500, currency: 'eur' }];
    let index = 0;
    const getConfiguration = jest.fn(async () => {
      const next = configurations[Math.min(index, configurations.length - 1)]!;
      index += 1;
      return next;
    });
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject(ready);
    });
    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    const nativeView = node(view);
    const controller = latest.current?.controller;

    let pending!: Promise<void>;
    act(() => {
      pending = latest.current!.reload();
    });
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject({
        amount: 2500,
        currency: 'eur',
      });
    });
    await pending;
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    expect(latest.current?.controller).toBe(controller);
    expect(node(view)).toBe(nativeView);
    expect(latest.current?.status).toBe('loading');

    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));

    const first = latest.current;
    view.rerender(<Host getConfiguration={getConfiguration} />);
    expect(latest.current).toBe(first);
  });

  it('loads again on reload() after a native failure', async () => {
    const getConfiguration = jest.fn(async () => ready);
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject(ready);
    });
    const failed = node(view).props.configuration;
    emit(view, { status: 'failed', message: 'network' });
    await waitFor(() => expect(latest.current?.status).toBe('error'));

    await act(async () => {
      await latest.current!.reload();
    });
    expect(latest.current?.status).toBe('loading');
    expect(node(view).props.configuration).toMatchObject(ready);
    expect(node(view).props.configuration).not.toEqual(failed);

    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    expect(latest.current?.error).toBeNull();
  });

  it('reports a rejection that is not an Error as a FailedError on create and on reload', async () => {
    const getConfiguration = jest
      .fn<Promise<CreatePaymentMethodMessagingOptions>, []>()
      .mockRejectedValueOnce('create')
      .mockResolvedValueOnce(ready)
      .mockRejectedValueOnce('reload');
    render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error).toBeInstanceOf(FailedError);

    let pending!: Promise<void>;
    act(() => {
      pending = latest.current!.reload();
    });
    await waitFor(() => expect(latest.current?.controller).not.toBeNull());
    await pending;
    expect(latest.current?.error).toBeNull();

    await act(async () => {
      await latest.current!.reload();
    });
    expect(latest.current?.status).toBe('error');
    expect(latest.current?.error).toBeInstanceOf(FailedError);
  });

  it('stays idle while disabled and does not load a configuration', async () => {
    const getConfiguration = jest.fn(async () => ready);
    const view = render(
      <Host enabled={false} getConfiguration={getConfiguration} />
    );

    expect(view.getByText('idle')).toBeTruthy();
    expect(latest.current?.status).toBe('idle');
    expect(latest.current?.error).toBeNull();
    expect(latest.current?.controller).toBeNull();
    await act(async () => {
      await Promise.resolve();
    });
    expect(getConfiguration).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
    await expect(latest.current?.reload()).rejects.toMatchObject({
      message: 'Payment method messaging is disabled.',
    });

    view.rerender(<Host enabled getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject(ready);
    });
    expect(install).not.toHaveBeenCalled();
  });

  it('records loading without a stale error or controller across enable and a client swap', async () => {
    const renders: Array<{
      status: string;
      error: Error | null;
      controller: PaymentMethodMessagingController | null;
    }> = [];
    const getConfiguration = jest.fn(async () => ready);
    const firstClient = client();
    const secondClient = createStripeClient({
      publishableKey: 'pk_test_messaging_other',
    });
    const { result, rerender } = renderHook(
      ({
        enabled,
        useClient,
      }: {
        enabled: boolean;
        useClient: StripeClient;
      }) => {
        const messaging = usePaymentMethodMessaging({
          client: useClient,
          enabled,
          getConfiguration,
        });
        renders.push({
          status: messaging.status,
          error: messaging.error,
          controller: messaging.controller,
        });
        return messaging;
      },
      { initialProps: { enabled: true, useClient: firstClient } }
    );

    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(renders.some((entry) => entry.status === 'loading')).toBe(true);
    const readyController = result.current.controller;

    rerender({ enabled: false, useClient: firstClient });
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();

    const afterDisable = renders.length;
    rerender({ enabled: true, useClient: firstClient });
    const enableRenders = renders.slice(afterDisable);
    expect(enableRenders[0]).toEqual({
      status: 'loading',
      error: null,
      controller: null,
    });
    expect(enableRenders.some((entry) => entry.status === 'error')).toBe(false);
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    const enabledController = result.current.controller;
    expect(enabledController).not.toBe(readyController);

    const afterEnable = renders.length;
    rerender({ enabled: true, useClient: secondClient });
    const swapRenders = renders.slice(afterEnable);
    expect(swapRenders[0]).toEqual({
      status: 'loading',
      error: null,
      controller: null,
    });
    expect(
      swapRenders.some((entry) => entry.controller === enabledController)
    ).toBe(false);
    await waitFor(() => {
      expect(result.current.controller).not.toBeNull();
      expect(result.current.controller).not.toBe(enabledController);
    });
  });

  it('reports a missing client and a rejected configuration', async () => {
    const missing = jest.fn(async () => ready);
    const view = render(<Host useClient={null} getConfiguration={missing} />);
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error).toBeInstanceOf(FailedError);
    expect(latest.current?.error?.message).toBe(
      'usePaymentMethodMessaging requires a StripeClient. Pass { client } or mount StripeClientProvider.'
    );
    expect(missing).not.toHaveBeenCalled();
    expect(view.queryByTestId('messaging')).toBeNull();
    expect(install).not.toHaveBeenCalled();

    const getConfiguration = jest.fn(async () => {
      throw new Error('config failed');
    });
    view.rerender(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error?.message).toBe('config failed');
  });

  it('loads the provider client without installing it', async () => {
    const providerClient = client();
    contextClient.mockReturnValue(providerClient);
    const getConfiguration = jest.fn(async () => ready);
    const { result, unmount } = renderHook(() =>
      usePaymentMethodMessaging({ getConfiguration })
    );

    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(install).not.toHaveBeenCalled();
    unmount();
  });

  it('destroys the controller on unmount and discards a stale load', async () => {
    let resolveFirst: (
      options: CreatePaymentMethodMessagingOptions
    ) => void = () => undefined;
    const getConfiguration = jest.fn(
      () =>
        new Promise<CreatePaymentMethodMessagingOptions>((resolve) => {
          resolveFirst = resolve;
        })
    );
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const view = render(<Host getConfiguration={getConfiguration} />);
    view.unmount();
    await act(async () => {
      resolveFirst(ready);
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(create).toHaveBeenCalled());
    const stale = await create.mock.results[0]?.value;
    expect(stale.status).toBe('destroyed');

    const first = jest.fn(async () => ready);
    const next = render(<Host getConfiguration={first} />);
    await waitFor(() => expect(latest.current?.controller).not.toBeNull());
    const live = latest.current?.controller;
    next.unmount();
    await waitFor(() => expect(live?.status).toBe('destroyed'));
  });

  it('re-creates the controller when the client changes', async () => {
    const getConfiguration = jest.fn(async () => ready);
    const firstClient = client();
    const secondClient = createStripeClient({
      publishableKey: 'pk_test_messaging_other',
    });
    const view = render(
      <Host useClient={firstClient} getConfiguration={getConfiguration} />
    );
    await waitFor(() => expect(latest.current?.controller).not.toBeNull());
    const first = latest.current?.controller;

    view.rerender(
      <Host useClient={secondClient} getConfiguration={getConfiguration} />
    );
    await waitFor(() => {
      expect(latest.current?.controller).not.toBeNull();
      expect(latest.current?.controller).not.toBe(first);
    });
    expect(first?.status).toBe('destroyed');
    expect(latest.current?.controller).not.toBeNull();
    expect(install).not.toHaveBeenCalled();
  });

  it('does not keep a reload error after the client changes', async () => {
    let failReload = false;
    const getConfiguration = jest.fn(async () => {
      if (failReload) {
        throw new Error('reload failed');
      }
      return ready;
    });
    const firstClient = client();
    const secondClient = createStripeClient({
      publishableKey: 'pk_test_messaging_other',
    });
    const view = render(
      <Host useClient={firstClient} getConfiguration={getConfiguration} />
    );
    await waitFor(() => expect(latest.current?.controller).not.toBeNull());
    const first = latest.current?.controller;

    failReload = true;
    await act(async () => {
      await latest.current!.reload();
    });
    expect(latest.current?.status).toBe('error');
    expect(latest.current?.error?.message).toBe('reload failed');
    expect(latest.current?.controller).toBe(first);

    failReload = false;
    view.rerender(
      <Host useClient={secondClient} getConfiguration={getConfiguration} />
    );
    expect(latest.current?.status).not.toBe('error');
    await waitFor(() => {
      expect(latest.current?.controller).not.toBeNull();
      expect(latest.current?.controller).not.toBe(first);
    });
    expect(latest.current?.error).toBeNull();
    expect(latest.current?.status).not.toBe('error');
  });

  it('applies the later reload when an earlier getConfiguration finishes last', async () => {
    const pending: Array<{
      resolve: (options: CreatePaymentMethodMessagingOptions) => void;
      reject: (error: Error) => void;
    }> = [];
    let hold = false;
    const getConfiguration = jest.fn(() => {
      if (!hold) {
        return Promise.resolve(ready);
      }
      return new Promise<CreatePaymentMethodMessagingOptions>(
        (resolve, reject) => {
          pending.push({ resolve, reject });
        }
      );
    });
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject(ready);
    });
    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    hold = true;

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = latest.current!.reload();
      second = latest.current!.reload();
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      pending[1]!.resolve({ amount: 2500, currency: 'eur' });
      await second;
    });
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject({
        amount: 2500,
        currency: 'eur',
      });
    });

    await act(async () => {
      pending[0]!.resolve({ amount: 100, currency: 'gbp' });
      await first;
    });
    expect(node(view).props.configuration).toMatchObject({
      amount: 2500,
      currency: 'eur',
    });
    expect(latest.current?.status).toBe('loading');

    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    pending.length = 0;

    act(() => {
      first = latest.current!.reload();
      second = latest.current!.reload();
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      pending[1]!.resolve({ amount: 3000, currency: 'usd' });
      await second;
    });
    await waitFor(() => {
      expect(node(view).props.configuration).toMatchObject({
        amount: 3000,
        currency: 'usd',
      });
    });
    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));

    await act(async () => {
      pending[0]!.reject(new Error('stale reload failed'));
      await first;
    });
    expect(latest.current?.status).toBe('loaded');
    expect(latest.current?.error).toBeNull();
    expect(node(view).props.configuration).toMatchObject({
      amount: 3000,
      currency: 'usd',
    });
  });

  it('renders nothing when a hook result has no controller', () => {
    const result: UsePaymentMethodMessagingResult = {
      status: 'loading',
      error: null,
      reload: async () => undefined,
      controller: null,
    };
    expect(
      render(<PaymentMethodMessagingElement element={result} />).toJSON()
    ).toBeNull();
  });
});
