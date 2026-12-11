import type {
  ApplePayBaseParams,
  ApplePayPaymentMethodParams,
  CardBrand,
  LinkAppearance,
} from '@stripe/react-native-payments';

export type {
  ApplePayBaseParams,
  ApplePayPaymentMethodParams,
  CardBrand,
  LinkAppearance,
};

/**
 * Preview. Card brands a client-side filter can name. Discover includes the
 * Discover Global Network (Discover, Diners, JCB, UnionPay, Elo).
 */
export type CardBrandCategory = 'visa' | 'mastercard' | 'amex' | 'discover';

/**
 * Preview. Client-side card brand filter. Defaults to accepting every brand
 * Stripe supports when the field is omitted.
 */
export type CardBrandAcceptance =
  | {
      /** Accept every card brand Stripe supports. */
      filter: 'all';
    }
  | {
      /**
       * Accept only these brands. A brand that is not a
       * {@link CardBrandCategory} is blocked.
       */
      filter: 'allowed';
      brands: CardBrandCategory[];
    }
  | {
      /**
       * Accept every brand except these. A brand that is not a
       * {@link CardBrandCategory} is accepted.
       */
      filter: 'disallowed';
      brands: CardBrandCategory[];
    };

/** Preview. Google Pay configuration for Onramp payment collection on Android. */
export type GooglePayConfig = {
  /** Use the Google Pay test environment. Defaults to `false`. */
  testEnv?: boolean;
  /** ISO 3166-1 alpha-2 country code of the merchant. */
  merchantCountryCode: string;
  /** Merchant name shown in the Google Pay sheet. */
  merchantName: string;
  /** Request the payer's email address. */
  isEmailRequired?: boolean;
  /** Allow credit cards. Defaults to `true`. */
  allowCreditCards?: boolean;
  /** Require an existing payment method in the payer's Google Pay wallet. */
  existingPaymentMethodRequired?: boolean;
  /** Billing address collection. */
  billingAddressConfig?: {
    isRequired?: boolean;
    format?: 'Min' | 'Full';
    isPhoneNumberRequired?: boolean;
  };
};

/**
 * Preview. Samsung Pay configuration for Onramp payment collection on
 * Android. The app must include Samsung Pay SDK 2.22.00 at runtime: Stripe
 * Android does not package it.
 */
export type SamsungPayConfig = {
  /** Samsung Pay in-app service id assigned to the merchant. */
  serviceId: string;
  merchantId?: string;
  merchantName?: string;
  /** Card brands customers may select. Omit or pass `[]` for the SDK defaults. */
  allowedCardBrands?: CardBrand[];
  /**
   * Request the billing address and the available name, email, and phone for
   * prefill. Defaults to `false`.
   */
  collectContactInformation?: boolean;
};

/** Preview. Options for {@link createOnramp} and `StripeOnrampProvider`. */
export type CreateOnrampOptions = {
  /** Shown in Stripe-provided UI such as Link and Identity. Used on Android. */
  merchantDisplayName: string;
  /** Colors and primary button styling for Stripe-provided UI. */
  appearance: LinkAppearance;
  /** Existing crypto customer id. */
  cryptoCustomerId?: string;
  /** ISO 3166-1 alpha-2 country hint for Link. */
  countryHint?: string;
  /**
   * Card brands accepted when collecting cards through Link. Defaults to every
   * supported brand. This filtering is client-side only. Configure wallet
   * brands separately with `googlePayCardBrandAcceptance`, or with
   * `applePay.supportedNetworks` on `collectPaymentMethod`.
   */
  linkCardBrandAcceptance?: CardBrandAcceptance;
  /**
   * Card brands accepted when collecting cards through Google Pay. Used on
   * Android. Defaults to every supported brand. This filtering is client-side
   * only and is independent of `linkCardBrandAcceptance`.
   */
  googlePayCardBrandAcceptance?: CardBrandAcceptance;
  /** Google Pay configuration. Used on Android. */
  googlePay?: GooglePayConfig;
  /**
   * Samsung Pay configuration. Used on Android. Without it,
   * {@link isSamsungPaySupported} resolves `false` and `SamsungPay`
   * collection fails.
   */
  samsungPay?: SamsungPayConfig;
  /**
   * Mints a new Link auth intent id on your server. Bound on the session for
   * {@link refreshLinkAuth}, {@link withLinkAuthRetry}, and hook retry.
   */
  getAuthIntentId?: () => Promise<string>;
};

/**
 * Preview. Opaque Onramp session handle. Pass it to the Onramp functions.
 * Only one session is active at a time: creating a session destroys the
 * previous one.
 */
