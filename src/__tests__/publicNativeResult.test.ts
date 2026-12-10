import type {
  PaymentIntent as PaymentsPaymentIntent,
  SetupIntent as PaymentsSetupIntent,
} from '@stripe/react-native-payments';
import {
  toLinkControllerNativeParams,
  toPublicCustomerSheetResult,
  toPublicPaymentIntent,
  toPublicSetupIntent,
  toPublicStripeError,
} from '../publicNativeResult';
import {
  CustomerSheetError,
  PaymentSheet,
  PaymentSheetError,
  type LinkController,
} from '../types';

describe('toPublicStripeError', () => {
  it('returns the native code and error details', () => {
    const error = toPublicStripeError<PaymentSheetError>({
      code: 'Canceled',
      message: 'The sheet was closed',
      localizedMessage: 'Closed',
      declineCode: 'generic_decline',
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    });

    expect(error.code).toBe(PaymentSheetError.Canceled);
    expect(error.message).toBe('The sheet was closed');
    expect(error.localizedMessage).toBe('Closed');
    expect(error.declineCode).toBe('generic_decline');
    expect(error.stripeErrorCode).toBe('card_declined');
    expect(error.type).toBe('card_error');
  });
});

describe('public intent results', () => {
  it('keeps a konbini next action on a payment intent', () => {
    const nextAction = {
      type: 'konbiniVoucher' as const,
      voucherURL: 'https://voucher.example/k',
    };
    const result = toPublicPaymentIntent({
      id: 'pi_123',
      nextAction,
    } as PaymentsPaymentIntent.Result);

    expect(result.id).toBe('pi_123');
    expect(result.nextAction).toEqual(nextAction);
  });

  it('keeps a konbini next action on a setup intent', () => {
    const nextAction = {
      type: 'konbiniVoucher' as const,
      voucherURL: 'https://voucher.example/s',
    };
    const result = toPublicSetupIntent({
      id: 'seti_123',
      nextAction,
    } as PaymentsSetupIntent.Result);

    expect(result.id).toBe('seti_123');
    expect(result.nextAction).toEqual(nextAction);
  });
});

describe('toPublicCustomerSheetResult', () => {
  it('keeps the error code and selected payment option', () => {
    const result = toPublicCustomerSheetResult({
      error: { code: 'Failed', message: 'nope' },
      paymentOption: { label: 'Visa', image: 'visa' },
    } as Parameters<typeof toPublicCustomerSheetResult>[0]);

    expect(result.error?.code).toBe(CustomerSheetError.Failed);
    expect(result.error?.message).toBe('nope');
    expect(result.paymentOption).toEqual({ label: 'Visa', image: 'visa' });
  });
});

describe('toLinkControllerNativeParams', () => {
  const billing = (
    attachDefaultsToPaymentMethod?: Boolean
  ): PaymentSheet.BillingDetailsCollectionConfiguration => ({
    name: PaymentSheet.CollectionMode.ALWAYS,
    attachDefaultsToPaymentMethod,
  });

  it('leaves a missing billing configuration unset', () => {
    const params: LinkController.Configuration = {
      merchantDisplayName: 'Shop',
    };

    expect(
      toLinkControllerNativeParams(params).billingDetailsCollectionConfiguration
    ).toBeUndefined();
  });

  it('leaves an omitted attach flag unset', () => {
    const params: LinkController.Configuration = {
      merchantDisplayName: 'Shop',
      billingDetailsCollectionConfiguration: billing(undefined),
    };

    expect(
      toLinkControllerNativeParams(params).billingDetailsCollectionConfiguration
        ?.attachDefaultsToPaymentMethod
    ).toBeUndefined();
    expect(
      toLinkControllerNativeParams(params).billingDetailsCollectionConfiguration
        ?.name
    ).toBe('always');
  });

  it('keeps a primitive attach flag', () => {
    const params: LinkController.Configuration = {
      merchantDisplayName: 'Shop',
      billingDetailsCollectionConfiguration: billing(true),
    };

    expect(
      toLinkControllerNativeParams(params).billingDetailsCollectionConfiguration
        ?.attachDefaultsToPaymentMethod
    ).toBe(true);
  });

  it('unboxes a Boolean object attach flag to false', () => {
    const params: LinkController.Configuration = {
      merchantDisplayName: 'Shop',
      billingDetailsCollectionConfiguration: billing(Object(false)),
    };
    const native = toLinkControllerNativeParams(params);

    expect(
      native.billingDetailsCollectionConfiguration
        ?.attachDefaultsToPaymentMethod
    ).toBe(false);
    expect(
      typeof native.billingDetailsCollectionConfiguration
        ?.attachDefaultsToPaymentMethod
    ).toBe('boolean');
    expect(native.billingDetailsCollectionConfiguration?.name).toBe('always');
  });
});
