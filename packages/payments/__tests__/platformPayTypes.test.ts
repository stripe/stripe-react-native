import type { StripeClient } from '@stripe/react-native-core';
import {
  createPlatformPay,
  createPlatformPayPaymentMethod,
  PlatformPay,
  useCreatePlatformPayPaymentMethod,
  usePlatformPay,
  type CreatePlatformPayOptions,
  type PlatformPayPaymentMethod,
} from '../src';

type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

const params: PlatformPay.PaymentMethodParams = {
  applePay: {
    cartItems: [
      {
        label: 'Example, Inc.',
        amount: '0.00',
        paymentType: PlatformPay.PaymentType.Immediate as const,
      },
    ],
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
  googlePay: {
    testEnv: true,
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
};

const checks: [
  MutuallyAssignable<
    typeof createPlatformPayPaymentMethod,
    (
      client: StripeClient,
      next: PlatformPay.PaymentMethodParams
    ) => Promise<PlatformPayPaymentMethod>
  >,
  MutuallyAssignable<
    ReturnType<typeof useCreatePlatformPayPaymentMethod>['status'],
    'idle' | 'loading' | 'error'
  >,
  MutuallyAssignable<
    typeof createPlatformPay,
    (
      client: StripeClient,
      options: CreatePlatformPayOptions
    ) => Promise<import('../src').PlatformPayController>
  >,
  MutuallyAssignable<
    ReturnType<typeof usePlatformPay>['status'],
    'idle' | 'loading' | 'ready' | 'presenting' | 'error'
  >,
] = [true, true, true, true];

describe('Platform Pay types', () => {
  it('exports PaymentMethodParams for createPlatformPayPaymentMethod', () => {
    expect(params.applePay?.currencyCode).toBe('USD');
    expect(checks).toEqual([true, true, true, true]);
  });
});
