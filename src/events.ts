/**
 * Compatibility helper for new architecture events using NativeEventEmitter
 * or DeviceEventEmitter on React Native versions before 0.80.
 *
 * Can be removed once we no longer need to support React Native < 0.80 and use
 * the methods on NativeStripeSdkModule directly.
 */

import {
  type CodegenTypes,
  DeviceEventEmitter,
  EventSubscription,
  NativeEventEmitter,
  Platform,
} from 'react-native';
import NativeStripeSdkModule from './specs/NativeStripeSdkModule';
import NativeStripePaymentsModule from './nativeStripePayments';
import NativeOnrampSdkModule from './specs/NativeOnrampSdkModule';
import { PaymentMethod } from './types';
import { UnsafeObject } from './specs/utils';
import { FinancialConnectionsEvent } from './types/FinancialConnections';
import { Result as ConfirmationTokenResult } from './types/ConfirmationToken';
import type { CheckoutElements } from './types/CheckoutElements';
import type { CheckoutControllerUpdate } from './checkout/CheckoutControllerEventEmitter';

// NativeEventEmitter and DeviceEventEmitter have addListener signatures that
// can't be called through their union type, so use the shared shape.
type CompatEventEmitter = {
  addListener(
    eventType: string,
    listener: (...args: any[]) => unknown
  ): EventSubscription;
};

const compatEventEmitter: CompatEventEmitter =
  Platform.OS === 'ios'
    ? new NativeEventEmitter(NativeStripeSdkModule as any)
    : DeviceEventEmitter;

const compatPaymentsEventEmitter: CompatEventEmitter =
  Platform.OS === 'ios'
    ? new NativeEventEmitter(NativeStripePaymentsModule as any)
    : DeviceEventEmitter;

// This is a temporary compat layer for event emitters on new arch.
// Versions before RN 0.80 crash sometimes when setting the event emitter callback.
// Move this back to the NativeStripeSdkModule spec once we drop support for RN < 0.80.
type Events = {
  onFinancialConnectionsEvent: CodegenTypes.EventEmitter<
    UnsafeObject<FinancialConnectionsEvent>
  >;
  onCustomerAdapterFetchPaymentMethodsCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  onCustomerAdapterAttachPaymentMethodCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethodId: string;
  }>;
  onCustomerAdapterDetachPaymentMethodCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethodId: string;
  }>;
  onCustomerAdapterSetSelectedPaymentOptionCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentOption: string;
  }>;
  onCustomerAdapterFetchSelectedPaymentOptionCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  onCustomerSessionProviderSetupIntentClientSecret: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  onCustomerSessionProviderCustomerSessionClientSecret: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  paymentMethodMessagingElementDidUpdateHeight: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  paymentMethodMessagingElementConfigureResult: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
};

type PaymentsEvents = {
  checkoutExpressCheckoutDidComplete: CodegenTypes.EventEmitter<
    UnsafeObject<{ controllerId: string; result: CheckoutElements.Result }>
  >;
  checkoutServerUpdateRequested: CodegenTypes.EventEmitter<{
    controllerId: string;
    operationId: string;
  }>;
  onConfirmHandlerCallback: CodegenTypes.EventEmitter<{
    paymentMethod: UnsafeObject<PaymentMethod.Result>;
    shouldSavePaymentMethod: boolean;
    sheetId?: string;
  }>;
  onConfirmationTokenHandlerCallback: CodegenTypes.EventEmitter<{
    confirmationToken: UnsafeObject<ConfirmationTokenResult>;
    sheetId?: string;
  }>;
  onOrderTrackingCallback: CodegenTypes.EventEmitter<{
    sheetId?: string;
  } | void>;
  onEmbeddedPaymentElementDidUpdateHeight: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onEmbeddedPaymentElementDidUpdatePaymentOption: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onEmbeddedPaymentElementConfirmComplete: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onEmbeddedPaymentElementRowSelectionImmediateAction: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onEmbeddedPaymentElementLoadingFailed: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onEmbeddedPaymentElementUpdateComplete: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  onCustomPaymentMethodConfirmHandlerCallback: CodegenTypes.EventEmitter<
    UnsafeObject<any>
  >;
  checkoutControllerDidUpdate: CodegenTypes.EventEmitter<
    UnsafeObject<CheckoutControllerUpdate>
  >;
  checkoutControllerDidSelectPaymentOption: CodegenTypes.EventEmitter<{
    controllerId: CheckoutControllerUpdate['controllerId'];
  }>;
};

export function addListener<EventT extends keyof Events>(
  event: EventT,
  handler: Parameters<Events[EventT]>[0]
): EventSubscription {
  return compatEventEmitter.addListener(event, handler);
}

export function addPaymentsListener<EventT extends keyof PaymentsEvents>(
  event: EventT,
  handler: Parameters<PaymentsEvents[EventT]>[0]
): EventSubscription {
  // The web stand-in throws for every property, including typed event methods.
  if (Platform.OS !== 'web') {
    const subscribe = (
      NativeStripePaymentsModule as unknown as Record<
        string,
        | ((
            listener: Parameters<PaymentsEvents[EventT]>[0]
          ) => EventSubscription)
        | undefined
      >
    )[event];
    if (typeof subscribe === 'function') {
      return subscribe(handler);
    }
  }
  // Web, or a native module without this typed event method.
  return compatPaymentsEventEmitter.addListener(event, handler);
}

const compatOnrampEventEmitter: CompatEventEmitter | null =
  NativeOnrampSdkModule == null
    ? null
    : Platform.OS === 'ios'
      ? new NativeEventEmitter(NativeOnrampSdkModule as any)
      : DeviceEventEmitter;

type OnrampEventMap = {
  onCheckoutClientSecretRequested: void;
};

type OnrampEvents = keyof OnrampEventMap;

export function addOnrampListener<EventT extends OnrampEvents>(
  event: EventT,
  handler: (params: OnrampEventMap[EventT]) => void
): EventSubscription {
  if (compatOnrampEventEmitter == null) {
    // Return a no-op subscription when module is not available
    return { remove: () => {} } as EventSubscription;
  }
  return compatOnrampEventEmitter.addListener(event, handler);
}

/** Internal Payment Sheet id so native emits on the payments typed emitter. */
export const LEGACY_PAYMENT_SHEET_ID = 'legacy-root-payment-sheet';

export function isPaymentsPackageSheetId(sheetId?: string | null): boolean {
  return typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-');
}

/** Payments Embedded ids are `embedded-N`. Root uses `legacy-root-embedded-`. */
export function isPaymentsPackageEmbeddedId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith('embedded-');
}
