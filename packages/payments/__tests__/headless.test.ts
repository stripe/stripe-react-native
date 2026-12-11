import { TurboModuleRegistry } from 'react-native';
import {
  CanceledError,
  FailedError,
  StripeError,
  StripeWebUnsupportedError,
  TimeoutError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PaymentIntent,
  SetupIntent,
  confirmPayment,
  confirmSetupIntent,
  createPaymentMethod,
  createTokenForCVCUpdate,
  handleNextAction,
  handleNextActionForSetup,
  retrievePaymentIntent,
  retrieveSetupIntent,
} from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  confirmPayment: jest.fn(),
  confirmSetupIntent: jest.fn(),
  handleNextAction: jest.fn(),
  handleNextActionForSetup: jest.fn(),
  retrievePaymentIntent: jest.fn(),
  retrieveSetupIntent: jest.fn(),
  createPaymentMethod: jest.fn(),
  createTokenForCVCUpdate: jest.fn(),
};

const paymentIntent = { id: 'pi_123', status: 'Succeeded' };
const setupIntent = { id: 'seti_123', status: 'Succeeded' };
const paymentMethod = { id: 'pm_123' };
const cardParams = {
  paymentMethodType: 'Card' as const,
  paymentMethodData: { billingDetails: { email: 'jane@example.com' } },
};
const confirmOptions = { setupFutureUsage: 'OnSession' as const };
const declined = {
  code: 'Failed',
  message: 'Card declined',
  localizedMessage: 'Your card was declined',
  declineCode: 'do_not_honor',
  stripeErrorCode: 'card_declined',
  type: 'card_error',
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  Object.values(native).forEach((method) => method.mockReset());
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

describe('headless payment calls', () => {
  const cases = [
    {
      name: 'confirmPayment',
      run: (stripe: StripeClient) =>
        confirmPayment(stripe, 'pi_secret', cardParams, confirmOptions),
      omit: (stripe: StripeClient) => confirmPayment(stripe, 'pi_secret'),
      method: native.confirmPayment,
      fullArgs: (stripe: StripeClient) => [
        'pi_secret',
        cardParams,
        confirmOptions,
        resolveClientArgs(stripe),
      ],
      omitArgs: (stripe: StripeClient) => [
        'pi_secret',
        null,
        {},
        resolveClientArgs(stripe),
      ],
      success: { paymentIntent },
      payload: paymentIntent,
      missing: 'Missing PaymentIntent',
    },
    {
      name: 'confirmSetupIntent',
      run: (stripe: StripeClient) =>
        confirmSetupIntent(stripe, 'seti_secret', cardParams, confirmOptions),
      omit: (stripe: StripeClient) =>
        confirmSetupIntent(stripe, 'seti_secret', cardParams),
      method: native.confirmSetupIntent,
      fullArgs: (stripe: StripeClient) => [
        'seti_secret',
        cardParams,
        confirmOptions,
        resolveClientArgs(stripe),
      ],
      omitArgs: (stripe: StripeClient) => [
        'seti_secret',
        cardParams,
        {},
        resolveClientArgs(stripe),
      ],
      success: { setupIntent },
      payload: setupIntent,
      missing: 'Missing SetupIntent',
    },
    {
      name: 'handleNextAction',
      run: (stripe: StripeClient) =>
        handleNextAction(stripe, 'pi_secret', 'myapp://stripe-redirect'),
      omit: (stripe: StripeClient) => handleNextAction(stripe, 'pi_secret'),
      method: native.handleNextAction,
      fullArgs: (stripe: StripeClient) => [
        'pi_secret',
        'myapp://stripe-redirect',
        resolveClientArgs(stripe),
      ],
      omitArgs: (stripe: StripeClient) => [
        'pi_secret',
        null,
        resolveClientArgs(stripe),
      ],
      success: { paymentIntent },
      payload: paymentIntent,
      missing: 'Missing PaymentIntent',
    },
    {
      name: 'handleNextActionForSetup',
      run: (stripe: StripeClient) =>
        handleNextActionForSetup(
          stripe,
          'seti_secret',
          'myapp://stripe-redirect'
        ),
      omit: (stripe: StripeClient) =>
        handleNextActionForSetup(stripe, 'seti_secret'),
      method: native.handleNextActionForSetup,
      fullArgs: (stripe: StripeClient) => [
        'seti_secret',
        'myapp://stripe-redirect',
        resolveClientArgs(stripe),
      ],
      omitArgs: (stripe: StripeClient) => [
        'seti_secret',
        null,
        resolveClientArgs(stripe),
      ],
      success: { setupIntent },
      payload: setupIntent,
      missing: 'Missing SetupIntent',
    },
    {
      name: 'retrievePaymentIntent',
      run: (stripe: StripeClient) => retrievePaymentIntent(stripe, 'pi_secret'),
      method: native.retrievePaymentIntent,
      fullArgs: (stripe: StripeClient) => [
        'pi_secret',
        resolveClientArgs(stripe),
      ],
      success: { paymentIntent },
      payload: paymentIntent,
      missing: 'Missing PaymentIntent',
    },
    {
      name: 'retrieveSetupIntent',
      run: (stripe: StripeClient) => retrieveSetupIntent(stripe, 'seti_secret'),
      method: native.retrieveSetupIntent,
      fullArgs: (stripe: StripeClient) => [
        'seti_secret',
        resolveClientArgs(stripe),
      ],
      success: { setupIntent },
      payload: setupIntent,
      missing: 'Missing SetupIntent',
    },
    {
      name: 'createPaymentMethod',
      run: (stripe: StripeClient) =>
        createPaymentMethod(stripe, cardParams, confirmOptions),
      omit: (stripe: StripeClient) => createPaymentMethod(stripe, cardParams),
      method: native.createPaymentMethod,
      fullArgs: (stripe: StripeClient) => [
        cardParams,
        confirmOptions,
        resolveClientArgs(stripe),
      ],
      omitArgs: (stripe: StripeClient) => [
        cardParams,
        {},
        resolveClientArgs(stripe),
      ],
      success: { paymentMethod },
      payload: paymentMethod,
      missing: 'Missing PaymentMethod',
    },
    {
      name: 'createTokenForCVCUpdate',
      run: (stripe: StripeClient) => createTokenForCVCUpdate(stripe, '123'),
      method: native.createTokenForCVCUpdate,
      fullArgs: (stripe: StripeClient) => ['123', resolveClientArgs(stripe)],
      success: { tokenId: 'tok_cvc' },
      payload: 'tok_cvc',
      missing: 'Missing CVC update token',
    },
  ] as const;

  it.each(cases)(
    '$name returns the native payload and passes the call client',
    async (entry) => {
      entry.method.mockResolvedValue(entry.success);
      const stripe = client(`pk_${entry.name}`);
      await expect(entry.run(stripe)).resolves.toBe(entry.payload);
      expect(entry.method).toHaveBeenCalledWith(...entry.fullArgs(stripe));
      expect(TurboModuleRegistry.getEnforcing).toHaveBeenCalledWith(
        'StripePayments'
      );
    }
  );

  it.each(cases.filter((entry) => 'omit' in entry && entry.omit))(
    '$name sends empty options when they are omitted',
    async (entry) => {
      if (!('omit' in entry) || !entry.omit || !('omitArgs' in entry)) {
        throw new Error('missing omit case');
      }
      entry.method.mockResolvedValue(entry.success);
      const stripe = client(`pk_omit_${entry.name}`);
      await expect(entry.omit(stripe)).resolves.toBe(entry.payload);
      expect(entry.method).toHaveBeenCalledWith(...entry.omitArgs(stripe));
    }
  );

  it.each(cases)(
    '$name throws the native error instead of returning it',
    async (entry) => {
      entry.method.mockResolvedValue({ ...entry.success, error: declined });
      const error = await entry
        .run(client(`pk_err_${entry.name}`))
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(FailedError);
      expect(error).toMatchObject({
        message: 'Card declined',
        localizedMessage: 'Your card was declined',
        declineCode: 'do_not_honor',
        stripeErrorCode: 'card_declined',
        type: 'card_error',
      });
    }
  );

  it.each(cases)(
    '$name throws a StripeError when the client is null',
    async (entry) => {
      const missing = null as unknown as StripeClient;
      const error = await entry.run(missing).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(StripeError);
      expect(error).not.toBeInstanceOf(TypeError);
      expect(error).toMatchObject({
        code: 'Failed',
        message: 'A StripeClient is required.',
      });
      expect(entry.method).not.toHaveBeenCalled();
      expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
    }
  );

  it.each(cases)('$name throws when the payload is missing', async (entry) => {
    entry.method.mockResolvedValue({});
    const error = await entry
      .run(client(`pk_missing_${entry.name}`))
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(FailedError);
    expect((error as FailedError).code).toBe('Failed');
    expect((error as FailedError).message).toBe(entry.missing);
  });

  it('maps a rejected native call to StripeError', async () => {
    native.confirmPayment.mockRejectedValue({
      code: 'Timeout',
      message: 'The payment has timed out.',
    });
    const error = await confirmPayment(client('pk_timeout'), 'pi_secret').catch(
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(TimeoutError);
    expect((error as TimeoutError).message).toBe('The payment has timed out.');
  });

  it('maps a canceled native envelope to CanceledError', async () => {
    native.handleNextAction.mockResolvedValue({
      error: { code: 'Canceled', message: 'The user canceled authentication.' },
    });
    const error = await handleNextAction(
      client('pk_cancel'),
      'pi_secret'
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CanceledError);
    expect((error as CanceledError).message).toBe(
      'The user canceled authentication.'
    );
  });

  it('throws when native returns null', async () => {
    native.retrievePaymentIntent.mockResolvedValue(null);
    await expect(
      retrievePaymentIntent(client('pk_null'), 'pi_secret')
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing PaymentIntent',
    });
  });

  it('throws when the CVC token id is empty', async () => {
    native.createTokenForCVCUpdate.mockResolvedValue({ tokenId: '' });
    await expect(
      createTokenForCVCUpdate(client('pk_empty_cvc'), '123')
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Missing CVC update token',
    });
  });

  it('leaves a web rejection untouched and does not call native', async () => {
    const webError = new StripeWebUnsupportedError('createStripeClient');
    jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(() => {
      throw webError;
    });
    await expect(
      confirmSetupIntent(client('pk_web'), 'seti_secret', cardParams)
    ).rejects.toBe(webError);
    expect(native.confirmSetupIntent).not.toHaveBeenCalled();
    expect(TurboModuleRegistry.getEnforcing).toHaveBeenCalledWith(
      'StripePayments'
    );
  });

  it('omits an empty stripeAccountId from the native client map', async () => {
    native.retrievePaymentIntent.mockResolvedValue({ paymentIntent });
    const stripe = createStripeClient({
      publishableKey: 'pk_empty_account',
      stripeAccountId: '',
    });
    await expect(retrievePaymentIntent(stripe, 'pi_secret')).resolves.toBe(
      paymentIntent
    );
    expect(native.retrievePaymentIntent).toHaveBeenCalledWith('pi_secret', {
      publishableKey: 'pk_empty_account',
    });
  });

  it('keeps the intent status values', () => {
    expect(PaymentIntent.Status.Succeeded).toBe('Succeeded');
    expect(PaymentIntent.Status.RequiresAction).toBe('RequiresAction');
    expect(PaymentIntent.Status.RequiresCapture).toBe('RequiresCapture');
    expect(SetupIntent.Status.RequiresPaymentMethod).toBe(
      'RequiresPaymentMethod'
    );
    expect(SetupIntent.Status.Unknown).toBe('Unknown');
  });
});
