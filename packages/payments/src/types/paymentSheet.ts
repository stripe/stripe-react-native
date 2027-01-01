import type {
  ConfirmationToken,
  PaymentMethod,
  PaymentSheet as OldPaymentSheet,
} from '@stripe/stripe-react-native';
import type { StripeError } from '@stripe/react-native-core';

/**
 * Shared Payment Sheet options. Nested appearance, wallet, and billing types
 * match `@stripe/stripe-react-native`. Until that package is retired, take
 * enum values such as `PaymentSheet.CollectionMode` from it: a type-only
 * import does not provide those values.
 */
type SharedPaymentSheetOptions = Omit<
  OldPaymentSheet.SetupParamsBase,
  | 'customFlow'
  | 'applePay'
  | 'cardFundingFiltering'
  | 'allowsRemovalOfLastSavedPaymentMethod'
> & {
  /** iOS only. Enable Apple Pay in the Payment Sheet by passing an ApplePayParams object. */
  applePay?: ApplePayParams;
  /**
   * Preview. Configuration for filtering cards by funding type.
   *
   * @beta
   */
  cardFundingFiltering?: OldPaymentSheet.CardFundingFiltering;
  /**
   * Preview. Defaults to true. If true, the customer can delete all saved payment methods.
   * If false, the customer can't delete if they only have one saved payment method remaining.
   *
   * @beta
   */
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
};

type CustomerSecrets =
  | {
      /** A short-lived token that allows the SDK to access a Customer's payment methods. */
      customerEphemeralKeySecret: string;
      customerSessionClientSecret?: never;
    }
  | {
      customerEphemeralKeySecret?: never;
      /** The client secret of this Customer Session. Used on the client to set up secure access to the given customer. */
      customerSessionClientSecret: string;
    }
  | {
      customerEphemeralKeySecret?: never;
      customerSessionClientSecret?: never;
    };

type IntentSource =
  | {
      paymentIntentClientSecret: string;
      setupIntentClientSecret?: never;
      intent?: never;
    }
  | {
      setupIntentClientSecret: string;
      paymentIntentClientSecret?: never;
      intent?: never;
    }
  | {
      setupIntentClientSecret?: never;
      paymentIntentClientSecret?: never;
      intent: IntentConfiguration;
    };

/**
 * Options for `createPaymentSheet`. Pass exactly one of
 * `paymentIntentClientSecret`, `setupIntentClientSecret`, and `intent`.
 */
export type CreatePaymentSheetOptions = SharedPaymentSheetOptions &
  CustomerSecrets &
  IntentSource;

export type ApplePayParams = Omit<
  OldPaymentSheet.ApplePayParams,
  'setOrderTracking'
> & {
  /**
   * Order details that let the customer track the purchase in Wallet.
   * Stripe calls this after payment, before iOS dismisses the Apple Pay sheet.
   * Return the named fields, or a promise of them:
   * `orderTypeIdentifier`, `orderIdentifier`, `webServiceUrl`, `authenticationToken`.
   */
  setOrderTracking?: () => OrderTrackingDetails | Promise<OrderTrackingDetails>;
};

export type OrderTrackingDetails = {
  orderTypeIdentifier: string;
  orderIdentifier: string;
  webServiceUrl: string;
  authenticationToken: string;
};

type PaymentMode = Omit<OldPaymentSheet.PaymentMode, 'paymentMethodOptions'> & {
  paymentMethodOptions?: PaymentMethodOptions;
};

type PaymentMethodOptions = {
  /**
   * Preview. A map of payment method types to setup_future_usage value.
   * Example: `{ card: 'OffSession' }`.
   *
   * @beta
   */
  setupFutureUsageValues: OldPaymentSheet.PaymentMethodOptions['setupFutureUsageValues'];
};

type Mode = PaymentMode | OldPaymentSheet.SetupMode;

/**
 * Deferred-intent source for `createPaymentSheet` and `PaymentSheetController.update`.
 * `onConfirm` is required. `confirmWith` chooses whether the event carries a
 * payment method or a confirmation token. The default is `'paymentMethod'`.
 */
export type IntentConfiguration = {
  mode: Mode;
  onConfirm: (
    event: PaymentMethodEvent | ConfirmationTokenEvent
  ) =>
    | OldPaymentSheet.IntentCreationCallbackParams
    | Promise<OldPaymentSheet.IntentCreationCallbackParams>;
  confirmWith?: 'paymentMethod' | 'confirmationToken';
  onBehalfOf?: string;
} & OldPaymentSheet.PaymentMethodTypesConfiguration;

export type PaymentMethodEvent = {
  type: 'paymentMethod';
  paymentMethod: PaymentMethod.Result;
  shouldSavePaymentMethod: boolean;
};

export type ConfirmationTokenEvent = {
  type: 'confirmationToken';
  confirmationToken: ConfirmationToken.Result;
};

export type PresentPaymentSheetOptions = {
  /**
   * Milliseconds after presenting before the sheet closes automatically.
   * `present` then resolves `{ status: 'failed' }` with a timeout error.
   */
  timeout?: number;
};

export type PaymentOption = OldPaymentSheet.PaymentOption;

export type PaymentSheetResult =
  | { status: 'selected'; paymentOption: PaymentOption }
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: StripeError };

export type UpdateResult = 'succeeded' | 'canceled' | 'failed';

export type PaymentSheetControllerStatus = 'ready' | 'presenting' | 'destroyed';

/**
 * Headless controller for a loaded Payment Sheet.
 * `update` is available only when the sheet was created with `intent`.
 */
export interface PaymentSheetController {
  readonly status: PaymentSheetControllerStatus;
  present(options?: PresentPaymentSheetOptions): Promise<PaymentSheetResult>;
  update(patch: Partial<IntentConfiguration>): Promise<UpdateResult>;
  destroy(): Promise<void>;
}

/**
 * Headless controller for a loaded Flow Controller. `present` shows the
 * payment options. `confirm` charges the selected option.
 */
export interface FlowController extends PaymentSheetController {
  confirm(): Promise<PaymentSheetResult>;
  readonly paymentOption: PaymentOption | null;
}
