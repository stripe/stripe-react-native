import {
  type CodegenTypes,
  type TurboModule,
  TurboModuleRegistry,
} from 'react-native';
import type { CheckoutElements } from '../types/checkoutElements';
import type {
  CustomerAdapter,
  CustomerSheetInitParams,
  CustomerSheetPresentParams,
  CustomerSheetResult,
} from '../types/customerSheetInit';
import type {
  EmbeddedPaymentElementConfiguration,
  EmbeddedPaymentElementResult,
} from '../types/embeddedPaymentElementConfiguration';
import type * as LinkController from '../types/linkControllerNamespace';
import type * as ConfirmationToken from '../types/confirmationToken';
import type * as PaymentIntent from '../types/paymentIntent';
import type * as PaymentMethod from '../types/paymentMethod';
import type * as PaymentSheet from '../types/paymentSheetTypes';
import type * as PlatformPay from '../types/platformPaySpec';
import type * as SetupIntent from '../types/setupIntent';
import type * as Token from '../types/token';
import type {
  ConfirmPaymentResult,
  ConfirmPaymentSheetPaymentResult,
  ConfirmSetupIntentResult,
  CreatePaymentMethodResult,
  CreateTokenForCVCUpdateResult,
  CreateTokenResult,
  HandleNextActionForSetupResult,
  HandleNextActionResult,
  InitPaymentSheetResult,
  PresentPaymentSheetResult,
  RetrievePaymentIntentResult,
  RetrieveSetupIntentResult,
} from '../types/nativeResults';
import type { IntentConfiguration } from '../types/paymentSheetTypes';
import type { CustomerSheetError, StripeError } from '../types/stripeError';
import type { UnsafeObject } from './utils';

type NativeCallClient = {
  publishableKey: string;
  stripeAccountId?: string;
  merchantIdentifier?: string;
  urlScheme?: string;
};

type CheckoutCreateOptions = Omit<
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

