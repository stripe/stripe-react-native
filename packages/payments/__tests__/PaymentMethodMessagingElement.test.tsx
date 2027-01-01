import React from 'react';
import { LayoutAnimation } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import {
  FailedError,
  StripeError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PaymentMethodMessagingElement,
  createPaymentMethodMessaging,
} from '../src';
import type {
  CreatePaymentMethodMessagingOptions,
  PaymentMethodMessagingController,
  PaymentMethodMessagingElementProps,
} from '../src';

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

describe('PaymentMethodMessagingElement', () => {
  it('sends the controller options to native and applies a loaded result', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(
      <PaymentMethodMessagingElement
        element={controller}
        appearance={
          { style: 'dark' } as PaymentMethodMessagingElementProps['appearance']
        }
        testID="direct"
      />
    );

    expect(node(view).props.configuration).toMatchObject({
      ...ready,
      client: { publishableKey: 'pk_test_messaging' },
    });
    expect(node(view).props.appearance).toEqual({ style: 'dark' });
    expect(node(view).props.testID).toBe('direct');
    expect(node(view).props.client).toBeUndefined();

    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');
    expect(controller.error).toBeNull();

    emit(view, undefined);
    expect(controller.status).toBe('loaded');

    await act(async () => {
      await controller.destroy();
    });
  });

  it('fails if a native result does not change the controller', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);

    emit(view, { status: 'no_content' });
    expect(controller.status).toBe('no_content');
    expect(controller.error).toBeNull();

    emit(view, {
      status: 'failed',
      message: 'currency is required',
      code: 'InvalidConfiguration',
    });
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeInstanceOf(FailedError);
    expect(controller.error).toBeInstanceOf(StripeError);
    expect(controller.error).toMatchObject({
      message: 'currency is required',
      code: 'Failed',
      nativeErrorCode: 'InvalidConfiguration',
    });

    emit(view, {
      status: 'failed',
      message:
        'createPaymentMethodMessaging on Android can only use the installed Stripe client.',
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
    });
    expect(controller.error).toMatchObject({
      code: 'Failed',
      nativeErrorCode: 'Failed',
      stripeErrorCode: 'client_mismatch',
    });

    emit(view, {
      status: 'failed',
      message: 'Unable to load messaging',
    });
    expect(controller.error).toBeInstanceOf(FailedError);
    expect(controller.error).toMatchObject({
      message: 'Unable to load messaging',
      code: 'Failed',
    });
    expect(controller.error?.nativeErrorCode).toBeUndefined();

    emit(view, { status: 'failed' });
    expect(controller.error?.message).toBe(
      'Failed to configure payment method messaging element'
    );

    emit(view, { status: 'loading' });
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();

    await act(async () => {
      await controller.destroy();
    });
  });

  it('fails if update does not reach the mounted element', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');

    await act(async () => {
      await controller.update({ amount: 700, currency: 'gbp', country: 'GB' });
    });

    expect(node(view).props.configuration).toEqual({
      amount: 700,
      currency: 'gbp',
      country: 'GB',
      revision: 1,
      client: { publishableKey: 'pk_test_messaging' },
    });
    expect(controller.status).toBe('loading');

    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');
    expect(controller.error).toBeNull();

    await act(async () => {
      await controller.destroy();
    });
  });

  it('keeps the native view and its measured height across update()', async () => {
    const configureNext = jest
      .spyOn(LayoutAnimation, 'configureNext')
      .mockImplementation(() => undefined);
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    emit(view, { status: 'loaded' });

    act(() => {
      fireEvent(node(view) as never, 'heightChanged', {
        nativeEvent: { height: 48 },
      });
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(1);

    const nativeView = node(view);
    await act(async () => {
      await controller.update({
        amount: 2500,
        currency: 'eur',
      });
    });

    expect(node(view)).toBe(nativeView);
    expect(node(view).props.configuration).toMatchObject({
      amount: 2500,
      currency: 'eur',
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(1);
    expect(controller.status).toBe('loading');

    act(() => {
      fireEvent(node(view) as never, 'heightChanged', {
        nativeEvent: { height: 72 },
      });
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 72 },
      undefined,
    ]);
    expect(configureNext).toHaveBeenCalledTimes(2);

    await act(async () => {
      await controller.destroy();
    });
    configureNext.mockRestore();
  });

  it('asks native again when update uses the same options after a failure', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    emit(view, { status: 'failed', message: 'Unable to load messaging' });
    expect(controller.error).toBeInstanceOf(FailedError);
    const nativeView = node(view);
    const before = nativeView.props.configuration;

    await act(async () => {
      await controller.update(ready);
    });

    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();
    expect(node(view)).toBe(nativeView);
    expect(node(view).props.configuration).toMatchObject(ready);
    expect(node(view).props.configuration).not.toEqual(before);

    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');

    await act(async () => {
      await controller.destroy();
    });
  });

  it('asks native again when two updates before a render restore the options', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    emit(view, { status: 'loaded' });
    const before = node(view).props.configuration;

    await act(async () => {
      const first = controller.update({ amount: 700, currency: 'gbp' });
      const second = controller.update(ready);
      await Promise.all([first, second]);
    });

    expect(controller.status).toBe('loading');
    expect(node(view).props.configuration).toMatchObject(ready);
    expect(node(view).props.configuration).not.toEqual(before);

    await act(async () => {
      await controller.destroy();
    });
  });

  it('ignores a result delivered to the handler rendered before update', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    const previousOnConfigureResult = node(view).props.onConfigureResult;

    await act(async () => {
      await controller.update({ amount: 700, currency: 'gbp' });
    });
    act(() => {
      previousOnConfigureResult({
        nativeEvent: { result: { status: 'loaded' } },
      });
    });
    expect(controller.status).toBe('loading');

    emit(view, { status: 'loaded' });
    expect(controller.status).toBe('loaded');

    await act(async () => {
      await controller.destroy();
    });
  });

  it('fails if swapping controllers reuses the previous native session', async () => {
    const first = await createPaymentMethodMessaging(client(), ready);
    const second = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={first} />);
    emit(view, { status: 'loaded' });
    expect(first.status).toBe('loaded');

    act(() => {
      fireEvent(node(view) as never, 'heightChanged', {
        nativeEvent: { height: 48 },
      });
    });
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);

    const previous = node(view);
    const previousOnConfigureResult = previous.props.onConfigureResult;
    view.rerender(<PaymentMethodMessagingElement element={second} />);

    expect(second.status).toBe('loading');
    expect(second.error).toBeNull();
    expect(node(view).props.configuration).toMatchObject(ready);
    expect(node(view)).not.toBe(previous);
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      null,
      undefined,
    ]);

    act(() => {
      previousOnConfigureResult({
        nativeEvent: { result: { status: 'loaded' } },
      });
    });
    expect(second.status).toBe('loading');
    expect(second.error).toBeNull();

    emit(view, { status: 'loaded' });
    expect(second.status).toBe('loaded');
    expect(second.error).toBeNull();

    await act(async () => {
      await first.destroy();
      await second.destroy();
    });
  });

  it('unmounts the native view when the controller is destroyed', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);
    expect(view.toJSON()).not.toBeNull();

    await act(async () => {
      await controller.destroy();
    });

    expect(controller.status).toBe('destroyed');
    expect(view.toJSON()).toBeNull();
  });

  it('returns null for a controller that was not created here', () => {
    const fake: PaymentMethodMessagingController = {
      status: 'loading',
      error: null,
      update: async () => undefined,
      destroy: async () => undefined,
    };
    expect(
      render(<PaymentMethodMessagingElement element={fake} />).toJSON()
    ).toBeNull();
  });

  it('applies a measured height from the native view', async () => {
    const configureNext = jest
      .spyOn(LayoutAnimation, 'configureNext')
      .mockImplementation(() => undefined);
    const controller = await createPaymentMethodMessaging(client(), ready);
    const view = render(<PaymentMethodMessagingElement element={controller} />);

    act(() => {
      fireEvent(node(view) as never, 'heightChanged', {
        nativeEvent: { height: 48 },
      });
    });
    expect(configureNext).toHaveBeenCalledWith(
      LayoutAnimation.Presets.easeInEaseOut
    );
    expect(node(view).props.style).toEqual([
      { width: '100%' },
      { height: 48 },
      undefined,
    ]);

    act(() => {
      fireEvent(node(view) as never, 'heightChanged', {
        nativeEvent: { height: 48 },
      });
    });
    expect(configureNext).toHaveBeenCalledTimes(1);

    await act(async () => {
      await controller.destroy();
    });
    configureNext.mockRestore();
  });
});
