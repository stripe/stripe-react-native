import { createError } from './helpers';
import {
  toLinkControllerNativeParams,
  toPublicPaymentIntent,
  toPublicSetupIntent,
  toPublicStripeError,
} from './publicNativeResult';
import { MissingRoutingNumber } from './types/Errors';
import { NativeStripePaymentsModule as NativePayments } from '@stripe/react-native-payments';
import type {
  PlatformPayError,
  ConfirmPaymentResult,
  ConfirmPaymentSheetPaymentResult,
  SetupIntent,
  PaymentIntent,
  ConfirmSetupIntentResult,
  CreatePaymentMethodResult,
  CreateTokenForCVCUpdateResult,
  CreateTokenResult,
  HandleNextActionResult,
  HandleNextActionForSetupResult,
  InitPaymentSheetResult,
  LinkController,
  PaymentMethod,
  PaymentSheet,
  PresentPaymentSheetResult,
  RetrievePaymentIntentResult,
  RetrieveSetupIntentResult,
  StripeError,
  Token,
  VerifyMicrodepositsParams,
  VerifyMicrodepositsForPaymentResult,
  VerifyMicrodepositsForSetupResult,
  CollectBankAccountForPaymentResult,
  CollectBankAccountForSetupResult,
  IsCardInWalletResult,
  CanAddCardToWalletParams,
  CanAddCardToWalletResult,
  FinancialConnections,
  PlatformPay,
  CreateRadarSessionResult,
} from './types';
import { Platform, EventSubscription } from 'react-native';
import type { CollectFinancialConnectionsAccountsParams } from './types/FinancialConnections';
import type { CollectBankAccountTokenParams } from './types/PaymentMethod';
import { addListener } from './events';
import { unsupportedModule } from './specs/webUnsupported';

type UnextractedModule = typeof import('./specs/NativeStripeSdkModule').default;

function nativeUnextracted(): UnextractedModule {
  const loaded = require('./specs/NativeStripeSdkModule') as {
    default: UnextractedModule;
  };
  return loaded.default;
}

