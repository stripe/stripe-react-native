import type { LinkAppearance } from '@stripe/react-native-payments';

/**
 * Preview. Card brands accepted in Onramp Link or Google Pay.
 *
 * @beta
 */
export type CardBrandAcceptance =
  | { filter: 'all' }
  | { filter: 'allowed'; brands: string[] }
  | { filter: 'disallowed'; brands: string[] };

/**
 * Preview. Google Pay configuration for Onramp.
 *
 * @beta
 */
export type GooglePayConfig = {
  /** Whether to use the test environment. Defaults to false. */
  testEnv?: boolean;
  /** Two-letter ISO 3166-1 alpha-2 country code of the merchant. */
  merchantCountryCode: string;
  /** Merchant name displayed in the Google Pay sheet. */
  merchantName: string;
  /** Set to true to request an email address. Defaults to false. */
  isEmailRequired?: boolean;
  /** Set to false if you don't support credit cards. Defaults to true. */
  allowCreditCards?: boolean;
  /** Whether an existing payment method is required. Defaults to true. */
  existingPaymentMethodRequired?: boolean;
  /** Billing address collection configuration. */
  billingAddressConfig?: {
    /** Whether a billing address is required. Defaults to false. */
    isRequired?: boolean;
    /** Format of the billing address. Defaults to 'Min'. */
    format?: 'Min' | 'Full';
    /** Whether a phone number is required. Defaults to false. */
    isPhoneNumberRequired?: boolean;
  };
};

/**
 * Preview. Samsung Pay configuration for Onramp. Android only.
 *
 * The Android application must include Samsung Pay SDK 2.22.00 at runtime.
 * Stripe Android does not package the Samsung Pay SDK transitively.
 *
 * @beta
 */
export type SamsungPayConfig = {
  /**
   * Request billing address and available name, email, and phone for prefill.
   * Defaults to false.
   */
  collectContactInformation?: boolean;
  /** Samsung Pay in-app service ID assigned to the merchant. */
  serviceId: string;
  /** Optional merchant identifier supplied to Samsung Pay. */
  merchantId?: string;
  /** Optional merchant name supplied to Samsung Pay. */
  merchantName?: string;
};

/**
 * Preview. Options for `createOnramp`.
 *
 * @beta
 */
export type CreateOnrampOptions = {
  /** Merchant name to display in Stripe-provided UI. Android only. */
  merchantDisplayName: string;
  /** Appearance overrides for Stripe-provided UI used during onramp. */
  appearance?: LinkAppearance;
  /** The identifier of the Stripe crypto customer object. */
  cryptoCustomerId?: string;
  /**
   * Two-letter ISO 3166-1 alpha-2 country code used to help select a merchant of
   * record before the customer has an established KYC region. An established KYC
   * region takes precedence. Omit when the country is unknown.
   */
  countryHint?: string;
  /**
   * Card brands accepted when collecting cards through Link in passthrough mode.
   * Defaults to accepting all supported brands. This filtering is client-side only.
   */
  linkCardBrandAcceptance?: CardBrandAcceptance;
  /**
   * Card brands accepted when collecting cards through Google Pay. Android only.
   * Defaults to accepting all supported brands. This filtering is client-side only
   * and is independent of `linkCardBrandAcceptance`.
   */
  googlePayCardBrandAcceptance?: CardBrandAcceptance;
  /** Google Pay configuration. Required on Android to enable Google Pay. */
  googlePay?: GooglePayConfig;
  /** Samsung Pay configuration. Required on Android to enable Samsung Pay. */
  samsungPay?: SamsungPayConfig;
  /** Returns a Link auth intent id from your server, for `authorize` and for a retry after an auth error. */
  getAuthIntentId?: () => Promise<string>;
};

/**
 * Preview. Link user registration fields.
 *
 * @beta
 */
export type LinkUserInfo = {
  /** The user's email address. */
  email: string;
  /** The user's phone in E.164 format (e.g., +12125551234). */
  phone: string;
  /** Two-letter country code (ISO 3166-1 alpha-2). */
  country: string;
  /** Full name of the user. Recommended for non-US users. */
  fullName?: string;
};

/**
 * Preview. Result of `authorize` and `refreshLinkAuth`.
 *
 * @beta
 */
export type AuthorizeSuccess =
  | { status: 'consented'; customerId: string }
  | { status: 'denied' };

/**
 * Preview. Live Onramp session.
 *
 * @beta
 */
export type OnrampSession = {
  readonly status: 'ready' | 'destroyed';
  destroy(): Promise<void>;
};
