import type { StripeErrorPayload } from '@stripe/react-native-core';
import type {
  PaymentIntent as PaymentsPaymentIntent,
  SetupIntent as PaymentsSetupIntent,
} from '@stripe/react-native-payments';
import type {
  CustomerSheetResult,
  LinkController,
  PaymentIntent,
  SetupIntent,
  StripeError,
} from './types';

type NativePaymentsModule =
  typeof import('@stripe/react-native-payments').NativeStripePaymentsModule;

type NativeCustomerSheetResult = Awaited<
  ReturnType<NativePaymentsModule['presentCustomerSheet']>
>;

type LinkNativeParams = Parameters<
  NativePaymentsModule['initLinkController']
>[0];

export function toPublicStripeError<Code extends string>(
  error: StripeErrorPayload<string>
): StripeError<Code> {
  return error as unknown as StripeError<Code>;
}

export function toPublicPaymentIntent(
  intent: PaymentsPaymentIntent.Result
): PaymentIntent.Result {
  return intent as unknown as PaymentIntent.Result;
}

export function toPublicSetupIntent(
  intent: PaymentsSetupIntent.Result
): SetupIntent.Result {
  return intent as unknown as SetupIntent.Result;
}

export function toPublicCustomerSheetResult(
  result: NativeCustomerSheetResult
): CustomerSheetResult {
  return result as unknown as CustomerSheetResult;
}

export function toLinkControllerNativeParams(
  params: LinkController.Configuration
): LinkNativeParams {
  const billing = params.billingDetailsCollectionConfiguration;
  const attach = billing?.attachDefaultsToPaymentMethod;
  if (billing == null || attach == null || typeof attach === 'boolean') {
    return params as unknown as LinkNativeParams;
  }
  return {
    ...params,
    billingDetailsCollectionConfiguration: {
      ...billing,
      attachDefaultsToPaymentMethod: attach.valueOf(),
    },
  } as unknown as LinkNativeParams;
}
