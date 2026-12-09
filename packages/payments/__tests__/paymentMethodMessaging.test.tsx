import React from 'react';
import { LayoutAnimation, Text } from 'react-native';
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  CanceledError,
  FailedError,
  StripeError,
  TimeoutError,
  UnknownError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PaymentMethodMessagingElement,
  PaymentMethodMessagingElementStyle,
  createPaymentMethodMessaging,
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
  fireEvent(node(view) as never, 'configureResult', {
    nativeEvent: { result },
  });
}

beforeEach(() => {
  install.mockReset();
  install.mockResolvedValue(undefined);
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('createPaymentMethodMessaging', () => {
  it('creates a controller without installing a client', async () => {
    const stripe = client();
    const controller = await createPaymentMethodMessaging(stripe, ready);
    expect(install).not.toHaveBeenCalled();
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();
    const binding = paymentMethodMessaging.messagingBinding(controller);
    expect(binding?.options).toEqual(ready);
    const types = ready.paymentMethodTypes ?? [];
    types.push('not_a_real_type');
    expect(binding?.options.paymentMethodTypes).toEqual(['klarna', 'affirm']);
    await controller.destroy();
    await controller.destroy();
    expect(controller.status).toBe('destroyed');
    await expect(controller.update(ready)).rejects.toMatchObject({
      message: 'This payment method messaging controller was destroyed.',
    });
  });

  it('fails a non-integer amount without installing a client', async () => {
    const controller = await createPaymentMethodMessaging(client(), {
      amount: 10.5,
      currency: 'usd',
    });
    expect(install).not.toHaveBeenCalled();
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'amount must be an integer',
      code: 'Failed',
    });
    await controller.update({ amount: 20.2, currency: 'usd' });
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'amount must be an integer',
      code: 'Failed',
    });
    await controller.destroy();
  });

  it('applies loaded, no_content, loading, and failed native results', async () => {
    const controller = await createPaymentMethodMessaging(client(), {
      amount: 1000,
      currency: 'usd',
    });
    const binding = paymentMethodMessaging.messagingBinding(controller);
    const listener = jest.fn();
    const unsubscribe = binding?.subscribe(listener);
    binding?.applyNativeResult({ status: 'loaded' });
    expect(controller.status).toBe('loaded');
    expect(controller.error).toBeNull();
    binding?.applyNativeResult({ status: 'no_content' });
    expect(controller.status).toBe('no_content');
    binding?.applyNativeResult({
      status: 'failed',
      message: 'currency is required',
      code: 'InvalidConfiguration',
    });
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'currency is required',
      code: 'Failed',
    });
    binding?.applyNativeResult({ status: 'failed' });
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error?.message).toBe(
      'Failed to configure payment method messaging element'
    );
    expect(controller.error?.code).toBe('Failed');
    binding?.applyNativeResult({
      status: 'failed',
      message: 'The shopper dismissed messaging',
      code: 'Canceled',
    });
    expect(controller.error).toBeInstanceOf(CanceledError);
    binding?.applyNativeResult({
      status: 'failed',
      message: 'Messaging timed out',
      code: 'Timeout',
    });
    expect(controller.error).toBeInstanceOf(TimeoutError);
    binding?.applyNativeResult({
      status: 'failed',
      message: 'Messaging failed for an unknown reason',
      code: 'Unknown',
    });
    expect(controller.error).toBeInstanceOf(UnknownError);
    expect(controller.error?.stripeErrorCode).toBeUndefined();
    binding?.applyNativeResult({
      status: 'failed',
      message: 'blank code',
      code: 'Failed',
      stripeErrorCode: '',
    });
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'blank code',
      code: 'Failed',
    });
    expect(
      (controller.error as { stripeErrorCode?: string }).stripeErrorCode
    ).toBeUndefined();
    binding?.applyNativeResult({ status: 'loading' });
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();
    await controller.update({
      amount: 2000,
      currency: 'eur',
      locale: 'fr',
      country: 'FR',
      paymentMethodTypes: ['klarna'],
    });
    expect(controller.status).toBe('loading');
    expect(binding?.options).toEqual({
      amount: 2000,
      currency: 'eur',
      locale: 'fr',
      country: 'FR',
      paymentMethodTypes: ['klarna'],
    });
    unsubscribe?.();
    const calls = listener.mock.calls.length;
    binding?.applyNativeResult({ status: 'loaded' });
    expect(listener).toHaveBeenCalledTimes(calls);
    await controller.destroy();
    binding?.applyNativeResult({ status: 'loaded' });
    expect(controller.status).toBe('destroyed');
    expect(controller.error).toBeNull();
  });

  it('returns null when the element has no controller', () => {
    expect(paymentMethodMessaging.messagingBinding(null)).toBeNull();
    expect(
      paymentMethodMessaging.messagingBinding({
        controller: null,
        reload: async () => undefined,
      })
    ).toBeNull();
    const unregistered: PaymentMethodMessagingController = {
      status: 'loading',
      error: null,
      update: async () => undefined,
      destroy: async () => undefined,
    };
    expect(
      paymentMethodMessaging.messagingBinding({
        controller: unregistered,
        reload: async () => undefined,
      })
    ).toBeNull();
    const fake: PaymentMethodMessagingController = {
      status: 'loading',
      error: null,
      update: async () => undefined,
      destroy: async () => undefined,
    };
    expect(paymentMethodMessaging.messagingBinding(fake)).toBeNull();
  });

  it('throws a StripeError for a null client', async () => {
    let caught: unknown;
    try {
      await createPaymentMethodMessaging(
        null as unknown as StripeClient,
        ready
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StripeError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect(caught).toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
  });
});