export interface OnrampSession {
  /** `ready` until the session is destroyed. */
  readonly status: 'ready' | 'destroyed';
  /** Destroys the session and removes its listeners. */
  destroy(): Promise<void>;
}

/** Preview. Status of `useOnramp`. */
export type OnrampStatus = 'loading' | 'ready' | 'error' | 'destroyed';

/**
 * Preview. Result of `useOnramp`. When `status` is `ready`, pass the result
 * to the Onramp functions as the session.
 */
export type UseOnrampResult =
  | {
      status: 'ready';
      error: null;
      reload: () => Promise<void>;
      destroy: () => Promise<void>;
    }
  | {
      status: 'loading' | 'destroyed';
      error: null;
      reload: () => Promise<void>;
      destroy: () => Promise<void>;
    }
  | {
      status: 'error';
      error: Error;
      reload: () => Promise<void>;
      destroy: () => Promise<void>;
    };

/** Preview. The session a hook uses when it is passed explicitly. */
export type OnrampSource = OnrampSession | UseOnrampResult;

/** Preview. Status of session and probe hooks. */
export type OnrampProbeStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Preview. Status of action hooks. */
export type OnrampActionStatus = 'idle' | 'pending' | 'completed' | 'error';

/** Preview. Details for registering a new Link user. */
export type LinkUserInfo = {
  email: string;
  /** Phone number in E.164 format, for example `+12125551234`. */
  phone: string;
  /** ISO 3166-1 alpha-2 country code. */
  country: string;
  fullName?: string;
};

/** Preview. Resolution of {@link authorize} and {@link refreshLinkAuth}. */
export type AuthorizeSuccess =
  | { status: 'consented'; customerId: string }
  | { status: 'denied' };

/** Preview. Crypto networks supported for wallet registration. */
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
 * Preview. Wallet passed to {@link registerWalletAddress} and
 * {@link getWalletOwnershipChallenge}.
 */
export type RegisterWalletAddressParams = {
  walletAddress: string;
  network: CryptoNetwork;
};

/** Preview. Resolution of {@link getWalletOwnershipChallenge}. */
export type WalletOwnershipChallenge = {
  challengeId: string;
  walletAddress: string;
  network: CryptoNetwork;
  /** The exact message the wallet must sign. */
  message: string;
  /** ISO 8601 time the challenge expires. */
  expiresAt: string;
};

/** Preview. Signature passed to {@link submitWalletOwnershipSignature}. */
export type WalletOwnershipSignatureParams = {
  challengeId: string;
  signature: string;
};

/** Preview. Resolution of {@link submitWalletOwnershipSignature}. */
export type CryptoConsumerWallet = {
  id: string;
  walletAddress: string;
  network: CryptoNetwork;
  verifiedOwnership: boolean;
};

/** Preview. Postal address used for KYC. */
export type Address = {
  city?: string;
  /** ISO 3166-1 alpha-2 country code. */
  country?: string;
  line1?: string;
  line2?: string;
  postalCode?: string;
  state?: string;
};

/** Preview. Date of birth used for KYC. */
export type DateOfBirth = {
  day: number;
  month: number;
  year: number;
};

/** Preview. Kind of government id in {@link KycInfo}. */
export type IdType = 'social_security_number' | 'ca_sin' | 'co_nit' | 'ph_tin';

/** Preview. KYC fields for the current Link user. */
export type KycInfo = {
  email?: string;
  /** Phone number in E.164 format. */
  phone?: string;
  /** Phone number as the wallet returned it. For display and correction only. */
  rawPhone?: string;
  firstName?: string;
  lastName?: string;
  idNumber?: string;
  idType?: IdType;
  dateOfBirth?: DateOfBirth;
  address?: Address;
  /** ISO 3166-1 alpha-2 country code. */
  birthCountry?: string;
  birthCity?: string;
  /** ISO 3166-1 alpha-2 country codes. */
  nationalities?: string[];
};

/** Preview. Resolution of {@link presentKycInfoVerification}. */
export type PresentKycInfoVerificationResult =
  | { status: 'confirmed' }
  | {
      status: 'updateAddress';
      /** Presents verification again with a corrected address. */
      updateAddress: (
        address: Address
      ) => Promise<PresentKycInfoVerificationResult>;
    };

/** Preview. Resolution of {@link fulfillKycRequirements}. */
export type FulfillKycRequirementsSuccess = {
  status: 'submitted' | 'pendingVerification' | 'notRequired';
};

/**
 * Preview. Resolution of {@link presentTermsAndConditionsIfNeeded} and
 * {@link presentTermsOfServiceIfNeeded}.
 */
export type PartnerTermsSuccess = { status: 'accepted' | 'notRequired' };

