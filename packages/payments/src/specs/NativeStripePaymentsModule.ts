import { type TurboModule, TurboModuleRegistry } from 'react-native';
import type {
  CheckoutElements,
  ConfirmPaymentResult,
  ConfirmPaymentSheetPaymentResult,
  ConfirmSetupIntentResult,
  CreatePaymentMethodResult,
  CreateTokenForCVCUpdateResult,
  CreateTokenResult,
  HandleNextActionForSetupResult,
  HandleNextActionResult,
  InitPaymentSheetResult,
  PaymentIntent,
  PaymentMethod,
  PaymentSheet,
  PresentPaymentSheetResult,
  RetrievePaymentIntentResult,
  RetrieveSetupIntentResult,
  SetupIntent,
  Token,
} from '@stripe/stripe-react-native';
import type { UnsafeObject } from './utils';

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

export interface Spec extends TurboModule {
  createPaymentMethod(
    params: UnsafeObject<PaymentMethod.CreateParams>,
    options: UnsafeObject<PaymentMethod.CreateOptions>
  ): Promise<CreatePaymentMethodResult>;
  handleNextAction(
    paymentIntentClientSecret: string,
    returnURL?: string | null
  ): Promise<HandleNextActionResult>;
  handleNextActionForSetup(
    setupIntentClientSecret: string,
    returnURL?: string | null
  ): Promise<HandleNextActionForSetupResult>;
  confirmPayment(
    paymentIntentClientSecret: string,
    params: UnsafeObject<PaymentIntent.ConfirmParams> | null,
    options?: UnsafeObject<PaymentIntent.ConfirmOptions>
  ): Promise<ConfirmPaymentResult>;
  confirmSetupIntent(
    paymentIntentClientSecret: string,
    params: UnsafeObject<SetupIntent.ConfirmParams>,
    options: UnsafeObject<SetupIntent.ConfirmOptions>
  ): Promise<ConfirmSetupIntentResult>;
  retrievePaymentIntent(
    clientSecret: string
  ): Promise<RetrievePaymentIntentResult>;
  retrieveSetupIntent(clientSecret: string): Promise<RetrieveSetupIntentResult>;
  createTokenForCVCUpdate(cvc: string): Promise<CreateTokenForCVCUpdateResult>;
  handleURLCallback(url: string): Promise<boolean>;
  createToken(
    params: UnsafeObject<Token.CreateParams>
  ): Promise<CreateTokenResult>;
  initPaymentSheet(
    params: UnsafeObject<PaymentSheet.SetupParams>
  ): Promise<InitPaymentSheetResult>;
  presentPaymentSheet(
    options: UnsafeObject<PaymentSheet.PresentOptions>
  ): Promise<PresentPaymentSheetResult>;
  confirmPaymentSheetPayment(): Promise<ConfirmPaymentSheetPaymentResult>;
  resetPaymentSheetCustomer(): Promise<null>;
  intentCreationCallback(
    result: UnsafeObject<PaymentSheet.IntentCreationCallbackParams>
  ): Promise<void>;
  confirmationTokenCreationCallback(
    result: UnsafeObject<PaymentSheet.IntentCreationCallbackParams>
  ): Promise<void>;
  customPaymentMethodResultCallback(
    result: UnsafeObject<
      PaymentSheet.CustomPaymentMethodResult & { requestId: string }
    >
  ): Promise<void>;

  /** @CheckoutSessionPrivatePreview */
  createCheckout(
    params: UnsafeObject<CheckoutCreateOptions>,
    controllerId: string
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

  /** @PrivatePreview */
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripePayments');
