import type { StripeClient } from '@stripe/react-native-core';
import {
  createCustomerSheet,
  useCustomerSheet,
  type CreateCustomerSheetOptions,
  type CustomerSheetController,
  type CustomerSheetResult,
  type PresentCustomerSheetOptions,
} from '../src';

type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

const checks: [
  MutuallyAssignable<
    typeof createCustomerSheet,
    (
      client: StripeClient,
      options: CreateCustomerSheetOptions
    ) => Promise<CustomerSheetController>
  >,
  MutuallyAssignable<
    Extract<CustomerSheetResult, { status: 'canceled' }>,
    { status: 'canceled' }
  >,
  MutuallyAssignable<
    PresentCustomerSheetOptions,
    {
      timeout?: number;
      iosPresentationStyle?:
        | 'fullscreen'
        | 'popover'
        | 'pageSheet'
        | 'formSheet'
        | 'automatic'
        | 'overFullScreen';
      iosAnimationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
    }
  >,
] = [true, true, true];

describe('Customer Sheet types', () => {
  it('exports the controller factory, result union, and present options', () => {
    expect(checks).toEqual([true, true, true]);
    expect(typeof useCustomerSheet).toBe('function');
  });

  it('rejects passing both legacy and Customer Session fields', () => {
    const bothPaths = {
      customerId: 'cus_123',
      customerEphemeralKeySecret: 'ek_123',
      intentConfiguration: { paymentMethodTypes: ['card'] },
    };
    // @ts-expect-error legacy and Customer Session fields cannot be passed together
    const options: CreateCustomerSheetOptions = bothPaths;
    expect(options.customerId).toBe('cus_123');
  });
});