type CustomerSheetInitResult = UnsafeObject<{
  error?: StripeError<CustomerSheetError>;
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
  createTokenForCVCUpdate(
    cvc: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CreateTokenForCVCUpdateResult>;
  handleURLCallback(url: string): Promise<boolean>;
  createToken(
    params: UnsafeObject<Token.CreateParams>
  ): Promise<CreateTokenResult>;
  initPaymentSheet(
    params: UnsafeObject<PaymentSheet.SetupParams & { sheetId?: string }>
  ): Promise<InitPaymentSheetResult>;
  presentPaymentSheet(
    options: UnsafeObject<PaymentSheet.PresentOptions & { sheetId?: string }>
  ): Promise<PresentPaymentSheetResult>;
  confirmPaymentSheetPayment(
    sheetId?: string | null
  ): Promise<ConfirmPaymentSheetPaymentResult>;
  resetPaymentSheetCustomer(): Promise<null>;
  intentCreationCallback(
    result: UnsafeObject<
      PaymentSheet.IntentCreationCallbackParams & { requestId?: string }
    >
  ): Promise<void>;
  confirmationTokenCreationCallback(
    result: UnsafeObject<
      PaymentSheet.IntentCreationCallbackParams & { requestId?: string }
    >
  ): Promise<void>;
  customPaymentMethodResultCallback(
    result: UnsafeObject<
      PaymentSheet.CustomPaymentMethodResult & { requestId: string }
    >
  ): Promise<void>;
  configureOrderTracking(
    orderTypeIdentifier: string,
    orderIdentifier: string,
    webServiceUrl: string,
    authenticationToken: string
  ): Promise<void>;

  readonly onConfirmHandlerCallback: CodegenTypes.EventEmitter<{
    sheetId: string;
    requestId: string;
    paymentMethod: UnsafeObject<PaymentMethod.Result>;
    shouldSavePaymentMethod: boolean;
  }>;
  readonly onConfirmationTokenHandlerCallback: CodegenTypes.EventEmitter<{
    sheetId: string;
    requestId: string;
    confirmationToken: UnsafeObject<ConfirmationToken.Result>;
  }>;
  readonly onCustomPaymentMethodConfirmHandlerCallback: CodegenTypes.EventEmitter<{
    sheetId: string;
    requestId: string;
    customPaymentMethod: UnsafeObject<PaymentSheet.CustomPaymentMethod>;
    billingDetails: Object | null;
  }>;
  readonly onOrderTrackingCallback: CodegenTypes.EventEmitter<{
    sheetId: string;
  }>;
  readonly checkoutControllerDidUpdate: CodegenTypes.EventEmitter<
    UnsafeObject<{
      controllerId: string;
      status: string;
      session: Object;
    }>
  >;
  readonly checkoutServerUpdateRequested: CodegenTypes.EventEmitter<{
    controllerId: string;
    operationId: string;
  }>;
  readonly checkoutExpressCheckoutDidComplete: CodegenTypes.EventEmitter<
    UnsafeObject<{
      controllerId: string;
      result: Object;
    }>
  >;
  readonly checkoutControllerDidSelectPaymentOption: CodegenTypes.EventEmitter<{
    controllerId: string;
  }>;

  readonly onCustomerAdapterFetchPaymentMethodsCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  readonly onCustomerAdapterAttachPaymentMethodCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethodId: string;
  }>;
  readonly onCustomerAdapterDetachPaymentMethodCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethodId: string;
  }>;
  readonly onCustomerAdapterSetSelectedPaymentOptionCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentOption: string | null;
  }>;
  readonly onCustomerAdapterFetchSelectedPaymentOptionCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  readonly onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  readonly onCustomerSessionProviderSetupIntentClientSecret: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  readonly onCustomerSessionProviderCustomerSessionClientSecret: CodegenTypes.EventEmitter<{
    requestId: string;
  }>;
  readonly onEmbeddedPaymentElementDidUpdateHeight: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
    height: number;
  }>;
  readonly onEmbeddedPaymentElementDidUpdatePaymentOption: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
    paymentOption: Object | null;
  }>;
  readonly onEmbeddedPaymentElementLoadingFailed: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
    message: string;
  }>;
  readonly onEmbeddedPaymentElementConfirmComplete: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
    status: string;
    error?: string;
  }>;
  readonly onEmbeddedPaymentElementUpdateComplete: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
    status: string;
    message?: string;
  }>;
  readonly onEmbeddedPaymentElementRowSelectionImmediateAction: CodegenTypes.EventEmitter<{
    confirmSurfaceId: string;
  }>;

  /** @CheckoutSessionPrivatePreview */
  createCheckout(
    params: UnsafeObject<CheckoutCreateOptions>,
    controllerId: string,
    client?: UnsafeObject<NativeCallClient> | null,
    usesTypedEvents?: boolean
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

  initCustomerSheet(
    params: UnsafeObject<CustomerSheetInitParams>,
    customerAdapterOverrides: UnsafeObject<{
      [Property in keyof CustomerAdapter]: boolean;
    }>,
    client?: UnsafeObject<NativeCallClient> | null,
    usesTypedEvents?: boolean
  ): Promise<CustomerSheetInitResult>;
  presentCustomerSheet(
    params: UnsafeObject<CustomerSheetPresentParams>
  ): Promise<CustomerSheetResult>;
  retrieveCustomerSheetPaymentOptionSelection(): Promise<CustomerSheetResult>;
  customerSheetRequestCallback(
    response: UnsafeObject<{
      requestId: string;
      error?: string;
      paymentMethods?: ReadonlyArray<Object>;
      paymentMethod?: Object;
      paymentOption?: string | null;
      clientSecret?: string;
    }>
  ): Promise<void>;
  clientSecretProviderCustomerSessionClientSecretCallback(
    customerSessionClientSecret: UnsafeObject<{
      requestId: string;
      customerId?: string;
      clientSecret?: string;
      error?: string;
    }>
  ): Promise<void>;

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
    params: UnsafeObject<{ clientSecret: string }>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<UnsafeObject<LinkController.ConfirmSetupIntentResult>>;

  /** @PrivatePreview */
  destroyLinkController(): Promise<void>;

  createEmbeddedPaymentElement(
    intentConfig: UnsafeObject<IntentConfiguration>,
    configuration: UnsafeObject<EmbeddedPaymentElementConfiguration>
  ): Promise<void>;
  confirmEmbeddedPaymentElement(
    viewTag: CodegenTypes.Int32,
    confirmSurfaceId: string | null
  ): Promise<EmbeddedPaymentElementResult>;
  updateEmbeddedPaymentElement(
    intentConfig: UnsafeObject<IntentConfiguration>
  ): Promise<UnsafeObject<any> | null>;
  clearEmbeddedPaymentOption(
    viewTag: CodegenTypes.Int32,
    confirmSurfaceId: string | null
  ): Promise<void>;

  isPlatformPaySupported(
    params: UnsafeObject<{ googlePay?: PlatformPay.IsGooglePaySupportedParams }>
  ): Promise<boolean>;
  createPlatformPayPaymentMethod(
    params: UnsafeObject<PlatformPay.PaymentMethodParams>,
    usesDeprecatedTokenFlow: boolean,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<PlatformPay.PaymentMethodResult | PlatformPay.TokenResult>;
  presentPlatformPay(
    params: UnsafeObject<Object>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<UnsafeObject<{ error?: Object }>>;
  platformPayIntentCreationCallback(
    result: UnsafeObject<{
      requestId: string;
      clientSecret?: string;
      error?: { code: string; message: string; localizedMessage: string };
    }>
  ): Promise<void>;
  platformPaySheetUpdateCallback(
    result: UnsafeObject<{
      requestId: string;
      cartItems?: ReadonlyArray<Object>;
      shippingMethods?: ReadonlyArray<Object>;
      errors?: ReadonlyArray<Object>;
      failed?: boolean;
    }>
  ): Promise<void>;
  openApplePaySetup(): Promise<void>;
  dismissPlatformPay(): Promise<boolean>;
  updatePlatformPaySheet(
    summaryItems: ReadonlyArray<UnsafeObject<PlatformPay.CartSummaryItem>>,
    shippingMethods: ReadonlyArray<UnsafeObject<PlatformPay.ShippingMethod>>,
    errors: ReadonlyArray<PlatformPay.ApplePaySheetError>
  ): Promise<void>;
  confirmPlatformPay(
    clientSecret: string,
    params: UnsafeObject<PlatformPay.ConfirmParams>,
    isPaymentIntent: boolean
  ): Promise<
    PlatformPay.ConfirmPaymentResult | PlatformPay.ConfirmSetupIntentResult
  >;

  readonly onPlatformPayConfirmHandlerCallback: CodegenTypes.EventEmitter<{
    requestId: string;
    paymentMethod: UnsafeObject<PaymentMethod.Result>;
  }>;
  readonly onPlatformPayShippingContactSelected: CodegenTypes.EventEmitter<{
    requestId: string;
    shippingContact: Object;
  }>;
  readonly onPlatformPayShippingMethodSelected: CodegenTypes.EventEmitter<{
    requestId: string;
    shippingMethod: Object;
  }>;
  readonly onPlatformPayCouponCodeEntered: CodegenTypes.EventEmitter<{
    requestId: string;
    couponCode: string;
  }>;
  readonly onPlatformPayOrderTracking: CodegenTypes.EventEmitter<void>;

  /** @PrivatePreview */
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripePayments');
