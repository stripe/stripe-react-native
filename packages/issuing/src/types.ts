export type GooglePayCardTokenStatus =
  | 'TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION'
  | 'TOKEN_STATE_PENDING'
  | 'TOKEN_STATE_SUSPENDED'
  | 'TOKEN_STATE_ACTIVE'
  | 'TOKEN_STATE_FELICA_PENDING_PROVISIONING'
  | 'TOKEN_STATE_UNTOKENIZED';

/** A Google Pay token for the card. Android only. */
export type GooglePayCardToken = {
  /** The token reference ID. */
  id: string;
  /** Last four digits of the FPAN */
  fpanLastFour?: string;
  /** Last four digits of the DPAN */
  dpanLastFour?: string;
  network: number;
  serviceProvider: number;
  /** The name of the issuer. */
  issuer?: string;
  /** The GooglePayCardTokenStatus. */
  status?: GooglePayCardTokenStatus;
  /** Deprecated. Use fpanLastFour or dpanLastFour. */
  cardLastFour?: string;
};

/**
 * Why a card cannot be added, or where it already exists.
 *
 * - `MISSING_CONFIGURATION`: You are missing configuration required for Push Provisioning. Make sure you've completed all steps at https://stripe.com/docs/issuing/cards/digital-wallets?platform=react-native.
 * - `UNSUPPORTED_DEVICE`: This device doesn't support adding a card to the native wallet.
 * - `CARD_ALREADY_EXISTS`: This card already exists on this device and any paired devices.
 * - `CARD_EXISTS_ON_CURRENT_DEVICE`: This card already exists on this device, but not on the paired device.
 * - `CARD_EXISTS_ON_PAIRED_DEVICE`: This card already exists on the paired device, but not on this device.
 */
export type CanAddCardToWalletStatus =
  | 'MISSING_CONFIGURATION'
  | 'UNSUPPORTED_DEVICE'
  | 'CARD_ALREADY_EXISTS'
  | 'CARD_EXISTS_ON_CURRENT_DEVICE'
  | 'CARD_EXISTS_ON_PAIRED_DEVICE';

export type CanAddCardToWalletParams = {
  /** The `primary_account_identifier` value from the issued card. Can be an empty string. */
  primaryAccountIdentifier: string | null;
  /** Last 4 digits of the card number. Required. */
  cardLastFour: string;
  /** The card brand (e.g. "visa", "mastercard"). Required. */
  cardBrand: string;
  /** iOS only. Set this to `true` until shipping through TestFlight || App Store. If false, you must be using live cards, and have the proper iOS entitlement set up. See https://stripe.com/docs/issuing/cards/digital-wallets?platform=react-native#requesting-access-for-ios */
  testEnv?: boolean;
  /** iOS only. Set this to `true` if: your user has an Apple Watch device currently paired, and you want to check that device for the presence of the specified card. */
  hasPairedAppleWatch?: boolean;
  /** Android only, defaults to `true`. Set this to `false` if you'd like to allow users without NFC-enabled devices to add cards to the wallet. NFC is required for paying in stores. */
  supportsTapToPay?: boolean;
};

export type CanAddCardToWalletDetails = {
  /** Android only. The card's Google Pay token, when the wallet already has one. */
  token?: GooglePayCardToken;
  status?: CanAddCardToWalletStatus;
};

export type CanAddCardToWalletResult = {
  /** If `true`, you should show the `<AddToWalletButton />`. */
  canAddCard: boolean;
  details?: CanAddCardToWalletDetails;
};

/** Details of the Issued Card you'd like added to the device's wallet. */
export type IssuedCardDetails = {
  /** The `primary_account_identifier` value from the issued card. */
  primaryAccountIdentifier: string | null;
  /** The card holder name. */
  name: string;
  /** A user-facing description of the card. */
  description: string;
  /** Last 4 digits of the card. */
  lastFour: string;
  /** The card brand (e.g. "visa", "mastercard"). */
  brand: string;
};

export type CreateAddToWalletOptions = {
  /** Used by stripe to securely obtain card info of the card being provisioned. This object is retrieved from your server. See https://stripe.com/docs/issuing/cards/digital-wallets?platform=react-native#update-your-backend */
  ephemeralKey: object;
  cardDetails: IssuedCardDetails;
  /** iOS only. Set this to `true` until shipping through TestFlight || App Store. If false, you must be using live cards, and have the proper iOS entitlement set up. See https://stripe.com/docs/issuing/cards/digital-wallets?platform=react-native#requesting-access-for-ios */
  testEnv?: boolean;
  /** iOS only. Set this to `true` if: your user has an Apple Watch device currently paired, and you want to check that device for the presence of the specified card. */
  hasPairedAppleWatch?: boolean;
  /** Android only, defaults to `true`. Set this to `false` if you'd like to allow users without NFC-enabled devices to add cards to the wallet. NFC is required for paying in stores. */
  supportsTapToPay?: boolean;
  /** Android only. Set to true if the card is bounce-provisioned. Defaults to false. */
  isBounceProvisioned?: boolean;
};

export type AddToWalletStatus = 'ready' | 'ineligible' | 'destroyed';

export type UseAddToWalletOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreateAddToWalletOptions>;
};

export type UseAddToWalletStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'ineligible'
  | 'error';

export type AddToWalletResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

export type IosTheme = 'light' | 'dark';

export type AndroidDisplayMode = 'primary' | 'condensed';
