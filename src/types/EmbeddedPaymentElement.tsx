/* eslint-disable react-native/no-inline-styles */
import {
  LayoutAnimation,
  Platform,
  findNodeHandle,
  EventSubscription,
  HostComponent,
} from 'react-native';
import type {
  BillingDetails,
  AddressDetails,
  UserInterfaceStyle,
  CardBrand,
} from './Common';
import type { PaymentMethod } from '.';
import type * as ConfirmationToken from './ConfirmationToken';
import * as PaymentSheetTypes from './PaymentSheet';
import NativeStripePaymentsModule from '../nativeStripePayments';
import {
  ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import React from 'react';
import {
  addPaymentsListener,
  isPaymentsPackageEmbeddedId,
  isPaymentsPackageSheetId,
} from '../events';
import {
  NativeEmbeddedPaymentElement,
  NativeEmbeddedPaymentElementCommands as Commands,
  type NativeEmbeddedPaymentElementProps as NativeProps,
} from '@stripe/react-native-payments';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

/**
 * The final result of a confirm call.
 * Typically: payment succeeded (“completed”), canceled, or failed with error.
 */
export type EmbeddedPaymentElementResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

/**
 * Contains details about a payment method that can be displayed to the customer in the embedded payment element UI.
 */
export interface PaymentOptionDisplayData {
  /**
   * A user-facing label for the payment method, like "Apple Pay" or "•••• 4242" for a card.
   */
  label: string;
  /**
   * A base64 encoded string representing the image for the payment option.
   */
  image: string;
  /**
   * Optional billing details associated with the payment method, such as name, email, or address.
   */
  billingDetails?: BillingDetails;
  /**
   * A string identifier for the type of payment method.
   * Stripe values: https://stripe.com/docs/api/payment_methods/object#payment_method_object-type
   * External methods: https://stripe.com/docs/payments/external-payment-methods?platform=ios#available-external-payment-methods
   * Apple Pay: "apple_pay"
   */
  paymentMethodType: string;
  /**
   * If you set `configuration.embeddedViewDisplaysMandateText = false`, this HTML text must be displayed to the customer near your "Buy" button to comply with regulations.
   * This text may contain formatting, colors, and links that should be preserved when rendering.
   */
  mandateHTML?: string;
}

/**
 * Describes the action performed when the bottom button in the embedded payment form sheet is tapped.
 * The embedded view may show payment method options such as "Card". When selected, a form sheet appears
 * for customers to input their payment details. At the bottom of that form sheet is a button.
 * Defaults to 'continue'.
 * This type determines what tapping that button does:
 * - In the `confirm` case, the button says “Pay” or “Set up” and triggers confirmation of the payment or setup intent inside the sheet.
 * - In the `continue` case, the button says “Continue” and simply dismisses the sheet. The payment or setup is then confirmed outside the sheet, typically in your app.
 */
export type EmbeddedFormSheetAction =
  | {
      /**
       * The button says “Pay” or “Set up”. When tapped, it confirms the payment or setup directly within the form sheet.
       * @param result - Callback invoked with the result of the confirmation. You can use this to show a success message or handle errors.
       */
      type: 'confirm';
      onFormSheetConfirmComplete?: (
        result: EmbeddedPaymentElementResult
      ) => void;
    }
  | {
      /**
       * The button says “Continue”. When tapped, the form sheet closes without confirming anything.
       * Use this when you want to handle confirmation elsewhere in your app after the customer has filled in their details.
       */
      type: 'continue';
    };

/**
 * Describes how the EmbeddedPaymentElement handles payment method row selections:
 * - In the `default` case, the payment method option row enters a selected state.
 * - In the `immediateAction` case, `onSelectPaymentOption` is called.
 */
export type EmbeddedRowSelectionBehavior =
  | {
      /**
       * When a payment method option is selected, the customer taps a button to continue or confirm payment.
       * This is the default recommended integration.
       */
      type: 'default';
    }
  | {
      /**
       * When a payment method option is selected, `onSelectPaymentOption` is triggered.
       * You can implement this function to immediately perform an action such as going back to the checkout screen or confirming the payment.
       * Note that certain payment options like Apple Pay and saved payment methods are disabled in this mode if you set
       * `EmbeddedPaymentElementConfiguration.formSheetAction` to `continue`
       */
      type: 'immediateAction';
      onSelectPaymentOption?: () => void;
    };

/**
 * Configuration object (subset of EmbeddedPaymentElement.Configuration).
 */
export interface EmbeddedPaymentElementConfiguration {
  /** Your customer-facing business name. On Android, this is required and cannot be an empty string. */
  merchantDisplayName: string;
  /** The identifier of the Stripe Customer object. See https://stripe.com/docs/api/customers/object#customer_object-id */
  customerId?: string;
  /** A short-lived token that allows the SDK to access a Customer's payment methods. */
  customerEphemeralKeySecret?: string;
  /** The client secret of this Customer Session. Used on the client to set up secure access to the given customer. */
  customerSessionClientSecret?: string;
  /** iOS only. Enable Apple Pay in the Payment Sheet by passing an ApplePayParams object.  */
  applePay?: PaymentSheetTypes.ApplePayParams;
  /** Android only. Enable Google Pay in the Payment Sheet by passing a GooglePayParams object.  */
  googlePay?: PaymentSheetTypes.GooglePayParams;
  /** Configuration for Link */
  link?: PaymentSheetTypes.LinkParams;
  /** The color styling to use for PaymentSheet UI. Defaults to 'automatic'. iOS only. */
  style?: UserInterfaceStyle;
  /** A URL that redirects back to your app that EmbeddedPaymentElement can use to auto-dismiss web views used for additional authentication, e.g. 3DS2. iOS only. */
  returnURL?: string;
  /** Configuration for how billing details are collected during checkout. */
  billingDetailsCollectionConfiguration?: PaymentSheetTypes.BillingDetailsCollectionConfiguration;
  /** PaymentSheet pre-populates the billing fields that are displayed in the Payment Sheet (only country and postal code, as of this version) with these values, if provided. */
  defaultBillingDetails?: BillingDetails;
  /**
   * The shipping information for the customer. If set, EmbeddedPaymentElement will pre-populate the form fields with the values provided.
   * This is used to display a "Billing address is same as shipping" checkbox if `defaultBillingDetails` is not provided.
   * If `name` and `line1` are populated, it's also [attached to the PaymentIntent](https://stripe.com/docs/api/payment_intents/object#payment_intent_object-shipping) during payment.
   */
  defaultShippingDetails?: AddressDetails;
  /** If true, allows payment methods that do not move money at the end of the checkout. Defaults to false.
   *
   * Some payment methods can’t guarantee you will receive funds from your customer at the end of the checkout
   * because they take time to settle (eg. most bank debits, like SEPA or ACH) or require customer action to
   * complete (e.g. OXXO, Konbini, Boleto). If this is set to true, make sure your integration listens to webhooks
   * for notifications on whether a payment has succeeded or not.
   */
  allowsDelayedPaymentMethods?: boolean;
  /** Customizes the appearance of EmbeddedPaymentElement */
  appearance?: PaymentSheetTypes.AppearanceParams;
  /** The label to use for the primary button. If not set, Payment Sheet will display suitable default labels for payment and setup intents. */
  primaryButtonLabel?: string;
  /** Optional configuration to display a custom message when a saved payment method is removed. iOS only. */
  removeSavedPaymentMethodMessage?: string;
  /** The list of preferred networks that should be used to process payments made with a co-branded card.
   * This value will only be used if your user hasn't selected a network themselves. */
  preferredNetworks?: Array<CardBrand>;
  /** By default, EmbeddedPaymentElement will use a dynamic ordering that optimizes payment method display for the customer.
   *  You can override the default order in which payment methods are displayed in EmbeddedPaymentElement with a list of payment method types.
   *  See https://stripe.com/docs/api/payment_methods/object#payment_method_object-type for the list of valid types.  You may also pass external payment methods.
   *  - Example: ["card", "external_paypal", "klarna"]
   *  - Note: If you omit payment methods from this list, they’ll be automatically ordered by Stripe after the ones you provide. Invalid payment methods are ignored.
   */
  paymentMethodOrder?: Array<String>;
  /** This is an experimental feature that may be removed at any time.
   *  Defaults to true. If true, the customer can delete all saved payment methods.
   *  If false, the customer can't delete if they only have one saved payment method remaining.
   */
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
  /**
   * By default, EmbeddedPaymentElement will accept all supported cards by Stripe.
   * You can specify card brands EmbeddedPaymentElement should block or allow payment for by providing an array of those card brands.
   * Note: This is only a client-side solution.
   * Note: Card brand filtering is not currently supported in Link.
   */
  cardBrandAcceptance?: PaymentSheetTypes.CardBrandAcceptance;
  /**
   * Configuration for filtering cards by funding type.
   * @note This is a private preview API and will have no effect unless your Stripe account is enrolled in the private preview.
   */
  cardFundingFiltering?: PaymentSheetTypes.CardFundingFiltering;
  /** The view can display payment methods like "Card" that, when tapped, open a sheet where customers enter their payment method details.
   * The sheet has a button at the bottom. `formSheetAction` controls the action the button performs. Defaults to 'continue'.
   */
  formSheetAction?: EmbeddedFormSheetAction;
  /** Configuration for custom payment methods in EmbeddedPaymentElement. */
  customPaymentMethodConfiguration?: PaymentSheetTypes.CustomPaymentMethodConfiguration;
  /** Describes how the EmbeddedPaymentElement handles payment method row selections. */
  rowSelectionBehavior?: EmbeddedRowSelectionBehavior;
  /**
   * Controls whether the view displays mandate text at the bottom for payment methods that require it.
   * If set to `false`, your integration must display `PaymentOptionDisplayData.mandateHTML` to the customer near your "Buy" button to comply with regulations.
   * Note: This doesn't affect mandates displayed in the form sheet.
   * Defaults to `true`.
   */
  embeddedViewDisplaysMandateText?: boolean;
  /** By default, EmbeddedPaymentElement offers a card scan button within the new card entry form.
   * When opensCardScannerAutomatically is set to true,
   * the card entry form will initialize with the card scanner already open.
   * Defaults to false. */
  opensCardScannerAutomatically?: boolean;
}

// -----------------------------------------------------------------------------
// Embedded API
// -----------------------------------------------------------------------------

const EMBEDDED_RELOAD_MESSAGE =
  'This Embedded Payment Element is no longer loaded. Load it again.';

function eventMatchesSurface(
  event: { confirmSurfaceId?: string } | null | undefined,
  confirmSurfaceId: string | null
) {
  if (!confirmSurfaceId || !event?.confirmSurfaceId) {
    return true;
  }
  return event.confirmSurfaceId === confirmSurfaceId;
}

function withConfirmSurfaceId<T>(value: T, confirmSurfaceId: string | null): T {
  const next = { ...(value as object), paymentsTypedEvents: true } as T;
  if (!confirmSurfaceId) {
    return next;
  }
  return { ...(next as object), confirmSurfaceId } as T;
}

class EmbeddedPaymentElement {
  constructor(private readonly confirmSurfaceId: string | null) {}

  /**
   * Call this when the intent configuration changes.
   * Cancels any in-progress update. Ensures the correct payment methods are shown and fields are collected.
   * If the selected payment option becomes invalid, it may be cleared.
   * Returns the final result of the update; earlier in-flight updates will return `{ status: 'canceled' }`.
   */
  async updateIntent(
    intentConfig: PaymentSheetTypes.IntentConfiguration
  ): Promise<unknown> {
    return await NativeStripePaymentsModule.updateEmbeddedPaymentElement(
      withConfirmSurfaceId(intentConfig, this.confirmSurfaceId)
    );
  }

  /**
   * Confirm the payment or setup intent.
   * Waits for any in-progress `update()` call to finish before proceeding.
   * May present authentication flows (e.g., 3DS) if required.
   * Requires the most recent `update()` call to have succeeded.
   * Returns the final result: success, failure, or cancellation.
   */
  async confirm(): Promise<EmbeddedPaymentElementResult> {
    const result =
      await NativeStripePaymentsModule.confirmEmbeddedPaymentElement(
        -1,
        this.confirmSurfaceId
      );
    if (result.status === 'failed' && typeof result.error === 'string') {
      return { status: 'failed', error: new Error(result.error) };
    }
    return result;
  }

  /** Clear the currently selected payment option (reset to null). */
  clearPaymentOption(): void {
    NativeStripePaymentsModule.clearEmbeddedPaymentOption(
      -1,
      this.confirmSurfaceId
    );
  }
}

// -----------------------------------------------------------------------------
// JS Factory: createEmbeddedPaymentElement
// -----------------------------------------------------------------------------
let confirmHandlerCallback: EventSubscription | null = null;
let confirmationTokenHandlerCallback: EventSubscription | null = null;
let formSheetActionConfirmCallback: EventSubscription | null = null;
let customPaymentMethodConfirmCallback: EventSubscription | null = null;
let rowSelectionCallback: EventSubscription | null = null;

async function createEmbeddedPaymentElement(
  intentConfig: PaymentSheetTypes.IntentConfiguration,
  configuration: EmbeddedPaymentElementConfiguration,
  confirmSurfaceId: string | null
): Promise<EmbeddedPaymentElement> {
  setupConfigurationHandlers(configuration);
  setupIntentConfirmHandlers(intentConfig);
  await NativeStripePaymentsModule.createEmbeddedPaymentElement(
    intentConfig,
    withConfirmSurfaceId(configuration, confirmSurfaceId)
  );
  return new EmbeddedPaymentElement(confirmSurfaceId);
}

function setupIntentConfirmHandlers(
  intentConfig: PaymentSheetTypes.IntentConfiguration
) {
  const confirmHandler = intentConfig.confirmHandler;
  if (confirmHandler) {
    confirmHandlerCallback?.remove();
    confirmHandlerCallback = addPaymentsListener(
      'onConfirmHandlerCallback',
      ({
        paymentMethod,
        shouldSavePaymentMethod,
        requestId,
        source,
        sheetId,
      }: {
        paymentMethod: PaymentMethod.Result;
        shouldSavePaymentMethod: boolean;
        requestId?: string;
        source?: string;
        sheetId?: string;
      }) => {
        if (
          source === 'paymentSheet' ||
          isPaymentsPackageSheetId(sheetId) ||
          isPaymentsPackageEmbeddedId(sheetId)
        ) {
          return;
        }
        confirmHandler(
          paymentMethod,
          shouldSavePaymentMethod,
          (
            result: PaymentSheetTypes.IntentCreationCallbackParams & {
              requestId?: string;
            }
          ) => {
            if (requestId) {
              NativeStripePaymentsModule.intentCreationCallback({
                ...result,
                requestId,
              });
            } else {
              NativeStripePaymentsModule.intentCreationCallback(result);
            }
          }
        );
      }
    );
  }

  const confirmationTokenConfirmHandler =
    intentConfig.confirmationTokenConfirmHandler;
  if (confirmationTokenConfirmHandler) {
    confirmationTokenHandlerCallback?.remove();
    confirmationTokenHandlerCallback = addPaymentsListener(
      'onConfirmationTokenHandlerCallback',
      ({
        confirmationToken,
        requestId,
        source,
        sheetId,
      }: {
        confirmationToken: ConfirmationToken.Result;
        requestId?: string;
        source?: string;
        sheetId?: string;
      }) => {
        if (
          source === 'paymentSheet' ||
          isPaymentsPackageSheetId(sheetId) ||
          isPaymentsPackageEmbeddedId(sheetId)
        ) {
          return;
        }
        confirmationTokenConfirmHandler(
          confirmationToken,
          (
            result: PaymentSheetTypes.IntentCreationCallbackParams & {
              requestId?: string;
            }
          ) => {
            if (requestId) {
              NativeStripePaymentsModule.confirmationTokenCreationCallback({
                ...result,
                requestId,
              });
            } else {
              NativeStripePaymentsModule.confirmationTokenCreationCallback(
                result
              );
            }
          }
        );
      }
    );
  }
}

function setupConfigurationHandlers(
  configuration: EmbeddedPaymentElementConfiguration
) {
  if (
    Platform.OS !== 'ios' &&
    configuration.formSheetAction?.type === 'confirm'
  ) {
    const confirmFormSheetHandler =
      configuration.formSheetAction.onFormSheetConfirmComplete;
    if (confirmFormSheetHandler) {
      formSheetActionConfirmCallback?.remove();
      formSheetActionConfirmCallback = addPaymentsListener(
        'onEmbeddedPaymentElementConfirmComplete',
        (
          result: EmbeddedPaymentElementResult & { confirmSurfaceId?: string }
        ) => {
          if (isPaymentsPackageEmbeddedId(result.confirmSurfaceId)) {
            return;
          }
          confirmFormSheetHandler(result);
        }
      );
    }
  }

  // Setup custom payment method confirmation handler
  if (configuration.customPaymentMethodConfiguration) {
    const customPaymentMethodHandler =
      configuration.customPaymentMethodConfiguration
        .confirmCustomPaymentMethodCallback;
    if (customPaymentMethodHandler) {
      customPaymentMethodConfirmCallback?.remove();
      customPaymentMethodConfirmCallback = addPaymentsListener(
        'onCustomPaymentMethodConfirmHandlerCallback',
        ({
          customPaymentMethod,
          billingDetails,
          requestId,
          sheetId,
        }: {
          customPaymentMethod: PaymentSheetTypes.CustomPaymentMethod;
          billingDetails: BillingDetails | null;
          requestId: string;
          sheetId?: string;
        }) => {
          if (
            isPaymentsPackageSheetId(sheetId) ||
            isPaymentsPackageEmbeddedId(sheetId)
          ) {
            return;
          }
          // Call the user's handler with a result handler callback
          customPaymentMethodHandler(
            customPaymentMethod,
            billingDetails,
            (result: PaymentSheetTypes.CustomPaymentMethodResult) => {
              // Send the result back to the native side
              NativeStripePaymentsModule.customPaymentMethodResultCallback({
                ...result,
                requestId,
              });
            }
          );
        }
      );
    }
  }

  if (
    Platform.OS !== 'ios' &&
    configuration.rowSelectionBehavior?.type === 'immediateAction'
  ) {
    const rowSelectionHandler =
      configuration.rowSelectionBehavior.onSelectPaymentOption;
    if (rowSelectionHandler) {
      rowSelectionCallback?.remove();
      rowSelectionCallback = addPaymentsListener(
        'onEmbeddedPaymentElementRowSelectionImmediateAction',
        (event?: { confirmSurfaceId?: string }) => {
          if (isPaymentsPackageEmbeddedId(event?.confirmSurfaceId)) {
            return;
          }
          rowSelectionHandler();
        }
      );
    }
  }
}

// -----------------------------------------------------------------------------
// Hook: useEmbeddedPaymentElement
// -----------------------------------------------------------------------------
export interface UseEmbeddedPaymentElementResult {
  // A view that displays payment methods. It can present a sheet to collect more details or display saved payment methods.
  embeddedPaymentElementView: ReactElement | null;
  /**
   * Contains information about the customer's selected payment option.
   * Use this to display the payment option in your own UI
   */
  paymentOption: PaymentOptionDisplayData | null;
  /**
   * Completes the payment or setup.
   * @returns {Promise} The result of the payment after any presented view controllers are dismissed.
   * @note This method requires that the last call to `update` succeeded. If the last `update` call failed, this call will fail. If this method is called while a call to `update` is in progress, it waits until the `update` call completes.
   */
  confirm: () => Promise<EmbeddedPaymentElementResult>;
  /**
   * Call this method when the IntentConfiguration values you used to initialize `EmbeddedPaymentElement` (amount, currency, etc.) change.
   * This ensures the appropriate payment methods are displayed, collect the right fields, etc.
   * @param {Object} intentConfiguration - An updated IntentConfiguration.
   * @throws {Error} Sets loadingError if the update fails.
   * @note Upon completion, `paymentOption` may become null if it's no longer available.
   * @note If you call `update` while a previous call to `update` is still in progress, the previous call is canceled.
   */
  update: (intentConfig: PaymentSheetTypes.IntentConfiguration) => void;
  // Sets the currently selected payment option to null
  clearPaymentOption: () => void;
  // Any error encountered during creation/update, or null
  loadingError: Error | null;
  // Whether the embedded payment element has loaded (height > 1)
  isLoaded: boolean;
}

/**
 * An asynchronous failable initializer
 * Loads the Customer's payment methods, their default payment method, etc.
 * @param {Object} intentConfiguration - Information about the PaymentIntent or SetupIntent you will create later to complete the confirmation.
 * @param {Object} configuration - Configuration for the PaymentSheet. e.g. your business name, customer details, etc.
 * @returns {EmbeddedPaymentElement|null} A valid EmbeddedPaymentElement instance if successful, null otherwise.
 * @description If loading fails, this function sets the loadingError state variable instead of throwing an error.
 */
export function useEmbeddedPaymentElement(
  intentConfig: PaymentSheetTypes.IntentConfiguration,
  configuration: EmbeddedPaymentElementConfiguration
): UseEmbeddedPaymentElementResult {
  const isAndroid = Platform.OS === 'android';
  const confirmSurfaceId = useRef(
    `legacy-root-embedded-${Date.now()}-${Math.random().toString(36).slice(2)}`
  ).current;
  const elementRef = useRef<EmbeddedPaymentElement | null>(null);
  const [element, setElement] = useState<EmbeddedPaymentElement | null>(null);
  const [paymentOption, setPaymentOption] =
    useState<PaymentOptionDisplayData | null>(null);
  const [height, setHeight] = useState<number | undefined>();
  const viewRef = useRef<React.ComponentRef<HostComponent<NativeProps>>>(null);
  const [loadingError, setLoadingError] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const lastIntentConfig = useRef(intentConfig);
  const didLoad = useRef(false);
  const intentConfigProp = useRef(intentConfig);
  if (intentConfigProp.current !== intentConfig) {
    intentConfigProp.current = intentConfig;
    lastIntentConfig.current = intentConfig;
  }

  const isLoaded = useMemo(() => {
    return height !== undefined && height > 1;
  }, [height]);

  function getElementOrThrow(ref: {
    current: EmbeddedPaymentElement | null;
  }): EmbeddedPaymentElement {
    if (!ref.current) {
      throw new Error(
        'EmbeddedPaymentElement is not ready yet – wait until it finishes loading before calling this API.'
      );
    }
    return ref.current;
  }

  // Create embedded payment element
  useEffect(() => {
    let active = true;
    const missing = intentConfig == null || configuration == null;
    // Android loads in the native view, which clears the error when it succeeds.
    if (!isAndroid || missing) {
      setLoadingError(null);
    }
    if (missing) {
      return;
    }
    (async () => {
      try {
        const el = await createEmbeddedPaymentElement(
          lastIntentConfig.current,
          configuration,
          confirmSurfaceId
        );
        if (!active) return;
        elementRef.current = el;
        setElement(el);
      } catch (error: any) {
        if (!active) return;
        setLoadingError(new Error(error?.message ?? 'Failed to load'));
      }
    })();
    return () => {
      active = false;
      elementRef.current = null;
      setElement(null);
    };
  }, [
    intentConfig,
    configuration,
    viewRef,
    isAndroid,
    confirmSurfaceId,
    reloadKey,
  ]);

  useEffect(() => {
    const sub = addPaymentsListener(
      'onEmbeddedPaymentElementDidUpdatePaymentOption',
      (event: {
        paymentOption: PaymentOptionDisplayData | null;
        confirmSurfaceId?: string;
      }) => {
        if (!eventMatchesSurface(event, confirmSurfaceId)) {
          return;
        }
        setPaymentOption(event.paymentOption ?? null);
      }
    );
    return () => sub.remove();
  }, [confirmSurfaceId]);

  // Listen for height changes
  useEffect(() => {
    const sub = addPaymentsListener(
      'onEmbeddedPaymentElementDidUpdateHeight',
      (event: { height: number; confirmSurfaceId?: string }) => {
        if (!eventMatchesSurface(event, confirmSurfaceId)) {
          return;
        }
        const h = event.height;
        // ignore zero
        if (h > 0 || (isAndroid && h === 0)) {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setHeight(h);
          if (h > 1) {
            didLoad.current = true;
          }
          // Android sends exactly 1 when a load succeeds.
          if (isAndroid && h === 1) {
            setLoadingError(null);
          }
        }
      }
    );
    return () => sub.remove();
  }, [isAndroid, confirmSurfaceId]);

  // Listen for loading failures
  useEffect(() => {
    const sub = addPaymentsListener(
      'onEmbeddedPaymentElementLoadingFailed',
      (nativeError: { message: string; confirmSurfaceId?: string }) => {
        if (!eventMatchesSurface(nativeError, confirmSurfaceId)) {
          return;
        }
        if (
          !isAndroid &&
          nativeError.message === EMBEDDED_RELOAD_MESSAGE &&
          elementRef.current &&
          didLoad.current
        ) {
          elementRef.current = null;
          didLoad.current = false;
          setElement(null);
          setPaymentOption(null);
          setHeight(undefined);
          setLoadingError(null);
          setReloadKey((key) => key + 1);
          return;
        }
        if (
          !isAndroid &&
          nativeError.message === EMBEDDED_RELOAD_MESSAGE &&
          !didLoad.current
        ) {
          setLoadingError(
            (current) => current ?? new Error(nativeError.message)
          );
          return;
        }
        setLoadingError(new Error(nativeError.message));
      }
    );
    return () => sub.remove();
  }, [confirmSurfaceId, isAndroid]);

  useEffect(() => {
    if (isAndroid || configuration?.formSheetAction?.type !== 'confirm') {
      return;
    }
    const confirmFormSheetHandler =
      configuration.formSheetAction.onFormSheetConfirmComplete;
    if (!confirmFormSheetHandler) {
      return;
    }
    const sub = addPaymentsListener(
      'onEmbeddedPaymentElementConfirmComplete',
      (
        result: EmbeddedPaymentElementResult & { confirmSurfaceId?: string }
      ) => {
        if (!eventMatchesSurface(result, confirmSurfaceId)) {
          return;
        }
        confirmFormSheetHandler(result);
      }
    );
    return () => sub.remove();
  }, [configuration, confirmSurfaceId, isAndroid]);

  useEffect(() => {
    if (
      isAndroid ||
      configuration?.rowSelectionBehavior?.type !== 'immediateAction'
    ) {
      return;
    }
    const rowSelectionHandler =
      configuration.rowSelectionBehavior.onSelectPaymentOption;
    if (!rowSelectionHandler) {
      return;
    }
    const sub = addPaymentsListener(
      'onEmbeddedPaymentElementRowSelectionImmediateAction',
      (event: { confirmSurfaceId?: string }) => {
        if (!eventMatchesSurface(event, confirmSurfaceId)) {
          return;
        }
        rowSelectionHandler();
      }
    );
    return () => sub.remove();
  }, [configuration, confirmSurfaceId, isAndroid]);

  // Render the embedded view
  const embeddedPaymentElementView = useMemo(() => {
    if (isAndroid && configuration && intentConfig) {
      return (
        <NativeEmbeddedPaymentElement
          ref={viewRef}
          style={[{ width: '100%', height: height }]}
          configuration={withConfirmSurfaceId(configuration, null)}
          intentConfiguration={intentConfig}
        />
      );
    }
    if (!element) return null;
    return (
      <NativeEmbeddedPaymentElement
        ref={viewRef}
        style={{ width: '100%', height }}
        configuration={withConfirmSurfaceId(configuration, confirmSurfaceId)}
        intentConfiguration={intentConfig}
      />
    );
  }, [
    configuration,
    confirmSurfaceId,
    element,
    height,
    intentConfig,
    isAndroid,
  ]);

  // Other APIs
  const confirm = useCallback((): Promise<EmbeddedPaymentElementResult> => {
    const currentRef = viewRef.current;

    if (isAndroid) {
      if (currentRef) {
        const promise = new Promise<EmbeddedPaymentElementResult>((resolve) => {
          const sub = addPaymentsListener(
            'onEmbeddedPaymentElementConfirmComplete',
            (
              result: EmbeddedPaymentElementResult & {
                confirmSurfaceId?: string;
              }
            ) => {
              if (isPaymentsPackageEmbeddedId(result.confirmSurfaceId)) {
                return;
              }
              sub.remove();
              resolve(result);
            }
          );
        });

        Commands.confirm(currentRef);

        return promise;
      } else {
        return Promise.reject(
          new Error('Unable to find Android embedded payment element view!')
        );
      }
    }

    // iOS: just proxy to the native hook
    return getElementOrThrow(elementRef).confirm();
  }, [isAndroid]);
  const update = useCallback(
    (updateSource: PaymentSheetTypes.IntentConfiguration): Promise<unknown> => {
      if (isAndroid) {
        const currentRef = viewRef.current;
        if (currentRef) {
          return new Promise((resolve) => {
            const sub = addPaymentsListener(
              'onEmbeddedPaymentElementUpdateComplete',
              (result: { confirmSurfaceId?: string }) => {
                if (isPaymentsPackageEmbeddedId(result.confirmSurfaceId)) {
                  return;
                }
                sub.remove();
                resolve(result);
              }
            );
            Commands.update(currentRef, JSON.stringify(updateSource));
          });
        }
        return Promise.reject(
          new Error('Unable to find Android embedded payment element view!')
        );
      }

      // iOS: use native module directly
      const embeddedElement = getElementOrThrow(elementRef);
      return embeddedElement.updateIntent(updateSource).then((result) => {
        if (
          (result as { status?: string } | null)?.status === 'succeeded' &&
          elementRef.current === embeddedElement
        ) {
          lastIntentConfig.current = updateSource;
        }
        return result;
      });
    },
    [isAndroid]
  );
  const clearPaymentOption = useCallback((): Promise<void> => {
    if (isAndroid) {
      const tag = findNodeHandle(viewRef.current);
      if (tag == null) {
        return Promise.reject(new Error('Unable to find Android view handle'));
      }
      return NativeStripePaymentsModule.clearEmbeddedPaymentOption(tag, null);
    }

    // iOS: clear on the element instance
    getElementOrThrow(elementRef).clearPaymentOption();
    return Promise.resolve();
  }, [isAndroid]);

  return {
    embeddedPaymentElementView,
    paymentOption,
    confirm,
    update,
    clearPaymentOption,
    loadingError,
    isLoaded,
  };
}
