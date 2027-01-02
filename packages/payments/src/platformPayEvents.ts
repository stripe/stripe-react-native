import { Platform, TurboModuleRegistry } from 'react-native';
import { FailedError } from '@stripe/react-native-core';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import {
  ApplePaySheetErrorType,
  type ApplePayCouponHandler,
  type ApplePayOrderTrackingHandler,
  type ApplePayShippingHandlers,
  type PlatformPayUpdateOptions,
} from './types/platformPay';
import type { PlatformPayIntent } from './types/platformPayApi';

type EventSubscription = { remove: () => void };

export type PlatformPayHandlers = ApplePayShippingHandlers &
  ApplePayCouponHandler &
  ApplePayOrderTrackingHandler & {
    onConfirm?: PlatformPayIntent['onConfirm'];
  };

type Session = {
  handlers: PlatformPayHandlers;
  destroyed: boolean;
};

const LATE = 'This Platform Pay is no longer active.';

let live: Session | null = null;
let subscriptions: EventSubscription[] = [];

function nativeSdk(): NativeStripePaymentsSpec {
  return TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
    'StripePayments'
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'The operation failed';
}

async function answerUpdate(
  requestId: string,
  update: PlatformPayUpdateOptions,
  failed = false
): Promise<void> {
  await nativeSdk().platformPaySheetUpdateCallback({
    requestId,
    cartItems: update.cartItems,
    shippingMethods: update.shippingMethods,
    errors: update.errors,
    failed,
  });
}

function bind(): void {
  subscriptions.forEach((subscription) => subscription.remove());
  subscriptions = [];
  const sdk = nativeSdk();

  if (typeof sdk.onPlatformPayConfirmHandlerCallback === 'function') {
    subscriptions.push(
      sdk.onPlatformPayConfirmHandlerCallback((event) => {
        handleConfirm(event).catch(() => undefined);
      })
    );
  }
  if (typeof sdk.onPlatformPayShippingContactSelected === 'function') {
    subscriptions.push(
      sdk.onPlatformPayShippingContactSelected((event) => {
        handleShippingContact(event).catch(() => undefined);
      })
    );
  }
  if (typeof sdk.onPlatformPayShippingMethodSelected === 'function') {
    subscriptions.push(
      sdk.onPlatformPayShippingMethodSelected((event) => {
        handleShippingMethod(event).catch(() => undefined);
      })
    );
  }
  if (typeof sdk.onPlatformPayCouponCodeEntered === 'function') {
    subscriptions.push(
      sdk.onPlatformPayCouponCodeEntered((event) => {
        handleCoupon(event).catch(() => undefined);
      })
    );
  }
  if (typeof sdk.onPlatformPayOrderTracking === 'function') {
    subscriptions.push(
      sdk.onPlatformPayOrderTracking(() => {
        handleOrderTracking().catch(() => undefined);
      })
    );
  }
}

function current(): Session | null {
  if (live == null || live.destroyed) {
    return null;
  }
  return live;
}

async function handleConfirm(event: {
  requestId: string;
  paymentMethod: unknown;
}): Promise<void> {
  const session = current();
  const onConfirm = session?.handlers.onConfirm;
  if (session == null || typeof onConfirm !== 'function') {
    await nativeSdk().platformPayIntentCreationCallback({
      requestId: event.requestId,
      error: { code: 'Failed', message: LATE, localizedMessage: LATE },
    });
    return;
  }
  try {
    const answer = await onConfirm({
      type: 'paymentMethod',
      paymentMethod: event.paymentMethod as never,
      shouldSavePaymentMethod: false,
    });
    if (
      answer != null &&
      'clientSecret' in answer &&
      typeof answer.clientSecret === 'string' &&
      answer.clientSecret !== ''
    ) {
      await nativeSdk().platformPayIntentCreationCallback({
        requestId: event.requestId,
        clientSecret: answer.clientSecret,
      });
      return;
    }
    const error =
      answer != null && 'error' in answer ? answer.error : undefined;
    const message =
      typeof error?.message === 'string' && error.message !== ''
        ? error.message
        : 'The operation failed';
    const localizedMessage =
      typeof error?.localizedMessage === 'string' &&
      error.localizedMessage !== ''
        ? error.localizedMessage
        : message;
    await nativeSdk().platformPayIntentCreationCallback({
      requestId: event.requestId,
      error: { code: 'Failed', message, localizedMessage },
    });
  } catch (caught) {
    const message = errorMessage(caught);
    await nativeSdk().platformPayIntentCreationCallback({
      requestId: event.requestId,
      error: { code: 'Failed', message, localizedMessage: message },
    });
  }
}

