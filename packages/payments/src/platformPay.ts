import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  StripeError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  confirmPayment,
  confirmSetupIntent,
  retrievePaymentIntent,
  retrieveSetupIntent,
} from './headless';
import * as PaymentIntent from './types/paymentIntent';
import * as SetupIntent from './types/setupIntent';
import {
  beginPlatformPaySession,
  destroyPlatformPaySession,
  endPlatformPaySession,
  nativePlatformPayParams,
} from './platformPayEvents';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import type { Result as PaymentMethod } from './types/paymentMethod';
import type { PaymentMethodParams, ShippingContact } from './types/platformPay';
import type {
  CreatePlatformPayOptions,
  PlatformPayController,
  PlatformPayLifecycle,
  PlatformPayResult,
  PresentPlatformPayOptions,
} from './types/platformPayApi';

const MISSING_CLIENT = 'A StripeClient is required.';
const MISSING_PAYMENT_METHOD = 'Missing PaymentMethod';
const MISSING_INTENT = 'Platform Pay requires an intent.';
const MISSING_HANDLER = 'Platform Pay intent requires onConfirm.';
const CONFIRM_WITH =
  'Platform Pay does not accept confirmWith. onConfirm receives a payment method.';
const MISSING_WALLET = 'Platform Pay requires applePay or googlePay.';
const MISSING_APPLE_PAY = 'You must provide the `applePay` parameter.';
const MISSING_GOOGLE_PAY = 'You must provide the `googlePay` parameter.';
const DESTROYED = 'This Platform Pay has been destroyed.';
const ALREADY_PRESENTING = 'A Platform Pay present is already in progress.';

function nativeSdk(): NativeStripePaymentsSpec {
  return TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
    'StripePayments'
  );
}

function handlersFromApplePay(
  applePay:
    | PaymentMethodParams['applePay']
    | CreatePlatformPayOptions['applePay']
) {
  return {
    onShippingContactSelected: applePay?.onShippingContactSelected,
    onShippingMethodSelected: applePay?.onShippingMethodSelected,
    onCouponCodeEntered:
      applePay != null && 'onCouponCodeEntered' in applePay
        ? applePay.onCouponCodeEntered
        : undefined,
    setOrderTracking:
      applePay != null && 'setOrderTracking' in applePay
        ? applePay.setOrderTracking
        : undefined,
  };
}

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
 * Runs on the client passed in. The call does not install that client. A
 * cancel throws `CanceledError`. A second call while a wallet sheet is open
 * throws `FailedError` and leaves the first call alone. Shipping and coupon
 * callbacks live on `applePay` and return the sheet update.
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
  const handlers = handlersFromApplePay(params.applePay);
  beginPlatformPaySession(handlers);
  try {
    const result = await nativeSdk().createPlatformPayPaymentMethod(
      nativePlatformPayParams(
        params.applePay as Record<string, unknown> | undefined,
        params.googlePay as Record<string, unknown> | undefined,
        handlers
      ),
      false,
      resolveClientArgs(client)
    );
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
  } finally {
    endPlatformPaySession();
  }
}

function resultFromNative(result: unknown): PlatformPayResult {
  const nativeError = readNativeError(result);
  if (nativeError == null) {
    return { status: 'completed' };
  }
  const error = stripeErrorFromNative({ error: nativeError });
  if (error.code === 'Canceled') {
    return { status: 'canceled' };
  }
  return {
    status: 'failed',
    error:
      error instanceof StripeError ? error : new FailedError(error.message),
  };
}

function failureResult(caught: unknown): PlatformPayResult {
  const error = stripeErrorFromNative(caught);
  if (error.code === 'Canceled') {
    return { status: 'canceled' };
  }
  if (error instanceof StripeError) {
    return { status: 'failed', error };
  }
  return { status: 'failed', error: new FailedError(error.message) };
}

function mergeRecord(
  base: Record<string, unknown> | undefined,
  patch: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (patch == null) {
    return base;
  }
  if (base == null) {
    return patch;
  }
  return { ...base, ...patch };
}

function assertCreateOptions(options: CreatePlatformPayOptions): void {
  if (options.intent == null) {
    throw new FailedError(MISSING_INTENT);
  }
  if (typeof options.intent.onConfirm !== 'function') {
    throw new FailedError(MISSING_HANDLER);
  }
  if (
    'confirmWith' in options.intent &&
    (options.intent as { confirmWith?: unknown }).confirmWith != null
  ) {
    throw new FailedError(CONFIRM_WITH);
  }
  if (options.applePay == null && options.googlePay == null) {
    throw new FailedError(MISSING_WALLET);
  }
}

/**
 * Creates a Platform Pay controller. The wallet sheet runs on the client you
 * pass. Creating a controller does not install the client. `present` resolves
 * `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`.
 *
 * On iOS the Apple Pay sheet stays open until the payment is confirmed.
 * `onConfirm` is asked for a client secret while the sheet is open. On Android
 * Google Pay returns a PaymentMethod, then `onConfirm` runs, then the intent
 * is retrieved and confirmed on the same client if it is not already complete.
 * Shipping callbacks live on `applePay`. Coupon callbacks live on
 * `createPlatformPayPaymentMethod`.
 *
 * @param client Stripe client instance.
 * @param options Intent, Apple Pay, and Google Pay configuration.
 */
