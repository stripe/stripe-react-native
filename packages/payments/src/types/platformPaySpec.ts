import type { Result as PaymentIntent } from './paymentIntent';
import type { Result as PaymentMethod } from './paymentMethod';
import type { Result as SetupIntent } from './setupIntent';
import type { Result as Token } from './token';
import type { StripeError } from './stripeError';
import type {
  ApplePayBaseParams,
  ApplePayConfirmParams,
  GooglePayBaseParams,
  ShippingContact,
} from './platformPay';

export * from './platformPay';

export enum PlatformPayError {
  Canceled = 'Canceled',
  Failed = 'Failed',
  Unknown = 'Unknown',
}

export type ConfirmParams = {
  /** Defines Google Pay behavior. Android only. */
  googlePay?: GooglePayBaseParams;
  /** Defines Apple Pay behavior. iOS only. */
  applePay?: ApplePayBaseParams & ApplePayConfirmParams;
};

/** Android only. */
export type IsGooglePaySupportedParams = {
  /** Set to true to run in a test environment with relaxed application / merchant requirements. This environment is suggested for early development and for easily testing SDK. Defaults to false. */
  testEnv?: boolean;
  /**
   * If `true`, Google Pay is considered ready if the customer's Google Pay wallet
   * has an existing payment method. Defaults to false.
   */
  existingPaymentMethodRequired?: boolean;
};

export type PaymentMethodResult =
  | {
      paymentMethod: PaymentMethod;
      shippingContact?: ShippingContact;
      error?: undefined;
    }
  | {
      paymentMethod?: undefined;
      shippingContact?: undefined;
      error: StripeError<PlatformPayError>;
    };

export type TokenResult =
  | {
      token: Token;
      shippingContact?: ShippingContact;
      error?: undefined;
    }
  | {
      token?: undefined;
      shippingContact?: undefined;
      error: StripeError<PlatformPayError>;
    };

export type ConfirmPaymentResult =
  | {
      paymentIntent: PaymentIntent;
      error?: StripeError<PlatformPayError>;
    }
  | {
      paymentIntent?: undefined;
      error: StripeError<PlatformPayError>;
    };

export type ConfirmSetupIntentResult =
  | {
      setupIntent: SetupIntent;
      error?: StripeError<PlatformPayError>;
    }
  | {
      setupIntent?: undefined;
      error: StripeError<PlatformPayError>;
    };
