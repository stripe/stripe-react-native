import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import type { Result as PaymentMethod } from './types/paymentMethod';
import type { PaymentMethodParams, ShippingContact } from './types/platformPay';

const MISSING_CLIENT = 'A StripeClient is required.';
const MISSING_PAYMENT_METHOD = 'Missing PaymentMethod';

export type PlatformPayPaymentMethod = {
  paymentMethod: PaymentMethod;
  shippingContact?: ShippingContact;
};

function readNativeError(result: unknown): unknown {
  if (typeof result !== 'object' || result == null) {
    return null;
  }
  if (!('error' in result)) {
    return null;
  }
  const error = (result as { error?: unknown }).error;
  if (error == null) {
    return null;
  }
  return error;
}

function readPaymentMethod(result: unknown): PaymentMethod | null {
  if (
    typeof result !== 'object' ||
    result == null ||
    !('paymentMethod' in result)
  ) {
    return null;
  }
  const paymentMethod = (result as { paymentMethod?: unknown }).paymentMethod;
  if (typeof paymentMethod !== 'object' || paymentMethod == null) {
    return null;
  }
  const id = (paymentMethod as { id?: unknown }).id;
  if (typeof id !== 'string' || id.length === 0) {
    return null;
  }
  return paymentMethod as PaymentMethod;
}

function readShippingContact(result: unknown): ShippingContact | undefined {
  if (
    typeof result !== 'object' ||
    result == null ||
    !('shippingContact' in result)
  ) {
    return undefined;
  }
  const shippingContact = (result as { shippingContact?: unknown })
    .shippingContact;
  if (typeof shippingContact !== 'object' || shippingContact == null) {
    return undefined;
  }
  return shippingContact as ShippingContact;
}

/**
 * Presents Apple Pay or Google Pay and returns a PaymentMethod without
 * confirming a PaymentIntent or SetupIntent.
 *
 * Pass the installed client. The native Platform Pay methods do not take a
 * per-call client yet, so this call runs on the installed client: mount a root
 * `StripeClientProvider` or call `installStripeClient` first. The call does not
 * install that client. A cancel throws `CanceledError`. A second call while a
 * wallet sheet is open throws `FailedError` and leaves the first call alone.
 *
 * @param client Stripe client instance.
 * @param params Apple Pay / Google Pay sheet config.
 * @returns The created PaymentMethod, and the shipping contact when it was collected.
 * @throws {StripeError} If the customer cancels or the PaymentMethod can't be created.
 * @example
 * ```ts
 * try {
 *   const { paymentMethod, shippingContact } =
 *     await createPlatformPayPaymentMethod(client, {
 *       applePay: {
 *         cartItems: [
 *           {
 *             label: 'Example, Inc.',
 *             amount: '0.00',
 *             paymentType: PlatformPay.PaymentType.Immediate,
 *           },
 *         ],
 *         merchantCountryCode: 'US',
 *         currencyCode: 'USD',
 *       },
 *       googlePay: {
 *         testEnv: true,
 *         amount: 0,
 *         currencyCode: 'USD',
 *         merchantName: 'Example, Inc.',
 *         merchantCountryCode: 'US',
 *       },
 *     });
 *   await sendToServer(paymentMethod.id, shippingContact);
 * } catch (error) {
 *   if (error instanceof CanceledError) {
 *     return;
 *   }
 *   showError(error);
 * }
 * ```
 */
export async function createPlatformPayPaymentMethod(
  client: StripeClient,
  params: PaymentMethodParams
): Promise<PlatformPayPaymentMethod> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  try {
    const sdk =
      TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
        'StripePayments'
      );
    const result = await sdk.createPlatformPayPaymentMethod(params, false);
    const nativeError = readNativeError(result);
    if (nativeError != null) {
      throw stripeErrorFromNative({ error: nativeError });
    }
    const paymentMethod = readPaymentMethod(result);
    if (paymentMethod == null) {
      throw new FailedError(MISSING_PAYMENT_METHOD);
    }
    const shippingContact = readShippingContact(result);
    if (shippingContact != null) {
      return { paymentMethod, shippingContact };
    }
    return { paymentMethod };
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}
