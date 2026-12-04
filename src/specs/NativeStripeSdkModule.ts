import {
  type CodegenTypes,
  type TurboModule,
  TurboModuleRegistry,
} from 'react-native';
import type {
  AddressDetails,
  AddressSheetError,
  CanAddCardToWalletParams,
  CanAddCardToWalletResult,
  ConfirmPaymentResult,
  ConfirmPaymentSheetPaymentResult,
  ConfirmSetupIntentResult,
  CreatePaymentMethodResult,
  CreateTokenForCVCUpdateResult,
  CreateTokenResult,
  CustomerAdapter,
  CustomerSheetError,
  CustomerSheetInitParams,
  CustomerSheetPresentParams,
  CustomerSheetResult,
  FinancialConnections,
  HandleNextActionForSetupResult,
  HandleNextActionResult,
  InitPaymentSheetResult,
  IsCardInWalletResult,
  LinkController,
  OpenApplePaySetupResult,
  PaymentIntent,
  PaymentMethod,
  PaymentSheet,
  PlatformPay,
  PresentPaymentSheetResult,
  RetrievePaymentIntentResult,
  RetrieveSetupIntentResult,
  SetupIntent,
  StripeError,
  Token,
  VerifyMicrodepositsParams,
} from '../types';
import type {
  EmbeddedPaymentElementConfiguration,
  EmbeddedPaymentElementResult,
} from '../types/EmbeddedPaymentElement';
import type { IntentConfiguration } from '../types/PaymentSheet';
import type { CheckoutElements } from '../types/CheckoutElements';
import type { NativeCallClient, UnsafeObject } from './utils';

type CustomerSheetInitResult = UnsafeObject<{
  error?: StripeError<CustomerSheetError>;
}>;

type AddressSheetResult = UnsafeObject<{
  result?: Required<AddressDetails>;
  error?: StripeError<AddressSheetError>;
}>;

export type CheckoutCreateOptions = Omit<
  CheckoutElements.CreateOptions,
  'expressCheckoutElement'
> & {
  expressCheckoutElement?: Omit<
    CheckoutElements.ExpressCheckoutElementConfiguration,
    'onResult'
  >;
};

type CheckoutCreateResult = UnsafeObject<{
  session: CheckoutElements.Session;
  isCurrencySelectorAvailable: boolean;
}>;