export async function createPlatformPay(
  client: StripeClient,
  options: CreatePlatformPayOptions
): Promise<PlatformPayController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  assertCreateOptions(options);
  let status: PlatformPayLifecycle = 'ready';
  let presenting = false;

  const handlers = {
    ...handlersFromApplePay(options.applePay),
    onConfirm: options.intent.onConfirm,
  };

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  async function presentIos(
    presentOptions?: PresentPlatformPayOptions
  ): Promise<PlatformPayResult> {
    const applePay = mergeRecord(
      options.applePay as Record<string, unknown> | undefined,
      presentOptions?.applePay as Record<string, unknown> | undefined
    );
    if (applePay == null) {
      return { status: 'failed', error: new FailedError(MISSING_APPLE_PAY) };
    }
    beginPlatformPaySession(handlers);
    try {
      const result = await nativeSdk().presentPlatformPay(
        {
          ...nativePlatformPayParams(applePay, undefined, handlers),
          isPaymentIntent: options.intent.mode.type === 'payment',
        },
        resolveClientArgs(client)
      );
      return resultFromNative(result);
    } finally {
      endPlatformPaySession();
    }
  }

  async function presentAndroid(
    presentOptions?: PresentPlatformPayOptions
  ): Promise<PlatformPayResult> {
    const googlePay = {
      ...(mergeRecord(
        options.googlePay as Record<string, unknown> | undefined,
        presentOptions?.googlePay as Record<string, unknown> | undefined
      ) ?? {}),
    };
    if (Object.keys(googlePay).length === 0) {
      return { status: 'failed', error: new FailedError(MISSING_GOOGLE_PAY) };
    }
    if (
      options.intent.mode.type === 'payment' &&
      'amount' in options.intent.mode
    ) {
      googlePay.amount = options.intent.mode.amount;
      if (options.intent.mode.currencyCode) {
        googlePay.currencyCode = options.intent.mode.currencyCode;
      }
    }
    const created = await createPlatformPayPaymentMethod(client, {
      googlePay: googlePay as PaymentMethodParams['googlePay'],
    });
    if ((status as PlatformPayLifecycle) === 'destroyed') {
      return { status: 'failed', error: new FailedError(DESTROYED) };
    }
    let secret: string;
    try {
      const answer = await options.intent.onConfirm({
        type: 'paymentMethod',
        paymentMethod: created.paymentMethod,
        shouldSavePaymentMethod: false,
      });
      if (
        answer == null ||
        !('clientSecret' in answer) ||
        typeof answer.clientSecret !== 'string' ||
        answer.clientSecret === ''
      ) {
        const error =
          answer != null && 'error' in answer ? answer.error : undefined;
        const message =
          typeof error?.localizedMessage === 'string' &&
          error.localizedMessage !== ''
            ? error.localizedMessage
            : typeof error?.message === 'string' && error.message !== ''
              ? error.message
              : 'The operation failed';
        return { status: 'failed', error: new FailedError(message) };
      }
      secret = answer.clientSecret;
    } catch (caught) {
      return failureResult(caught);
    }
    if ((status as PlatformPayLifecycle) === 'destroyed') {
      return { status: 'failed', error: new FailedError(DESTROYED) };
    }
    try {
      if (options.intent.mode.type === 'payment') {
        const intent = await retrievePaymentIntent(client, secret);
        if (
          intent.status === PaymentIntent.Status.Succeeded ||
          intent.status === PaymentIntent.Status.RequiresCapture
        ) {
          return { status: 'completed' };
        }
      } else {
        const intent = await retrieveSetupIntent(client, secret);
        if (intent.status === SetupIntent.Status.Succeeded) {
          return { status: 'completed' };
        }
      }
    } catch {
      // Retrieve failed; confirm as before.
    }
    const confirmParams = {
      paymentMethodType: 'Card' as const,
      paymentMethodData: { paymentMethodId: created.paymentMethod.id },
    };
    try {
      if (options.intent.mode.type === 'payment') {
        await confirmPayment(client, secret, confirmParams);
      } else {
        await confirmSetupIntent(client, secret, confirmParams);
      }
      return { status: 'completed' };
    } catch (caught) {
      return failureResult(caught);
    }
  }

  return {
    get status() {
      return status;
    },
    async isSupported() {
      requireLive();
      const googlePay = options.googlePay;
      const params =
        Platform.OS === 'android' && googlePay != null
          ? {
              googlePay: {
                testEnv: googlePay.testEnv,
                ...(typeof googlePay.existingPaymentMethodRequired === 'boolean'
                  ? {
                      existingPaymentMethodRequired:
                        googlePay.existingPaymentMethodRequired,
                    }
                  : {}),
              },
            }
          : {};
      return nativeSdk().isPlatformPaySupported(params);
    },
    async present(presentOptions?: PresentPlatformPayOptions) {
      if (status === 'destroyed') {
        return { status: 'failed', error: new FailedError(DESTROYED) };
      }
      if (presenting) {
        return { status: 'failed', error: new FailedError(ALREADY_PRESENTING) };
      }
      presenting = true;
      status = 'presenting';
      try {
        if (Platform.OS === 'ios') {
          return await presentIos(presentOptions);
        }
        return await presentAndroid(presentOptions);
      } catch (caught) {
        return failureResult(caught);
      } finally {
        presenting = false;
        if ((status as PlatformPayLifecycle) !== 'destroyed') {
          status = 'ready';
        }
      }
    },
    async dismiss() {
      requireLive();
      if (!presenting || Platform.OS !== 'ios') {
        return;
      }
      await nativeSdk().dismissPlatformPay();
    },
    async openSetup() {
      requireLive();
      if (Platform.OS !== 'ios') {
        return;
      }
      await nativeSdk().openApplePaySetup();
    },
    async destroy() {
      if (status === 'destroyed') {
        return;
      }
      status = 'destroyed';
      if (presenting && Platform.OS === 'ios') {
        destroyPlatformPaySession();
        await nativeSdk()
          .dismissPlatformPay()
          .catch(() => undefined);
      }
    },
  };
}
