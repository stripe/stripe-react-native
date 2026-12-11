import {
  type CodegenTypes,
  type TurboModule,
  TurboModuleRegistry,
} from 'react-native';
import type { StripeErrorPayload } from '@stripe/react-native-core';
import type {
  CheckoutCreateOptions,
  CheckoutNativeResult,
  CheckoutSession,
  UpdateShippingAddressParams,
} from '../checkout/types';
import type {
  LinkControllerConfiguration,
  LinkControllerConfirmSetupIntentResult,
  LinkControllerInitResult,
  LinkControllerPresentResult,
} from '../link/types';
import type { CustomerAdapter } from '../types/customerSheet';
import type { EmbeddedPaymentElementResult } from '../types/embeddedPaymentElement';
import type {
  ConfirmPaymentResult,
  ConfirmSetupIntentResult,
  CreatePaymentMethodResult,
  CreateTokenForCVCUpdateResult,
  CreateTokenResult,
  CustomerSheetInitParams,
  CustomerSheetNativeResult,
  CustomerSheetPresentParams,
  EmbeddedPaymentElementConfiguration,
  HandleNextActionForSetupResult,
  HandleNextActionResult,
  NativeIntentConfiguration,
  OpenApplePaySetupResult,
  RetrievePaymentIntentResult,
  RetrieveSetupIntentResult,
} from '../types/nativeSpec';
import type * as PaymentIntent from '../types/paymentIntent';
import type * as PaymentMethod from '../types/paymentMethod';
import type * as PaymentSheet from '../types/paymentSheetBridge';
import type {
  NativeEnvelope,
  PresentPaymentSheetNativeResult,
} from '../paymentSheet';
import type * as PlatformPay from '../types/platformPay';
import type * as SetupIntent from '../types/setupIntent';
import type { Token } from '../types/token';
import type { NativeCallClient, UnsafeObject } from './codegenTypes';

export type { CheckoutCreateOptions };

type SheetFailure = StripeErrorPayload<'Failed' | 'Canceled'>;

type CustomerSheetInitResult = UnsafeObject<{
  error?: SheetFailure;
}>;

type CheckoutCreateResult = UnsafeObject<{
  session: CheckoutSession;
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
  ): Promise<NativeEnvelope>;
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
  ): Promise<PresentPaymentSheetNativeResult>;
  confirmPaymentSheetPayment(
    options?: UnsafeObject<{ confirmSurfaceId?: string }> | null
  ): Promise<NativeEnvelope>;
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
  ): Promise<CustomerSheetNativeResult>;
  retrieveCustomerSheetPaymentOptionSelection(): Promise<CustomerSheetNativeResult>;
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
  customerAdapterCallbackFailed(
    callback: string,
    message: string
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
    intentConfig: UnsafeObject<NativeIntentConfiguration>,
    configuration: UnsafeObject<EmbeddedPaymentElementConfiguration>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<void>;
  confirmEmbeddedPaymentElement(
    viewTag: CodegenTypes.Int32,
    confirmSurfaceId: string | null
  ): Promise<EmbeddedPaymentElementResult>;
  updateEmbeddedPaymentElement(
    intentConfig: UnsafeObject<
      NativeIntentConfiguration & { confirmSurfaceId?: string }
    >
  ): Promise<UnsafeObject<any> | null>;
  clearEmbeddedPaymentOption(
    viewTag: CodegenTypes.Int32,
    confirmSurfaceId: string | null
  ): Promise<void>; // LinkController - Private Preview

  /** @PrivatePreview */
  initLinkController(
    params: UnsafeObject<LinkControllerConfiguration>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<UnsafeObject<LinkControllerInitResult>> /** @PrivatePreview */;
  presentLinkController(): Promise<
    UnsafeObject<LinkControllerPresentResult>
  > /** @PrivatePreview */;
  confirmLinkControllerSetupIntent(
    params: UnsafeObject<{ clientSecret: string }>
  ): Promise<UnsafeObject<LinkControllerConfirmSetupIntentResult>>; // Checkout Session - Private Preview

  /** @CheckoutSessionPrivatePreview */
  createCheckout(
    params: UnsafeObject<CheckoutCreateOptions>,
    controllerId: string,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<CheckoutCreateResult> /** @CheckoutSessionPrivatePreview */;
  clearCheckoutLocalCustomerData(): Promise<void> /** @CheckoutSessionPrivatePreview */;
  updateCheckoutEmail(
    controllerId: string,
    email: string | null
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  updateCheckoutShippingAddress(
    controllerId: string,
    params: UnsafeObject<UpdateShippingAddressParams>
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  applyCheckoutPromotionCode(
    controllerId: string,
    promotionCode: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  removeCheckoutPromotionCode(
    controllerId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  clearCheckoutPaymentOption(
    controllerId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  confirmCheckout(
    controllerId: string
  ): Promise<
    UnsafeObject<CheckoutNativeResult>
  > /** @CheckoutSessionPrivatePreview */;
  presentCheckoutPaymentElement(
    controllerId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  presentCheckoutShippingAddressElement(
    controllerId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  destroyCheckout(
    controllerId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  runCheckoutServerUpdate(
    controllerId: string,
    operationId: string
  ): Promise<void> /** @CheckoutSessionPrivatePreview */;
  completeCheckoutServerUpdate(
    controllerId: string,
    operationId: string,
    error: string | null
  ): Promise<void>; // Events
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripePayments');