/** Preview. Type of a MiCA or CRS/CARF compliance identifier. */
export type ComplianceIdentifierType = string;

/** Preview. Regulation a compliance identifier satisfies. */
export type ComplianceRegulation = 'eu_carf' | 'eu_mica';

/** Preview. A compliance identifier to submit. */
export type ComplianceIdentifier = {
  type: ComplianceIdentifierType;
  value: string;
};

/** Preview. A missing compliance identifier. */
export type ComplianceIdentifierRequirement = {
  type: ComplianceIdentifierType;
  regulation: ComplianceRegulation;
};

/** Preview. Identifiers that can replace a set of missing identifiers. */
export type ComplianceIdentifierAlternativeGroup = {
  originalMissingIdentifiers: ComplianceIdentifierType[];
  alternativeMissingIdentifiers: ComplianceIdentifierType[];
};

/** Preview. Resolution of {@link retrieveMissingIdentifiers}. */
export type ComplianceIdentifierRequirements = {
  identifiers: ComplianceIdentifierRequirement[];
  alternatives: ComplianceIdentifierAlternativeGroup[];
  carfTinRequired: boolean;
};

/** Preview. Resolution of {@link submitIdentifiers}. */
export type SubmitIdentifiersSuccess = ComplianceIdentifierRequirements & {
  /** Whether identifier collection is complete. */
  completed: boolean;
  /** Submitted identifier types that were rejected. */
  invalidIdentifiers: ComplianceIdentifierType[];
};

/** Preview. Payment method types for {@link collectPaymentMethod}. */
export type OnrampPaymentMethod =
  | 'Card'
  | 'BankAccount'
  | 'CardAndBankAccount'
  | 'PlatformPay'
  | 'SamsungPay';

/** Preview. Google Pay parameters for Onramp payment collection. */
export type OnrampGooglePayParams = {
  /** ISO 4217 currency code. */
  currencyCode: string;
  /** Amount in the smallest currency unit. */
  amount: number;
  label?: string;
  transactionId?: string;
};

/** Preview. Samsung Pay parameters for Onramp payment collection. */
export type OnrampSamsungPayParams = {
  /** ISO 4217 currency code. */
  currencyCode: string;
  /** Amount in the smallest currency unit. */
  amount: number;
  /** Unique order number for this transaction. */
  orderNumber: string;
};

/**
 * Preview. Parameters for `collectPaymentMethod('PlatformPay')` and
 * `collectPaymentMethod('SamsungPay')`.
 */
export type OnrampPlatformPayParams = {
  /** Google Pay parameters. Used for `PlatformPay` on Android. */
  googlePay?: OnrampGooglePayParams;
  /** Samsung Pay parameters. Used for `SamsungPay` on Android. */
  samsungPay?: OnrampSamsungPayParams;
  /**
   * Apple Pay parameters. Used on iOS. Request `name` and `postalAddress` in
   * `requiredBillingContactFields` to receive them back as `kycInfo`.
   */
  applePay?: ApplePayBaseParams & ApplePayPaymentMethodParams;
};

/** Preview. Display data for the selected payment method. */
export type PaymentMethodDisplayData = {
  /** Icon as a `data:image/png;base64,…` URI. */
  icon: string;
  label: string;
  sublabel?: string;
  type: 'Card' | 'BankAccount' | 'ApplePay' | 'GooglePay' | 'SamsungPay';
};

/**
 * Preview. Payment method details of a crypto payment token, passed to
 * {@link getCryptoTokenDisplayData}.
 */
export type CryptoPaymentToken =
  | { card: { brand: string; funding: string; last4: string } }
  | { us_bank_account: { bank_name?: string | null; last4: string } };

/** Preview. Resolution of {@link collectPaymentMethod}. */
export type CollectPaymentMethodSuccess = {
  displayData: PaymentMethodDisplayData;
  /** Partial KYC from Platform Pay billing details, when requested. */
  kycInfo?: KycInfo;
  /**
   * Mints a crypto payment token for the session's current payment method
   * selection. A later successful collect replaces that selection.
   */
  createCryptoPaymentToken: () => Promise<string>;
};

/** Preview. Options shared by the Onramp hooks. */
export type OnrampHookOptions = {
  /** Defaults to `true`. */
  enabled?: boolean;
  /** Defaults to the `StripeOnrampProvider` session. */
  onramp?: OnrampSource;
};

/** Preview. Options for hooks that retry once after refreshing Link auth. */
export type OnrampRetryHookOptions = OnrampHookOptions & {
  /** Refresh Link auth once and retry on an auth error. Defaults to `true`. */
  retry?: boolean;
};