export const createPaymentMethod = async (
  params: PaymentMethod.CreateParams,
  options: PaymentMethod.CreateOptions = {}
): Promise<CreatePaymentMethodResult> => {
  try {
    const { paymentMethod, error } = await NativePayments.createPaymentMethod(
      params,
      options,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      paymentMethod: paymentMethod!,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const createToken = async (
  params: Token.CreateParams
): Promise<CreateTokenResult> => {
  if (
    params.type === 'BankAccount' &&
    params.country?.toLowerCase() === 'us' &&
    !params.routingNumber
  ) {
    return {
      error: MissingRoutingNumber,
    };
  }

  try {
    const { token, error } = await NativePayments.createToken(params, null);

    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      token: token!,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const retrievePaymentIntent = async (
  clientSecret: string
): Promise<RetrievePaymentIntentResult> => {
  try {
    const { paymentIntent, error } = await NativePayments.retrievePaymentIntent(
      clientSecret,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      paymentIntent: toPublicPaymentIntent(paymentIntent!),
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const retrieveSetupIntent = async (
  clientSecret: string
): Promise<RetrieveSetupIntentResult> => {
  try {
    const { setupIntent, error } = await NativePayments.retrieveSetupIntent(
      clientSecret,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      setupIntent: toPublicSetupIntent(setupIntent!),
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * Confirm and, if necessary, authenticate a PaymentIntent.
 *
 * @param {string} paymentIntentClientSecret The client_secret of the associated [PaymentIntent](https://stripe.com/docs/api/payment_intents).
 * @param {object=} params An optional object that contains data related to the payment method used to confirm this payment. If no object is provided (undefined), then it is assumed that the payment method has already been [attached  to the Payment Intent](https://stripe.com/docs/api/payment_intents/create#create_payment_intent-payment_method).
 * @param {object=} options An optional object that contains options for this payment method.
 * @returns A promise that resolves to an object containing either a `paymentIntent` field, or an `error` field.
 */
export const confirmPayment = async (
  paymentIntentClientSecret: string,
  params?: PaymentIntent.ConfirmParams,
  options: PaymentIntent.ConfirmOptions = {}
): Promise<ConfirmPaymentResult> => {
  try {
    const { paymentIntent, error } = await NativePayments.confirmPayment(
      paymentIntentClientSecret,
      params ?? null,
      options,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      paymentIntent: toPublicPaymentIntent(paymentIntent!),
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/** Handles any nextAction required to authenticate the PaymentIntent.
 * Call this method if you are using manual confirmation. See https://stripe.com/docs/payments/accept-a-payment?platform=react-native&ui=custom
 *
 * @param {string} paymentIntentClientSecret The client secret associated with the PaymentIntent.
 * @param {string=} returnURL An optional return URL so the Stripe SDK can redirect back to your app after authentication. This should match the `return_url` you specified during PaymentIntent confirmation.
 * */
export const handleNextAction = async (
  paymentIntentClientSecret: string,
  returnURL?: string
): Promise<HandleNextActionResult> => {
  try {
    const { paymentIntent, error } = await NativePayments.handleNextAction(
      paymentIntentClientSecret,
      returnURL ?? null,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      paymentIntent: toPublicPaymentIntent(paymentIntent!),
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

/** Handles any nextAction required to authenticate the SetupIntent.
 * Call this method if you are confirming the SetupIntent on your backend and get a status of requires_action.
 *
 * @param {string} setupIntentClientSecret The client secret associated with the SetupIntent.
 * @param {string=} returnURL An optional return URL so the Stripe SDK can redirect back to your app after authentication. This should match the `return_url` you specified during PaymentIntent confirmation.
 * */
export const handleNextActionForSetup = async (
  setupIntentClientSecret: string,
  returnURL?: string
): Promise<HandleNextActionForSetupResult> => {
  try {
    const { setupIntent, error } =
      await NativePayments.handleNextActionForSetup(
        setupIntentClientSecret,
        returnURL ?? null,
        null
      );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      setupIntent: toPublicSetupIntent(setupIntent!),
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

export const confirmSetupIntent = async (
  paymentIntentClientSecret: string,
  params: SetupIntent.ConfirmParams,
  options: SetupIntent.ConfirmOptions = {}
): Promise<ConfirmSetupIntentResult> => {
  try {
    const { setupIntent, error } = await NativePayments.confirmSetupIntent(
      paymentIntentClientSecret,
      params,
      options,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      setupIntent: toPublicSetupIntent(setupIntent!),
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const createTokenForCVCUpdate = async (
  cvc: string
): Promise<CreateTokenForCVCUpdateResult> => {
  try {
    const { tokenId, error } = await NativePayments.createTokenForCVCUpdate(
      cvc,
      null
    );
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      tokenId: tokenId!,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * Call this method in your app whenever you receive a URL for a Stripe callback.
 * For convenience, you can pass all URLs you receive to this method first, and
 * check the return value to easily determine whether it is a callback URL that Stripe will handle
 * or if your app should process it normally. This is iOS-only, and will always return false on Android.
 */
export const handleURLCallback = async (url: string): Promise<boolean> => {
  const stripeHandled =
    Platform.OS === 'ios' ? await NativePayments.handleURLCallback(url) : false;
  return stripeHandled;
};

export const verifyMicrodepositsForPayment = async (
  clientSecret: string,
  params: VerifyMicrodepositsParams
): Promise<VerifyMicrodepositsForPaymentResult> => {
  try {
    const { paymentIntent, error } =
      (await nativeUnextracted().verifyMicrodeposits(
        true,
        clientSecret,
        params,
        null
      )) as VerifyMicrodepositsForPaymentResult;

    if (error) {
      return {
        error,
      };
    }
    return {
      paymentIntent: paymentIntent!,
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

export const verifyMicrodepositsForSetup = async (
  clientSecret: string,
  params: VerifyMicrodepositsParams
): Promise<VerifyMicrodepositsForSetupResult> => {
  try {
    const { setupIntent, error } =
      (await nativeUnextracted().verifyMicrodeposits(
        false,
        clientSecret,
        params,
        null
      )) as VerifyMicrodepositsForSetupResult;

    if (error) {
      return {
        error,
      };
    }
    return {
      setupIntent: setupIntent!,
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

let confirmHandlerCallback: EventSubscription | null = null;
let confirmationTokenHandlerCallback: EventSubscription | null = null;
let orderTrackingCallbackListener: EventSubscription | null = null;
let financialConnectionsEventListener: EventSubscription | null = null;
let paymentSheetCustomPaymentMethodConfirmCallback: EventSubscription | null =
  null;

export const initPaymentSheet = async (
  params: PaymentSheet.SetupParams
): Promise<InitPaymentSheetResult> => {
  let result;
  const confirmHandler = params?.intentConfiguration?.confirmHandler;
  if (confirmHandler) {
    confirmHandlerCallback?.remove();
    confirmHandlerCallback = addListener(
      'onConfirmHandlerCallback',
      ({ paymentMethod, shouldSavePaymentMethod }) => {
        confirmHandler(
          paymentMethod,
          shouldSavePaymentMethod,
          NativePayments.intentCreationCallback
        );
      }
    );
  }

  const confirmationTokenHandler =
    params?.intentConfiguration?.confirmationTokenConfirmHandler;
  if (confirmationTokenHandler) {
    confirmationTokenHandlerCallback?.remove();
    confirmationTokenHandlerCallback = addListener(
      'onConfirmationTokenHandlerCallback',
      ({ confirmationToken }) => {
        confirmationTokenHandler(
          confirmationToken,
          NativePayments.confirmationTokenCreationCallback
        );
      }
    );
  }

  // Setup custom payment method confirmation handler for PaymentSheet
  if (params.customPaymentMethodConfiguration) {
    const customPaymentMethodHandler =
      params.customPaymentMethodConfiguration
        .confirmCustomPaymentMethodCallback;
    if (customPaymentMethodHandler) {
      paymentSheetCustomPaymentMethodConfirmCallback?.remove();
      paymentSheetCustomPaymentMethodConfirmCallback = addListener(
        'onCustomPaymentMethodConfirmHandlerCallback',
        ({
          customPaymentMethod,
          billingDetails,
        }: {
          customPaymentMethod: PaymentSheet.CustomPaymentMethod;
          billingDetails: import('./types').BillingDetails | null;
        }) => {
          // Call the user's handler with a result handler callback
          customPaymentMethodHandler(
            customPaymentMethod,
            billingDetails,
            (cpmResult: PaymentSheet.CustomPaymentMethodResult) => {
              // Send the result back to the native side
              NativePayments.customPaymentMethodResultCallback(cpmResult);
            }
          );
        }
      );
    }
  }

  const orderTrackingCallback = params?.applePay?.setOrderTracking;
  if (orderTrackingCallback) {
    orderTrackingCallbackListener?.remove();
    orderTrackingCallbackListener = addListener(
      'onOrderTrackingCallback',
      (payload: void | { confirmSurfaceId?: string }) => {
        // TODO: Remove this guard when src/functions.ts no longer registers onOrderTrackingCallback.
        if (
          payload?.confirmSurfaceId != null &&
          payload.confirmSurfaceId !== ''
        ) {
          return;
        }
        orderTrackingCallback(NativePayments.configureOrderTracking);
      }
    );
  }

  try {
    if (Platform.OS === 'ios' && !params.returnURL) {
      console.warn(
        `[@stripe/stripe-react-native] You have not provided the 'returnURL' field to 'initPaymentSheet', so payment methods that require redirects will not be shown in your iOS Payment Sheet. Visit https://stripe.com/docs/payments/accept-a-payment?platform=react-native&ui=payment-sheet#react-native-set-up-return-url to learn more.`
      );
    }
    result = await NativePayments.initPaymentSheet(params, null);

    if (result.error) {
      return {
        error: toPublicStripeError(result.error),
      };
    }
    return {
      paymentOption: result.paymentOption,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const presentPaymentSheet = async (
  options: PaymentSheet.PresentOptions = {}
): Promise<PresentPaymentSheetResult> => {
  try {
    const { paymentOption, didCancel, error } =
      await NativePayments.presentPaymentSheet(options);
    if (error) {
      return {
        error: toPublicStripeError(error),
      };
    }
    return {
      paymentOption: paymentOption!,
      didCancel: didCancel,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

export const confirmPaymentSheetPayment =
  async (): Promise<ConfirmPaymentSheetPaymentResult> => {
    try {
      const { error } = await NativePayments.confirmPaymentSheetPayment(null);
      if (error) {
        return {
          error: toPublicStripeError(error),
        };
      }
      return {};
    } catch (error: any) {
      return {
        error,
      };
    }
  };

/**
 * You must call this method when the user logs out from your app. This will ensure that
 * any persisted authentication state in the PaymentSheet, such as authentication cookies,
 * is also cleared during logout.
 */
export const resetPaymentSheetCustomer = async (): Promise<null> => {
  return await NativePayments.resetPaymentSheetCustomer();
};

/**
 * Clears persisted Checkout customer authentication state when the user logs out.
 *
 * @CheckoutSessionPrivatePreview
 */
export const clearCheckoutLocalCustomerData = async (): Promise<void> => {
  await NativePayments.clearCheckoutLocalCustomerData();
};

export const collectBankAccountForPayment = async (
  clientSecret: string,
  params: PaymentMethod.CollectBankAccountParams
): Promise<CollectBankAccountForPaymentResult> => {
  financialConnectionsEventListener?.remove();

  if (params.onEvent) {
    financialConnectionsEventListener = addListener(
      'onFinancialConnectionsEvent',
      params.onEvent
    );
  }

  try {
    const { paymentIntent, error } =
      (await nativeUnextracted().collectBankAccount(
        true,
        clientSecret,
        params,
        null
      )) as CollectBankAccountForPaymentResult;

    financialConnectionsEventListener?.remove();

    if (error) {
      return {
        error,
      };
    }
    return {
      paymentIntent: paymentIntent!,
    };
  } catch (error: any) {
    financialConnectionsEventListener?.remove();
    return {
      error: createError(error),
    };
  }
};

export const collectBankAccountForSetup = async (
  clientSecret: string,
  params: PaymentMethod.CollectBankAccountParams
): Promise<CollectBankAccountForSetupResult> => {
  financialConnectionsEventListener?.remove();

  if (params.onEvent) {
    financialConnectionsEventListener = addListener(
      'onFinancialConnectionsEvent',
      params.onEvent
    );
  }

  try {
    const { setupIntent, error } =
      (await nativeUnextracted().collectBankAccount(
        false,
        clientSecret,
        params,
        null
      )) as CollectBankAccountForSetupResult;

    financialConnectionsEventListener?.remove();

    if (error) {
      return {
        error,
      };
    }
    return {
      setupIntent: setupIntent!,
    };
  } catch (error: any) {
    financialConnectionsEventListener?.remove();
    return {
      error: createError(error),
    };
  }
};

/**
 * Use collectBankAccountToken in the [Add a Financial Connections Account to a US Custom Connect](https://stripe.com/docs/financial-connections/connect-payouts) account flow.
 * When called, it will load the Authentication Flow, an on-page modal UI which allows your user to securely link their external financial account for payouts.
 * @param {string} clientSecret The client_secret of the [Financial Connections Session](https://stripe.com/docs/api/financial_connections/session).
 * @param {CollectBankAccountTokenParams} params Optional parameters.
 * @returns A promise that resolves to an object containing either `session` and `token` fields, or an error field.
 */
export const collectBankAccountToken = async (
  clientSecret: string,
  params: CollectBankAccountTokenParams = {}
): Promise<FinancialConnections.TokenResult> => {
  financialConnectionsEventListener?.remove();

  if (params.onEvent) {
    financialConnectionsEventListener = addListener(
      'onFinancialConnectionsEvent',
      params.onEvent
    );
  }

  try {
    const { session, token, error } =
      await nativeUnextracted().collectBankAccountToken(
        clientSecret,
        params,
        null
      );

    financialConnectionsEventListener?.remove();

    if (error) {
      return {
        error,
      };
    }
    return {
      session: session!,
      token: token!,
    };
  } catch (error: any) {
    financialConnectionsEventListener?.remove();
    return {
      error: createError(error),
    };
  }
};

/**
 * Use collectFinancialConnectionsAccounts in the [Collect an account to build data-powered products](https://stripe.com/docs/financial-connections/other-data-powered-products) flow.
 * When called, it will load the Authentication Flow, an on-page modal UI which allows your user to securely link their external financial account.
 * @param {string} clientSecret The client_secret of the [Financial Connections Session](https://stripe.com/docs/api/financial_connections/session).
 * @param {CollectFinancialConnectionsAccountsParams} params Optional parameters.
 * @returns A promise that resolves to an object containing either a `session` field, or an error field.
 */
export const collectFinancialConnectionsAccounts = async (
  clientSecret: string,
  params: CollectFinancialConnectionsAccountsParams = {}
): Promise<FinancialConnections.SessionResult> => {
  financialConnectionsEventListener?.remove();

  if (params.onEvent) {
    financialConnectionsEventListener = addListener(
      'onFinancialConnectionsEvent',
      params.onEvent
    );
  }

  try {
    const { session, error } =
      await nativeUnextracted().collectFinancialConnectionsAccounts(
        clientSecret,
        params,
        null
      );

    financialConnectionsEventListener?.remove();

    if (error) {
      return {
        error,
      };
    }
    return {
      session: session!,
    };
  } catch (error: any) {
    financialConnectionsEventListener?.remove();
    return {
      error: createError(error),
    };
  }
};

/**
 * Check if the app & device support adding this card to the native wallet.
 * @param params An object containing fields for `primaryAccountIdentifier`, `cardLastFour`, and `testEnv`.
 *
 * @returns A promise resolving to an object of type CanAddCardToWalletResult. Check the `canAddCard` field, if it's true, you should show the `<AddToWalletButton />`
 */
export const canAddCardToWallet = async (
  params: CanAddCardToWalletParams
): Promise<CanAddCardToWalletResult> => {
  try {
    const { canAddCard, details, error } =
      await nativeUnextracted().canAddCardToWallet(params);

    if (error) {
      return {
        error,
      };
    }
    return {
      canAddCard: canAddCard as boolean,
      details: details,
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

/** @deprecated Please use `canAddCardToWallet` instead. */
export const isCardInWallet = async (params: {
  cardLastFour: string;
}): Promise<IsCardInWalletResult> => {
  try {
    const { isInWallet, token, error } =
      await nativeUnextracted().isCardInWallet(params);

    if (error) {
      return {
        error,
      };
    }
    return {
      isInWallet: isInWallet as boolean,
      token: token,
    };
  } catch (error: any) {
    return {
      error: createError(error),
    };
  }
};

type UnextractedConstants = ReturnType<UnextractedModule['getConstants']>;

let cachedConstants: UnextractedConstants | undefined;

function unextractedConstants(): UnextractedConstants {
  cachedConstants ??= nativeUnextracted().getConstants();
  return cachedConstants;
}

// Structural type so the public signature does not name the TurboModule spec.
export const Constants: {
  API_VERSIONS: { CORE: string; ISSUING: string };
  SYSTEM_INFO: {
    sdkVersion: string;
    osVersion: string;
    deviceType: string;
    appName: string;
    appVersion: string;
    isNewArchitecture: boolean;
    reactNativeVersion: string;
  };
} = {
  get API_VERSIONS() {
    return unextractedConstants().API_VERSIONS;
  },
  get SYSTEM_INFO() {
    return unextractedConstants().SYSTEM_INFO;
  },
};

/**
 * Check if the relevant native wallet (Apple Pay on iOS, Google Pay on Android) is supported.
 * @returns A boolean indicating whether or not the native wallet is supported.
 */
export const isPlatformPaySupported = async (params?: {
  googlePay?: PlatformPay.IsGooglePaySupportedParams;
}): Promise<boolean> => {
  return await NativePayments.isPlatformPaySupported(params ?? {});
};

/**
 * Launches the relevant native wallet sheet (Apple Pay on iOS, Google Pay on Android) in order to confirm a Stripe [SetupIntent](https://stripe.com/docs/api/setup_intents).
 * @param clientSecret The client secret of the SetupIntent.
 * @param params an object describing the Apple Pay and Google Pay configurations.
 * @returns An object with an error field if something went wrong or the flow was cancelled, otherwise an object with both `setupIntent` and `paymentMethod` fields.
 */
export const confirmPlatformPaySetupIntent = async (
  clientSecret: string,
  params: PlatformPay.ConfirmParams
): Promise<PlatformPay.ConfirmSetupIntentResult> => {
  try {
    const { error, setupIntent } = (await NativePayments.confirmPlatformPay(
      clientSecret,
      params,
      false,
      null
    )) as PlatformPay.ConfirmSetupIntentResult;
    if (error) {
      return {
        error,
      };
    }
    return {
      setupIntent: setupIntent!,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * Launches the relevant native wallet sheet (Apple Pay on iOS, Google Pay on Android) in order to confirm a Stripe [PaymentIntent](https://stripe.com/docs/api/payment_intents).
 * @param clientSecret The client secret of the PaymentIntent.
 * @param params an object describing the Apple Pay and Google Pay configurations.
 * @returns An object with an error field if something went wrong or the flow was cancelled, otherwise an object with both `paymentIntent` and `paymentMethod` fields.
 */
export const confirmPlatformPayPayment = async (
  clientSecret: string,
  params: PlatformPay.ConfirmParams
): Promise<PlatformPay.ConfirmPaymentResult> => {
  try {
    const { error, paymentIntent } = (await NativePayments.confirmPlatformPay(
      clientSecret,
      params,
      true,
      null
    )) as PlatformPay.ConfirmPaymentResult;
    if (error) {
      return {
        error,
      };
    }
    return {
      paymentIntent: paymentIntent!,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * iOS only, this will always return false on Android. Dismisses the Apple Pay sheet if it is open.
 * @returns A boolean indicating whether or not the sheet was successfully closed. Will return false if the Apple Pay sheet was not open.
 */
export const dismissPlatformPay = async (): Promise<boolean> => {
  if (Platform.OS !== 'ios') {
    return false;
  }
  try {
    const didDismiss = await NativePayments.dismissPlatformPay();
    return didDismiss;
  } catch {
    return false;
  }
};

/**
 * Launches the relevant native wallet sheet (Apple Pay on iOS, Google Pay on Android) in order to create a Stripe [PaymentMethod](https://stripe.com/docs/api/payment_methods).
 * @param params an object describing the Apple Pay and Google Pay configurations.
 * @returns An object with an error field if something went wrong or the flow was cancelled, otherwise an object with a `paymentMethod` field.
 */
export const createPlatformPayPaymentMethod = async (
  params: PlatformPay.PaymentMethodParams
): Promise<PlatformPay.PaymentMethodResult> => {
  try {
    const { error, paymentMethod, shippingContact } =
      (await NativePayments.createPlatformPayPaymentMethod(
        params,
        false,
        null
      )) as PlatformPay.PaymentMethodResult;
    if (error) {
      return {
        error,
      };
    }
    return {
      paymentMethod: paymentMethod!,
      shippingContact,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * @deprecated The Tokens API is deprecated, you should use Payment Methods and `createPlatformPayPaymentMethod` instead.  Launches the relevant native wallet sheet (Apple Pay on iOS, Google Pay on Android) in order to create a Stripe [token](https://stripe.com/docs/api/tokens).
 * @param params an object describing the Apple Pay and Google Pay configurations.
 * @returns An object with an error field if something went wrong or the flow was cancelled, otherwise an object with a `token` field.
 */
export const createPlatformPayToken = async (
  params: PlatformPay.PaymentMethodParams
): Promise<PlatformPay.TokenResult> => {
  try {
    const { error, token, shippingContact } =
      (await NativePayments.createPlatformPayPaymentMethod(
        params,
        true,
        null
      )) as PlatformPay.TokenResult;
    if (error) {
      return {
        error,
      };
    }
    return {
      token: token!,
      shippingContact,
    };
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * iOS only. Update different items on the Apple Pay sheet, including the summary items, the shipping methods, and any errors shown. iOS only, this is a no-op on Android.
 * @param params an object describing the Apple Pay configuration, with the following fields:
 * - cartItems An array of payment summary items to display in the Apple Pay sheet.
 * - shippingMethods An array of shipping methods to display in the Apple Pay sheet.
 * - errors An array of errors associated with the user's input that must be corrected to proceed with payment. These errors will be shown in the Apple Pay sheet.
 *
 * @returns An object with an optional 'error' field, which is only populated if something went wrong.
 */
export const updatePlatformPaySheet = async (params: {
  applePay: {
    cartItems: Array<PlatformPay.CartSummaryItem>;
    shippingMethods: Array<PlatformPay.ShippingMethod>;
    errors: Array<PlatformPay.ApplePaySheetError>;
  };
}): Promise<{
  error?: StripeError<PlatformPayError>;
}> => {
  if (Platform.OS !== 'ios') {
    return {};
  }

  try {
    await NativePayments.updatePlatformPaySheet(
      params.applePay.cartItems,
      params.applePay.shippingMethods,
      params.applePay.errors
    );

    return {};
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * iOS only, this is a no-op on Android. Use this method to move users to the interface for adding credit cards.
 * This method transfers control to the Wallet app on iPhone or to the Settings
 * app on iPad. For devices that don’t support Apple Pay, this method does nothing.
 */
export const openPlatformPaySetup = async (): Promise<void> => {
  if (Platform.OS === 'ios') {
    await NativePayments.openApplePaySetup();
  }
};

type CoreStripeSdk = {
  createRadarSession(client: null): Promise<CreateRadarSessionResult>;
};

let coreStripeSdk: CoreStripeSdk | undefined;

/**
 * Creates a [Radar session](https://docs.stripe.com/radar/radar-session).
 * @returns A promise that resolves to a Radar session id, or an error.
 */
export const createRadarSession =
  async (): Promise<CreateRadarSessionResult> => {
    if (Platform.OS === 'web') {
      return unsupportedModule<CoreStripeSdk>('StripeSdk').createRadarSession(
        null
      );
    }
    if (!coreStripeSdk) {
      coreStripeSdk = (
        require('@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule') as {
          default: CoreStripeSdk;
        }
      ).default;
    }
    return await coreStripeSdk.createRadarSession(null);
  };

export const setFinancialConnectionsForceNativeFlow = async (
  enabled: boolean
): Promise<void> => {
  if (Platform.OS !== 'ios') return;
  try {
    await nativeUnextracted().setFinancialConnectionsForceNativeFlow(enabled);
  } catch {
    // no-op
  }
};

/**
 * Initializes the LinkController with the provided configuration.
 * Must be called before `presentLinkController`.
 *
 * @PrivatePreview This API is in private preview and may change without notice.
 * It will have no effect unless your Stripe account is enrolled in the private preview.
 */
export const initLinkController = async (
  params: LinkController.Configuration
): Promise<LinkController.InitResult> => {
  try {
    const { error } = await NativePayments.initLinkController(
      toLinkControllerNativeParams(params),
      null
    );
    if (error) {
      return { error: toPublicStripeError(error) };
    }
    return {};
  } catch (error: any) {
    return { error };
  }
};

/**
 * Presents the Link flow. Must be called after `initLinkController`.
 *
 * Handles the full end-to-end flow: consumer lookup, authentication or signup,
 * wallet display, and payment method creation.
 *
 * @PrivatePreview This API is in private preview and may change without notice.
 * It will have no effect unless your Stripe account is enrolled in the private preview.
 */
export const presentLinkController =
  async (): Promise<LinkController.PresentResult> => {
    try {
      const { paymentMethod, paymentMethodPreview, error } =
        await NativePayments.presentLinkController();
      if (error) {
        return { error: toPublicStripeError(error) };
      }
      return {
        paymentMethod: paymentMethod!,
        paymentMethodPreview,
      };
    } catch (error: any) {
      return { error };
    }
  };

/**
 * Confirms a SetupIntent using the payment method from the most recent
 * `presentLinkController` call. Must be called after a successful `presentLinkController`.
 *
 * Provide a fresh SetupIntent client secret for each confirmation; reusing a
 * consumed secret will fail.
 *
 * @PrivatePreview This API is in private preview and may change without notice.
 * It will have no effect unless your Stripe account is enrolled in the private preview.
 */
export const confirmLinkControllerSetupIntent = async (
  clientSecret: string
): Promise<LinkController.ConfirmSetupIntentResult> => {
  try {
    const { error } = await NativePayments.confirmLinkControllerSetupIntent({
      clientSecret,
    });
    if (error) {
      return { error: toPublicStripeError(error) };
    }
    return {};
  } catch (error: any) {
    return { error };
  }
};