async function handleShippingContact(event: {
  requestId: string;
  shippingContact: unknown;
}): Promise<void> {
  const session = current();
  const handler = session?.handlers.onShippingContactSelected;
  if (session == null) {
    await answerUpdate(
      event.requestId,
      {
        errors: [
          {
            errorType: ApplePaySheetErrorType.UnserviceableShippingAddress,
            message: LATE,
          },
        ],
      },
      true
    );
    return;
  }
  if (!handler) {
    await answerUpdate(event.requestId, {});
    return;
  }
  try {
    const update = await handler({
      shippingContact: event.shippingContact as never,
    });
    await answerUpdate(event.requestId, update ?? {});
  } catch (caught) {
    await answerUpdate(
      event.requestId,
      {
        errors: [
          {
            errorType: ApplePaySheetErrorType.UnserviceableShippingAddress,
            message: errorMessage(caught),
          },
        ],
      },
      true
    );
  }
}

async function handleShippingMethod(event: {
  requestId: string;
  shippingMethod: unknown;
}): Promise<void> {
  const session = current();
  const handler = session?.handlers.onShippingMethodSelected;
  if (session == null) {
    await answerUpdate(event.requestId, {}, true);
    return;
  }
  if (!handler) {
    await answerUpdate(event.requestId, {});
    return;
  }
  try {
    const update = await handler({
      shippingMethod: event.shippingMethod as never,
    });
    await answerUpdate(event.requestId, update ?? {});
  } catch {
    await answerUpdate(event.requestId, {}, true);
  }
}

async function handleCoupon(event: {
  requestId: string;
  couponCode: string;
}): Promise<void> {
  const session = current();
  const handler = session?.handlers.onCouponCodeEntered;
  if (session == null) {
    await answerUpdate(
      event.requestId,
      {
        errors: [
          {
            errorType: ApplePaySheetErrorType.InvalidCouponCode,
            message: LATE,
          },
        ],
      },
      true
    );
    return;
  }
  if (!handler) {
    await answerUpdate(event.requestId, {});
    return;
  }
  try {
    const update = await handler({ couponCode: event.couponCode });
    await answerUpdate(event.requestId, update ?? {});
  } catch (caught) {
    await answerUpdate(
      event.requestId,
      {
        errors: [
          {
            errorType: ApplePaySheetErrorType.InvalidCouponCode,
            message: errorMessage(caught),
          },
        ],
      },
      true
    );
  }
}

async function handleOrderTracking(): Promise<void> {
  const session = current();
  const handler = session?.handlers.setOrderTracking;
  if (!handler) {
    await nativeSdk().configureOrderTracking('', '', '', '');
    return;
  }
  try {
    const details = await handler();
    await nativeSdk().configureOrderTracking(
      details.orderTypeIdentifier,
      details.orderIdentifier,
      details.webServiceUrl,
      details.authenticationToken
    );
  } catch {
    await nativeSdk()
      .configureOrderTracking('', '', '', '')
      .catch(() => undefined);
  }
}

export function beginPlatformPaySession(handlers: PlatformPayHandlers): void {
  if (live != null) {
    throw new FailedError(
      Platform.OS === 'android'
        ? 'A Google Pay request is already in progress.'
        : 'Apple Pay is already in progress'
    );
  }
  live = { handlers, destroyed: false };
  bind();
}

export function endPlatformPaySession(): void {
  live = null;
}

export function destroyPlatformPaySession(): void {
  if (live != null) {
    live.destroyed = true;
  }
}

export function nativePlatformPayParams(
  applePay: Record<string, unknown> | undefined,
  googlePay: Record<string, unknown> | undefined,
  handlers: PlatformPayHandlers
): Record<string, unknown> {
  const params: Record<string, unknown> = { fromPaymentsApi: true };
  if (applePay) {
    const rest = { ...applePay };
    delete rest.onShippingContactSelected;
    delete rest.onShippingMethodSelected;
    delete rest.onCouponCodeEntered;
    delete rest.setOrderTracking;
    params.applePay = {
      ...rest,
      hasShippingContactCallback:
        typeof handlers.onShippingContactSelected === 'function',
      hasShippingMethodCallback:
        typeof handlers.onShippingMethodSelected === 'function',
      hasCouponCodeCallback: typeof handlers.onCouponCodeEntered === 'function',
      hasOrderTrackingCallback: typeof handlers.setOrderTracking === 'function',
    };
  }
  if (googlePay) {
    params.googlePay = googlePay;
  }
  return params;
}