describe('PaymentMethodMessagingElement with a created controller', () => {
  it('sends a differing controller client to the native element', async () => {
    const provider = createStripeClient({ publishableKey: 'pk_provider_msg' });
    const controllerClient = createStripeClient({
      publishableKey: 'pk_controller_msg',
      stripeAccountId: 'acct_msg',
    });
    contextClient.mockReturnValue(provider);
    const controller = await createPaymentMethodMessaging(
      controllerClient,
      ready
    );
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    expect(node(view).props.client).toEqual(
      resolveClientArgs(controllerClient)
    );
    expect(node(view).props.client).not.toEqual(resolveClientArgs(provider));
  });

  it('maps a native client_mismatch into the controller error', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    emit(view, {
      status: 'failed',
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'PaymentMethodMessagingElement client mismatch',
    });
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'PaymentMethodMessagingElement client mismatch',
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
    });
  });

  it('moves the hook to error when configure fails with client_mismatch', async () => {
    const stripe = createStripeClient({
      publishableKey: 'pk_mismatch_hook',
    });
    const { result } = renderHook(() =>
      usePaymentMethodMessaging({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    const view = render(
      <PaymentMethodMessagingElement element={result.current} />
    );
    emit(view, {
      status: 'failed',
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'PaymentMethodMessagingElement client mismatch',
    });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBeInstanceOf(StripeError);
    expect(result.current.error).toMatchObject({
      stripeErrorCode: 'client_mismatch',
    });
    expect(result.current.controller?.error).toBeInstanceOf(StripeError);
    expect(result.current.controller?.error).toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
    });
  });

  it('sends the created controller configuration to the native view', async () => {
    const controller = await createPaymentMethodMessaging(client(), {
      amount: 5000,
      currency: 'usd',
      locale: 'en',
      country: 'US',
      paymentMethodTypes: ['klarna', 'affirm'],
    });
    const view = render(
      <PaymentMethodMessagingElement
        element={controller}
        appearance={{ style: PaymentMethodMessagingElementStyle.Dark }}
        testID="direct"
      />
    );
    expect(node(view).props.configuration).toEqual({
      amount: 5000,
      currency: 'usd',
      locale: 'en',
      country: 'US',
      paymentMethodTypes: ['klarna', 'affirm'],
    });
    expect(node(view).props.appearance).toEqual({ style: 'dark' });
    expect(node(view).props.testID).toBe('direct');

    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');

    await act(async () => {
      await controller.update({ amount: 700, currency: 'gbp', country: 'GB' });
    });
    expect(node(view).props.configuration).toEqual({
      amount: 700,
      currency: 'gbp',
      country: 'GB',
    });
    expect(controller.status).toBe('loading');

    await act(async () => {
      await controller.destroy();
    });
    expect(view.toJSON()).toBeNull();
  });
});

