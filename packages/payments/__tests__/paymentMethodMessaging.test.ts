import {
  FailedError,
  StripeError,
  createStripeClient,
  installStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { createPaymentMethodMessaging } from '../src';
import type { CreatePaymentMethodMessagingOptions } from '../src';
import { messagingBinding } from '../src/paymentMethodMessaging';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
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

describe('createPaymentMethodMessaging', () => {
  beforeEach(() => {
    install.mockReset();
    install.mockResolvedValue(undefined);
  });

  it('creates a controller without installing a client', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);

    expect(install).not.toHaveBeenCalled();
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();
    expect(messagingBinding(controller)?.options).toEqual(ready);
    expect(messagingBinding(controller)?.client).toEqual({
      publishableKey: 'pk_test_messaging',
    });
    const types = ready.paymentMethodTypes ?? [];
    types.push('not_a_real_type');
    expect(messagingBinding(controller)?.options.paymentMethodTypes).toEqual([
      'klarna',
      'affirm',
    ]);
    types.pop();

    await controller.destroy();
  });

  it.each([null, undefined])(
    'throws a StripeError for a %s client',
    async (missing) => {
      let caught: unknown;
      try {
        await createPaymentMethodMessaging(
          missing as unknown as StripeClient,
          ready
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(StripeError);
      expect(caught).toBeInstanceOf(FailedError);
      expect(caught).not.toBeInstanceOf(TypeError);
      expect(caught).toMatchObject({
        code: 'Failed',
        message: 'A StripeClient is required.',
      });
    }
  );

  it('creates a controller for a non-integer amount without setting error', async () => {
    const controller = await createPaymentMethodMessaging(client(), {
      amount: 10.5,
      currency: 'usd',
    });

    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();

    await controller.destroy();
  });

  it('stores updated options and returns to loading', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);

    await controller.update({
      amount: 2000,
      currency: 'eur',
      locale: 'fr',
      country: 'FR',
      paymentMethodTypes: ['klarna'],
    });

    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();
    expect(messagingBinding(controller)?.options).toEqual({
      amount: 2000,
      currency: 'eur',
      locale: 'fr',
      country: 'FR',
      paymentMethodTypes: ['klarna'],
    });

    await controller.destroy();
  });

  it('returns to loading when update uses the same options', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const binding = messagingBinding(controller);
    const generation = binding?.generation ?? -1;
    binding?.applyNativeResult({ status: 'loaded' }, generation);
    expect(controller.status).toBe('loaded');

    await controller.update(ready);

    expect(controller.status).toBe('loading');
    expect(binding?.generation).toBe(generation + 1);
    expect(binding?.options).toEqual(ready);

    await controller.destroy();
  });

  it('ignores a native result from an earlier generation', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    const binding = messagingBinding(controller);
    const firstGeneration = binding?.generation ?? -1;

    await controller.update({ amount: 700, currency: 'gbp' });
    expect(controller.status).toBe('loading');

    binding?.applyNativeResult({ status: 'loaded' }, firstGeneration);
    expect(controller.status).toBe('loading');
    expect(controller.error).toBeNull();

    binding?.applyNativeResult(
      { status: 'loaded' },
      messagingBinding(controller)?.generation ?? -1
    );
    expect(controller.status).toBe('loaded');

    await controller.destroy();
  });

  it('marks the controller destroyed', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);

    await controller.destroy();
    expect(controller.status).toBe('destroyed');
    expect(controller.error).toBeNull();

    await controller.destroy();
    expect(controller.status).toBe('destroyed');
    expect(controller.error).toBeNull();
  });

  it('rejects update after destroy', async () => {
    const controller = await createPaymentMethodMessaging(client(), ready);
    await controller.destroy();

    await expect(controller.update(ready)).rejects.toBeInstanceOf(StripeError);
    await expect(controller.update(ready)).rejects.toMatchObject({
      code: 'Failed',
      message: 'This payment method messaging controller was destroyed.',
    });
    expect(controller.status).toBe('destroyed');
    expect(controller.error).toBeNull();
  });
});
