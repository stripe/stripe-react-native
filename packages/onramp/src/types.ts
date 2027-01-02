import type {
  LinkAppearance,
  PlatformPay,
} from '@stripe/react-native-payments';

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

/**
 * Preview. Postal address used in KYC.
 *
 * @beta
 */
export type Address = {
  city?: string;
  country?: string;
  line1?: string;
  line2?: string;
  postalCode?: string;
  state?: string;
};

/**
 * Preview. Date of birth for KYC. For example, March 31st, 1975 is
 * `{ day: 31, month: 3, year: 1975 }`.
 *
 * @beta
 */
export type DateOfBirth = {
  /** Day of month. */
  day: number;
  /** Month of year (1-12). */
  month: number;
  /** Full year (e.g., 1975). */
  year: number;
};

/**
 * Preview. Government ID type for KYC.
 *
 * - `social_security_number`: United States Social Security Number.
 * - `ca_sin`: Canadian Social Insurance Number.
 * - `co_nit`: Colombian Tax Identification Number.
 * - `ph_tin`: Philippines Taxpayer Identification Number.
 *
 * @beta
 */
export type IdType = 'social_security_number' | 'ca_sin' | 'co_nit' | 'ph_tin';

/**
 * Preview. KYC fields collected so far. All fields are optional at the
 * transport layer. `idNumber` may be required depending on the region and its
 * regulations (for the US, this is the SSN).
 *
 * @beta
 */
export type KycInfo = {
  /** Wallet email for Link registration or UI prefill. Not submitted by attachKycInfo. */
  email?: string;
  /** Wallet phone normalized to E.164, when possible. Suitable for Link registration; not submitted by attachKycInfo. */
  phone?: string;
  /** Original wallet phone for display or correction. Do not pass to registration without validating E.164. Not submitted by attachKycInfo. */
  rawPhone?: string;
  /** Customer’s first name, if collected. */
  firstName?: string;
  /** Customer’s last name, if collected. */
  lastName?: string;
  /** Government ID number (e.g., SSN for US). May be required by region. */
  idNumber?: string;
  /** Type of the provided ID number. Defaults to 'social_security_number'. */
  idType?: IdType;
  /** Customer’s date of birth, if collected. */
  dateOfBirth?: DateOfBirth;
  /** Customer’s address, if collected. */
  address?: Address;
  /** Two-letter ISO 3166-1 alpha-2 code for the country where the customer was born. */
  birthCountry?: string;
  /** City where the customer was born. */
  birthCity?: string;
  /** Two-letter ISO 3166-1 alpha-2 codes for the customer's nationalities. */
  nationalities?: string[];
};

/**
 * Preview. Compliance identifier type.
 *
 * @beta
 */
export type ComplianceIdentifierType = string;

/**
 * Preview. Regulation that requires a compliance identifier.
 *
 * @beta
 */
export type ComplianceRegulation = 'eu_carf' | 'eu_mica';

/**
 * Preview. A compliance identifier to submit.
 *
 * @beta
 */
export type ComplianceIdentifier = {
  /** The type of identifier provided. */
  type: ComplianceIdentifierType;
  /** The identifier value. */
  value: string;
};

/**
 * Preview. A compliance identifier the customer still needs to provide.
 *
 * @beta
 */
export type ComplianceIdentifierRequirement = {
  /** The type of identifier required. */
  type: ComplianceIdentifierType;
  /** The regulation requiring this identifier. */
  regulation: ComplianceRegulation;
};

/**
 * Preview. Alternative identifier types that may satisfy a requirement.
 *
 * @beta
 */
export type ComplianceIdentifierAlternativeGroup = {
  /** The original identifier types required. */
  originalMissingIdentifiers: ComplianceIdentifierType[];
  /** Alternative identifier types that may satisfy the original requirement. */
  alternativeMissingIdentifiers: ComplianceIdentifierType[];
};

/**
 * Preview. Compliance identifiers a customer still needs to provide.
 *
 * @beta
 */
export type ComplianceIdentifierRequirements = {
  /** Required identifier types and the regulations requiring them. */
  identifiers: ComplianceIdentifierRequirement[];
  /** Alternative identifier groups that may satisfy one or more requirements. */
  alternatives: ComplianceIdentifierAlternativeGroup[];
  /**
   * Whether at least one CRS/CARF tax identification number still needs to be
   * collected.
   */
  carfTinRequired: boolean;
};

/**
 * Preview. Result of `submitIdentifiers`.
 *
 * @beta
 */