describe('usePaymentMethodMessaging', () => {
  const stripe = client();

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
    if (messaging.status === 'no_content' || messaging.status === 'idle') {
      return <Text>hidden</Text>;
    }
    return (
      <PaymentMethodMessagingElement
        element={messaging}
        appearance={{
          style: PaymentMethodMessagingElementStyle.Automatic,
          textColor: '#111111',
        }}
        testID="messaging"
      />
    );
  }

  const latest = { current: null as UsePaymentMethodMessagingResult | null };

  it('reports loaded, no_content, error, and reload', async () => {
    const configureNext = jest
      .spyOn(LayoutAnimation, 'configureNext')
      .mockImplementation(() => undefined);
    const configurations = [
      ready,
      {
        amount: 2500,
        currency: 'eur',
        locale: 'fr',
        country: 'FR',
        paymentMethodTypes: ['klarna', 'not_a_real_type'],
      },
      { amount: 1000, currency: 'usd' },
    ];
    let index = 0;
    const getConfiguration = jest.fn(() =>
      Promise.resolve(
        configurations[Math.min(index++, configurations.length - 1)]!
      )
    );
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toEqual(ready);
    });
    const configuration = node(view).props.configuration;
    expect(node(view).props.appearance).toEqual({
      style: 'automatic',
      textColor: '#111111',
    });
    expect(latest.current?.status).toBe('loading');
    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
    expect(latest.current?.error).toBeNull();
    expect(node(view).props.configuration).toBe(configuration);

    fireEvent(node(view) as never, 'heightChanged', {
      nativeEvent: { height: 48 },
    });
    expect(configureNext).toHaveBeenCalledWith(
      LayoutAnimation.Presets.easeInEaseOut
    );
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    fireEvent(node(view) as never, 'heightChanged', {
      nativeEvent: { height: 48 },
    });
    expect(configureNext).toHaveBeenCalledTimes(1);
    fireEvent(node(view) as never, 'heightChanged', {
      nativeEvent: { height: 'tall' },
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    expect(node(view).props.configuration).toBe(configuration);
    fireEvent(node(view) as never, 'configureResult', { nativeEvent: {} });

    const pending = latest.current?.reload();
    await waitFor(() => {
      expect(node(view).props.configuration.amount).toBe(2500);
    });
    expect(latest.current?.status).toBe('loading');
    expect(node(view).props.configuration.paymentMethodTypes).toEqual([
      'klarna',
      'not_a_real_type',
    ]);
    emit(view, { status: 'no_content' });
    await pending;
    await waitFor(() => expect(latest.current?.status).toBe('no_content'));
    expect(view.getByText('hidden')).toBeTruthy();

    const again = latest.current?.reload();
    await waitFor(() =>
      expect(node(view).props.configuration.amount).toBe(1000)
    );
    emit(view, { status: 'failed', message: 'currency is required' });
    await again;
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error?.message).toBe('currency is required');
  });

  it('keeps the native view and its measured height across update()', async () => {
    const configureNext = jest
      .spyOn(LayoutAnimation, 'configureNext')
      .mockImplementation(() => undefined);
    const getConfiguration = jest.fn(async () => ready);
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => {
      expect(node(view).props.configuration).toEqual(ready);
    });
    fireEvent(node(view) as never, 'heightChanged', {
      nativeEvent: { height: 48 },
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(1);
    const nativeView = node(view);
    await act(async () => {
      await latest.current?.controller?.update({
        amount: 2500,
        currency: 'eur',
      });
    });
    await waitFor(() => {
      expect(node(view)).toBe(nativeView);
      expect(node(view).props.configuration).toEqual({
        amount: 2500,
        currency: 'eur',
      });
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(1);
    fireEvent(node(view) as never, 'heightChanged', {
      nativeEvent: { height: 72 },
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 72 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(2);
  });

  it('stays idle while disabled and then loads the provider client', async () => {
    const providerClient = client();
    contextClient.mockReturnValue(providerClient);
    const getConfiguration = jest.fn(async () => ready);
    const view = render(
      <Host
        enabled={false}
        useClient={null}
        getConfiguration={getConfiguration}
      />
    );
    expect(view.getByText('hidden')).toBeTruthy();
    expect(latest.current?.status).toBe('idle');
    expect(latest.current?.error).toBeNull();
    expect(latest.current?.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(latest.current?.reload()).rejects.toMatchObject({
      message: 'Payment method messaging is disabled.',
    });

    view.rerender(
      <Host enabled useClient={null} getConfiguration={getConfiguration} />
    );
    await waitFor(() => expect(latest.current?.controller).not.toBeNull());
    expect(install).not.toHaveBeenCalled();
    emit(view, { status: 'loaded' });
    await waitFor(() => expect(latest.current?.status).toBe('loaded'));
  });

  it('reports a missing client and a rejected configuration', async () => {
    const missing = jest.fn(async () => ready);
    const view = render(<Host useClient={null} getConfiguration={missing} />);
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error).toBeInstanceOf(FailedError);
    expect(latest.current?.error?.message).toBe(
      'usePaymentMethodMessaging requires a StripeClient. Pass { client } or mount StripeClientProvider.'
    );
    expect(view.queryByTestId('messaging')).toBeNull();

    const getConfiguration = jest.fn(async () => {
      throw 'boom';
    });
    view.rerender(<Host getConfiguration={getConfiguration} />);
    await waitFor(() =>
      expect(latest.current?.error).toMatchObject({
        message: 'The operation failed',
      })
    );

    getConfiguration.mockImplementation(async () => {
      throw new Error('config failed');
    });
    const pending = latest.current?.reload();
    await pending;
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error?.message).toBe('config failed');
  });

  it('destroys the controller on unmount and when a load is superseded', async () => {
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
    const seen = latest.current;
    const installCount = install.mock.calls.length;
    const createCount = create.mock.calls.length;
    view.unmount();
    await act(async () => {
      resolveFirst(ready);
      await Promise.resolve();
    });
    expect(latest.current).toBe(seen);
    expect(latest.current?.status).toBe(seen?.status);
    expect(latest.current?.error).toBe(seen?.error);
    expect(latest.current?.controller).toBe(seen?.controller);
    expect(install).toHaveBeenCalledTimes(installCount);
    expect(create).toHaveBeenCalledTimes(createCount);

    const { createPaymentMethodMessaging: actualCreate } = jest.requireActual(
      '../src/paymentMethodMessaging'
    ) as typeof import('../src/paymentMethodMessaging');
    let releaseCreate: () => void = () => undefined;
    create.mockImplementationOnce(async (c, options) => {
      await new Promise<void>((resolve) => {
        releaseCreate = resolve;
      });
      return actualCreate(c, options);
    });
    const slow = jest
      .fn<Promise<CreatePaymentMethodMessagingOptions>, []>()
      .mockResolvedValue(ready);
    const next = render(<Host getConfiguration={slow} />);
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    let pending: Promise<void> | undefined;
    await act(async () => {
      pending = latest.current?.reload();
      await Promise.resolve();
    });
    await act(async () => {
      releaseCreate();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(create.mock.calls.length).toBeGreaterThan(1));
    const stale = await create.mock.results[0]?.value;
    await waitFor(() => expect(stale.status).toBe('destroyed'));
    emit(next, { status: 'loaded' });
    await pending;
    expect(latest.current?.status).toBe('loaded');
    const live = latest.current?.controller;
    next.unmount();
    await waitFor(() => expect(live?.status).toBe('destroyed'));
  });

  it('ignores a configuration failure from a load that already ended', async () => {
    let rejectFirst: (error: Error) => void = () => undefined;
    const getConfiguration = jest
      .fn<Promise<CreatePaymentMethodMessagingOptions>, []>()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValue(ready);
    const view = render(<Host getConfiguration={getConfiguration} />);
    const pending = latest.current?.reload();
    await waitFor(() => expect(getConfiguration).toHaveBeenCalledTimes(2));
    await act(async () => {
      rejectFirst(new Error('stale'));
      await Promise.resolve();
    });
    await waitFor(() => expect(node(view).props.configuration).toEqual(ready));
    emit(view, { status: 'loaded' });
    await pending;
    expect(latest.current?.status).toBe('loaded');

    let rejectLate: (error: Error) => void = () => undefined;
    const late = jest.fn(
      () =>
        new Promise<CreatePaymentMethodMessagingOptions>((_, reject) => {
          rejectLate = reject;
        })
    );
    view.rerender(<Host getConfiguration={late} />);
    const lateReload = latest.current?.reload();
    await waitFor(() => expect(late).toHaveBeenCalled());
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const seen = latest.current;
    const installCount = install.mock.calls.length;
    const createCount = create.mock.calls.length;
    view.unmount();
    await act(async () => {
      rejectLate(new Error('after unmount'));
      await lateReload;
    });
    expect(latest.current).toBe(seen);
    expect(latest.current?.status).toBe(seen?.status);
    expect(latest.current?.error).toBe(seen?.error);
    expect(latest.current?.controller).toBe(seen?.controller);
    expect(install).toHaveBeenCalledTimes(installCount);
    expect(create).toHaveBeenCalledTimes(createCount);
  });

  it('shows a non-integer amount as an error and drops the view after destroy', async () => {
    const getConfiguration = jest.fn(async () => ({
      amount: 10.5,
      currency: 'usd',
    }));
    const view = render(<Host getConfiguration={getConfiguration} />);
    await waitFor(() => expect(latest.current?.status).toBe('error'));
    expect(latest.current?.error).toBeInstanceOf(StripeError);
    expect(latest.current?.error).toMatchObject({
      message: 'amount must be an integer',
      code: 'Failed',
    });
    expect(node(view).props.configuration).toEqual({
      amount: 10.5,
      currency: 'usd',
    });
    await act(async () => {
      await latest.current?.controller?.destroy();
    });
    expect(latest.current?.status).toBe('loading');
    expect(view.queryByTestId('messaging')).toBeNull();
    expect(
      render(
        <PaymentMethodMessagingElement
          element={{
            status: 'loading',
            error: null,
            update: async () => undefined,
            destroy: async () => undefined,
          }}
        />
      ).toJSON()
    ).toBeNull();
  });
});

describe('usePaymentMethodMessaging hook result', () => {
  it('uses the context client from renderHook', async () => {
    const stripe = client();
    contextClient.mockReturnValue(stripe);
    const getConfiguration = jest.fn(async () => ({
      amount: 100,
      currency: 'usd',
    }));
    const { result, unmount } = renderHook(() =>
      usePaymentMethodMessaging({ getConfiguration })
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(install).not.toHaveBeenCalled();
    unmount();
  });
});
