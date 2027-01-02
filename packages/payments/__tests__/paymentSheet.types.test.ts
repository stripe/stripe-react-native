import type { PaymentSheet } from '@stripe/stripe-react-native';
import type { CreatePaymentSheetOptions, IntentConfiguration } from '../src';

const paymentIntent: CreatePaymentSheetOptions = {
  paymentIntentClientSecret: 'pi_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
};

const setupIntent: CreatePaymentSheetOptions = {
  setupIntentClientSecret: 'seti_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
};

const paymentMethodIntent: IntentConfiguration = {
  mode: {
    type: 'payment',
    amount: 1099,
    currencyCode: 'USD',
    captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
  },
  confirmWith: 'paymentMethod',
  onConfirm: async () => ({ clientSecret: 'pi_123_secret_456' }),
};

const confirmationTokenIntent: IntentConfiguration = {
  mode: {
    type: 'payment',
    amount: 1099,
    currencyCode: 'USD',
    captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
  },
  confirmWith: 'confirmationToken',
  onConfirm: async () => ({ clientSecret: 'pi_123_secret_456' }),
};

const deferred: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  intent: paymentMethodIntent,
};

const tokenDeferred: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  intent: confirmationTokenIntent,
};

// @ts-expect-error two intent sources are not allowed
const twoSources: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  paymentIntentClientSecret: 'pi_123_secret_456',
  setupIntentClientSecret: 'seti_123_secret_456',
};

// @ts-expect-error one intent source is required
const noSource: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
};

// @ts-expect-error onConfirm is required
const missingOnConfirm: IntentConfiguration = {
  mode: {
    type: 'payment',
    amount: 1099,
    currencyCode: 'USD',
    captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
  },
};

const withCustomFlow: CreatePaymentSheetOptions = {
  paymentIntentClientSecret: 'pi_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
  // @ts-expect-error customFlow is not part of this API
  customFlow: true,
};

describe('Payment Sheet types', () => {
  it('accepts the three sources and confirmWith', () => {
    expect(paymentIntent.paymentIntentClientSecret).toBe('pi_123_secret_456');
    expect(setupIntent.setupIntentClientSecret).toBe('seti_123_secret_456');
    expect(deferred.intent?.confirmWith).toBe('paymentMethod');
    expect(tokenDeferred.intent?.confirmWith).toBe('confirmationToken');
    expect(twoSources.merchantDisplayName).toBe('Example Ltd.');
    expect(noSource.merchantDisplayName).toBe('Example Ltd.');
    expect(missingOnConfirm.mode.type).toBe('payment');
    expect(withCustomFlow.merchantDisplayName).toBe('Example Ltd.');
  });
});