export type SubmitIdentifiersSuccess = ComplianceIdentifierRequirements & {
  /**
   * Whether all required MiCA identifiers and CRS/CARF tax identification
   * numbers have been submitted.
   */
  completed: boolean;
  /** Submitted identifier types whose values were invalid. */
  invalidIdentifiers: ComplianceIdentifierType[];
};

/**
 * Preview. Result of `presentKycInfoVerification`.
 *
 * @beta
 */
export type PresentKycInfoVerificationResult =
  | { status: 'confirmed' }
  | {
      status: 'updateAddress';
      updateAddress: (
        address: Address
      ) => Promise<PresentKycInfoVerificationResult>;
    };

/**
 * Preview. Result of `fulfillKycRequirements`.
 *
 * @beta
 */
export type FulfillKycRequirementsSuccess = {
  status: 'submitted' | 'pendingVerification' | 'notRequired';
};

/**
 * Preview. Result of the terms calls.
 *
 * @beta
 */
export type PartnerTermsSuccess = {
  status: 'accepted' | 'notRequired';
};

/**
 * Preview. Supported crypto networks for wallet address registration.
 *
 * @beta
 */
export enum CryptoNetwork {
  bitcoin = 'bitcoin',
  ethereum = 'ethereum',
  solana = 'solana',
  polygon = 'polygon',
  stellar = 'stellar',
  avalanche = 'avalanche',
  base = 'base',
  aptos = 'aptos',
  optimism = 'optimism',
  worldchain = 'worldchain',
  xrpl = 'xrpl',
  sui = 'sui',
  arbitrum = 'arbitrum',
  tempo = 'tempo',
  celo = 'celo',
}

/**
 * Preview. Wallet address and network to register.
 *
 * @beta
 */
export type RegisterWalletAddressParams = {
  walletAddress: string;
  network: CryptoNetwork;
};

/**
 * Preview. A short-lived challenge used to prove ownership of a wallet.
 *
 * @beta
 */
export type WalletOwnershipChallenge = {
  challengeId: string;
  walletAddress: string;
  network: CryptoNetwork;
  message: string;
  expiresAt: string;
};

/**
 * Preview. A registered crypto consumer wallet.
 *
 * @beta
 */
export type CryptoConsumerWallet = {
  id: string;
  walletAddress: string;
  network: CryptoNetwork;
  verifiedOwnership: boolean;
};

/**
 * Preview. Samsung Pay parameters for `collectPaymentMethod`. Android only.
 *
 * @beta
 */
export type OnrampSamsungPayParams = {
  currencyCode: string;
  /** Amount in the currency's smallest unit. */
  amount: number;
  orderNumber: string;
};

/**
 * Preview. Google Pay parameters for `collectPaymentMethod`. Android only.
 * Native reads `currencyCode`, `amount`, `label`, and `transactionId`.
 *
 * @beta
 */
export type OnrampGooglePayParams = Pick<
  PlatformPay.GooglePayBaseParams,
  'currencyCode' | 'label'
> & {
  /** Amount in the currency's smallest unit. */
  amount: number;
  transactionId?: string;
};

/**
 * Preview. Apple Pay and Google Pay parameters for `collectPaymentMethod`.
 *
 * @beta
 */
export type OnrampPlatformPayParams = {
  googlePay?: OnrampGooglePayParams;
  samsungPay?: OnrampSamsungPayParams;
  applePay?: PlatformPay.ApplePayBaseParams &
    PlatformPay.ApplePayPaymentMethodParams;
};

/**
 * Preview. Display data for a selected payment method.
 *
 * @beta
 */
export type PaymentMethodDisplayData = {
  icon: string;
  label: string;
  sublabel?: string;
  type: 'Card' | 'BankAccount' | 'ApplePay' | 'GooglePay' | 'SamsungPay';
};

/**
 * Preview. Result of `collectPaymentMethod`.
 *
 * @beta
 */
export type CollectPaymentMethodSuccess = {
  displayData: PaymentMethodDisplayData;
  kycInfo?: KycInfo;
  createCryptoPaymentToken: () => Promise<string>;
};

/**
 * Preview. Card or bank details used to look up display data.
 *
 * @beta
 */
export type CryptoPaymentToken =
  | {
      card: {
        brand: string;
        funding: string;
        last4: string;
      };
    }
  | {
      us_bank_account: {
        bank_name?: string | null;
        last4: string;
      };
    };
