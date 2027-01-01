import { TurboModuleRegistry } from 'react-native';
import {
  CanceledError,
  FailedError,
  StripeError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createPlatformPayPaymentMethod, PlatformPay } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  createPlatformPayPaymentMethod: jest.fn(),
};

const paymentMethod = { id: 'pm_123' };
const shippingContact = {
  name: { givenName: 'Ada' },
  postalAddress: { postalCode: '94111' },
};
const apple = {
  cartItems: [
    {
      label: 'Example, Inc.',
      amount: '0.00',
      paymentType: PlatformPay.PaymentType.Immediate as const,
    },
  ],
  merchantCountryCode: 'US',
  currencyCode: 'USD',
};
const google = {
  testEnv: true,
  merchantCountryCode: 'US',
  currencyCode: 'USD',
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  native.createPlatformPayPaymentMethod.mockReset();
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

describe('createPlatformPayPaymentMethod', () => {
  it('returns the PaymentMethod and shipping contact and sends the client', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValue({
      paymentMethod,
      shippingContact,
    });
    const stripe = client('pk_payment_method_shipping');
    await expect(
      createPlatformPayPaymentMethod(stripe, {
        applePay: apple,
        googlePay: google,
      })
    ).resolves.toEqual({ paymentMethod, shippingContact });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      {
        fromPaymentsApi: true,
        applePay: {
          ...apple,
          hasShippingContactCallback: false,
          hasShippingMethodCallback: false,
          hasCouponCodeCallback: false,
          hasOrderTrackingCallback: false,
        },
        googlePay: google,
      },
      false,
      resolveClientArgs(stripe)
    );
    expect(native.createPlatformPayPaymentMethod.mock.calls[0]).toHaveLength(3);
  });

  it('returns the PaymentMethod without a shipping contact', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_payment_method_only'), {
        googlePay: google,
      })
    ).resolves.toEqual({ paymentMethod });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
      shippingContact: null,
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_payment_method_null_contact'), {
        googlePay: google,
      })
    ).resolves.toEqual({ paymentMethod });
  });

  it('throws the native error, including a shopper cancel', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValue({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    const error = await createPlatformPayPaymentMethod(
      client('pk_payment_method_canceled'),
      { googlePay: google }
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CanceledError);
    expect(error).toMatchObject({
      code: 'Canceled',
      message: 'The payment has been canceled',
    });

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        message: 'You must provide the `googlePay` parameter.',
      },
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_google_required'), {
        applePay: apple,
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'You must provide the `googlePay` parameter.',
    });
  });

  it('throws when the PaymentMethod is missing or the native call rejects', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce(null);
    await expect(
      createPlatformPayPaymentMethod(client('pk_missing_null'), {
        googlePay: google,
      })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({});
    await expect(
      createPlatformPayPaymentMethod(client('pk_missing_empty'), {
        googlePay: google,
      })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: {},
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_missing_id'), {
        googlePay: google,
      })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: 'pm_not_an_object',
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_missing_object'), {
        googlePay: google,
      })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
      error: null,
    });
    await expect(
      createPlatformPayPaymentMethod(client('pk_null_error'), {
        googlePay: google,
      })
    ).resolves.toEqual({ paymentMethod });
    native.createPlatformPayPaymentMethod.mockRejectedValueOnce(
      new Error('bridge')
    );
    await expect(
      createPlatformPayPaymentMethod(client('pk_rejected'), {
        googlePay: google,
      })
    ).rejects.toMatchObject({ code: 'Failed', message: 'bridge' });
  });

  it('throws a StripeError when the client is null', async () => {
    const missing = null as unknown as StripeClient;
    const error = await createPlatformPayPaymentMethod(missing, {
      googlePay: google,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StripeError);
    expect(error).toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
  });

  it('sends the publishable key and account of the client passed in', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValue({ paymentMethod });
    const stripe = createStripeClient({
      publishableKey: 'pk_payment_method_account',
      stripeAccountId: 'acct_payment_method',
    });
    await createPlatformPayPaymentMethod(stripe, { googlePay: google });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { fromPaymentsApi: true, googlePay: google },
      false,
      {
        publishableKey: 'pk_payment_method_account',
        stripeAccountId: 'acct_payment_method',
      }
    );
  });

  it('throws FailedError when native reports the wallet is already in progress', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Apple Pay is already in progress' },
    });
    const first = createPlatformPayPaymentMethod(
      client('pk_first_in_progress'),
      {
        googlePay: google,
      }
    );
    const secondError = await createPlatformPayPaymentMethod(
      client('pk_second_in_progress'),
      {
        googlePay: google,
      }
    ).catch((caught: unknown) => caught);
    expect(secondError).toBeInstanceOf(FailedError);
    expect((secondError as FailedError).message).toBe(
      'Apple Pay is already in progress'
    );
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledTimes(1);
    resolveFirst({ paymentMethod });
    await expect(first).resolves.toEqual({ paymentMethod });
  });
});