export interface Spec extends TurboModule {
  createPaymentMethod(
    params: UnsafeObject<PaymentMethod.CreateParams>,
    options: UnsafeObject<PaymentMethod.CreateOptions>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CreatePaymentMethodResult>;
  handleNextAction(
    paymentIntentClientSecret: string,
    returnURL?: string | null,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<HandleNextActionResult>;
  handleNextActionForSetup(
    setupIntentClientSecret: string,
    returnURL?: string | null,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<HandleNextActionForSetupResult>;
  confirmPayment(
    paymentIntentClientSecret: string,
    params: UnsafeObject<PaymentIntent.ConfirmParams> | null,
    options?: UnsafeObject<PaymentIntent.ConfirmOptions>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmPaymentResult>;
  confirmSetupIntent(
    paymentIntentClientSecret: string,
    params: UnsafeObject<SetupIntent.ConfirmParams>,
    options: UnsafeObject<SetupIntent.ConfirmOptions>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmSetupIntentResult>;
  retrievePaymentIntent(
    clientSecret: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<RetrievePaymentIntentResult>;
  retrieveSetupIntent(
    clientSecret: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<RetrieveSetupIntentResult>;
  initPaymentSheet(
    params: UnsafeObject<PaymentSheet.SetupParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<InitPaymentSheetResult>;
  intentCreationCallback(
    result: UnsafeObject<PaymentSheet.IntentCreationCallbackParams>
  ): Promise<void>;
  confirmationTokenCreationCallback(
    result: UnsafeObject<PaymentSheet.IntentCreationCallbackParams>
  ): Promise<void>;
  customPaymentMethodResultCallback(
    result: UnsafeObject<PaymentSheet.CustomPaymentMethodResult>
  ): Promise<void>;
  presentPaymentSheet(
    options: UnsafeObject<PaymentSheet.PresentOptions>
  ): Promise<PresentPaymentSheetResult>;
  confirmPaymentSheetPayment(): Promise<ConfirmPaymentSheetPaymentResult>;
  createTokenForCVCUpdate(
    cvc: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CreateTokenForCVCUpdateResult>;
  handleURLCallback(url: string): Promise<boolean>;
  createToken(
    params: UnsafeObject<Token.CreateParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CreateTokenResult>;
  openApplePaySetup(): Promise<OpenApplePaySetupResult>;
  verifyMicrodeposits(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<VerifyMicrodepositsParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  collectBankAccount(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<
      Omit<PaymentMethod.CollectBankAccountParams, 'onEvent'>
    >,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  getConstants(): {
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
  };
  canAddCardToWallet(
    params: UnsafeObject<CanAddCardToWalletParams>
  ): Promise<CanAddCardToWalletResult>;
  isCardInWallet(
    params: UnsafeObject<{ cardLastFour: string }>
  ): Promise<IsCardInWalletResult>;
  collectBankAccountToken(
    clientSecret: string,
    params: UnsafeObject<PaymentMethod.CollectBankAccountTokenParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<FinancialConnections.TokenResult>;
  collectFinancialConnectionsAccounts(
    clientSecret: string,
    params: UnsafeObject<FinancialConnections.CollectFinancialConnectionsAccountsParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<FinancialConnections.SessionResult>;
  resetPaymentSheetCustomer(): Promise<null>;
  isPlatformPaySupported(
    params: UnsafeObject<{ googlePay?: PlatformPay.IsGooglePaySupportedParams }>
  ): Promise<boolean>;
  createPlatformPayPaymentMethod(
    params: UnsafeObject<PlatformPay.PaymentMethodParams>,
    usesDeprecatedTokenFlow: boolean,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<PlatformPay.PaymentMethodResult | PlatformPay.TokenResult>;
  dismissPlatformPay(): Promise<boolean>;
  updatePlatformPaySheet(
    summaryItems: ReadonlyArray<UnsafeObject<PlatformPay.CartSummaryItem>>,
    shippingMethods: ReadonlyArray<UnsafeObject<PlatformPay.ShippingMethod>>,
    errors: ReadonlyArray<PlatformPay.ApplePaySheetError>
  ): Promise<void>;
  confirmPlatformPay(
    clientSecret: string,
    params: UnsafeObject<PlatformPay.ConfirmParams>,
    isPaymentIntent: boolean,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<
    PlatformPay.ConfirmPaymentResult | PlatformPay.ConfirmSetupIntentResult
  >;
  confirmPlatformPayDeferred(
    params: UnsafeObject<PlatformPay.ConfirmParams>,
    isPaymentIntent: boolean,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<
    PlatformPay.ConfirmPaymentResult | PlatformPay.ConfirmSetupIntentResult
  >;
  platformPayIntentCreationCallback(
    result: UnsafeObject<PaymentSheet.IntentCreationCallbackParams>
  ): Promise<void>;
  configureOrderTracking(
    orderTypeIdentifier: string,
    orderIdentifier: string,
    webServiceUrl: string,
    authenticationToken: string
  ): Promise<void>;
  initCustomerSheet(
    params: UnsafeObject<CustomerSheetInitParams>,
    customerAdapterOverrides: UnsafeObject<{
      [Property in keyof CustomerAdapter]: boolean;
    }>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CustomerSheetInitResult>;
  presentCustomerSheet(
    params: UnsafeObject<CustomerSheetPresentParams>
  ): Promise<CustomerSheetResult>;
  retrieveCustomerSheetPaymentOptionSelection(): Promise<CustomerSheetResult>;
  presentAddressSheet(
    params: UnsafeObject<Record<string, unknown>>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<AddressSheetResult>;
  dismissAddressSheet(): Promise<void>;
  customerAdapterFetchPaymentMethodsCallback(
    paymentMethods: ReadonlyArray<Object>
  ): Promise<void>;
  customerAdapterAttachPaymentMethodCallback(
    paymentMethod: Object
  ): Promise<void>;
  customerAdapterDetachPaymentMethodCallback(
    paymentMethod: Object
  ): Promise<void>;
  customerAdapterSetSelectedPaymentOptionCallback(): Promise<void>;
  customerAdapterFetchSelectedPaymentOptionCallback(
    paymentOption: string | null
  ): Promise<void>;
  customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
    clientSecret: string
  ): Promise<void>;
  clientSecretProviderSetupIntentClientSecretCallback(
    setupIntentClientSecret: string
  ): Promise<void>;
  clientSecretProviderCustomerSessionClientSecretCallback(
    customerSessionClientSecret: UnsafeObject<{
      requestId: string;
      customerId?: string;
      clientSecret?: string;
      error?: string;
    }>
  ): Promise<void>;
  createEmbeddedPaymentElement(
    intentConfig: UnsafeObject<IntentConfiguration>,
    configuration: UnsafeObject<EmbeddedPaymentElementConfiguration>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<void>;
  confirmEmbeddedPaymentElement(
    viewTag: CodegenTypes.Int32
  ): Promise<EmbeddedPaymentElementResult>;
  updateEmbeddedPaymentElement(
    intentConfig: UnsafeObject<IntentConfiguration>
  ): Promise<UnsafeObject<any> | null>;
  clearEmbeddedPaymentOption(viewTag: CodegenTypes.Int32): Promise<void>;

  setFinancialConnectionsForceNativeFlow(enabled: boolean): Promise<void>;

  openAuthenticatedWebView(
    id: string,
    url: string
  ): Promise<{ url?: string } | null>;

  downloadAndShareFile(
    url: string,
    filename?: string | null
  ): Promise<{ success: boolean; error?: string }>;
  authWebViewDeepLinkHandled(id: string): Promise<void>;

  storeStripeConnectDeepLink(url: string): Promise<void>;
  pollAndClearPendingStripeConnectUrls(): Promise<string[]>;

  // LinkController - Private Preview

  /** @PrivatePreview */
  initLinkController(
    params: UnsafeObject<LinkController.Configuration>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<UnsafeObject<LinkController.InitResult>>;

  /** @PrivatePreview */
  presentLinkController(): Promise<UnsafeObject<LinkController.PresentResult>>;

  /** @PrivatePreview */
  confirmLinkControllerSetupIntent(
    params: UnsafeObject<{ clientSecret: string }>
  ): Promise<UnsafeObject<LinkController.ConfirmSetupIntentResult>>;

  // Checkout Session - Private Preview

  /** @CheckoutSessionPrivatePreview */
  createCheckout(
    params: UnsafeObject<CheckoutCreateOptions>,
    controllerId: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CheckoutCreateResult>;

  /** @CheckoutSessionPrivatePreview */
  clearCheckoutLocalCustomerData(): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  updateCheckoutEmail(
    controllerId: string,
    email: string | null
  ): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  updateCheckoutShippingAddress(
    controllerId: string,
    params: UnsafeObject<CheckoutElements.UpdateShippingAddressParams>
  ): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  applyCheckoutPromotionCode(
    controllerId: string,
    promotionCode: string
  ): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  removeCheckoutPromotionCode(controllerId: string): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  clearCheckoutPaymentOption(controllerId: string): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  confirmCheckout(
    controllerId: string
  ): Promise<UnsafeObject<CheckoutElements.Result>>;

  /** @CheckoutSessionPrivatePreview */
  presentCheckoutPaymentElement(controllerId: string): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  presentCheckoutShippingAddressElement(controllerId: string): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  destroyCheckout(controllerId: string): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  runCheckoutServerUpdate(
    controllerId: string,
    operationId: string
  ): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  completeCheckoutServerUpdate(
    controllerId: string,
    operationId: string,
    error: string | null
  ): Promise<void>;

  // Events
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripePayments');
