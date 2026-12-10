import type {
  StripeClient,
  StripeErrorPayload,
} from '@stripe/react-native-core';
import type { EmbeddedRowSelectionBehavior } from '../types/embeddedPaymentElement';
import type { CardBrand } from '../types/paymentMethod';

/** Preview. May be removed. */
export type CheckoutPaymentStatus = 'paid' | 'unpaid' | 'noPaymentRequired';

/** Preview. May be removed. */
export type CheckoutAmount = {
  /** Localized display value, for example `$10.00`. */
  amount: string;
  /** Value in the currency's smallest unit. */
  minorUnitsAmount: number;
};

/** Preview. May be removed. */
export type CheckoutTaxAmount = CheckoutAmount & {
  inclusive: boolean;
  displayName: string;
  percentage?: number;
};

/**
 * Native `CheckoutElementsController.Session.Totals`.
 * Preview. May be removed.
 */
export type CheckoutTotals = {
  subtotal: CheckoutAmount;
  taxExclusive: CheckoutAmount;
  taxInclusive: CheckoutAmount;
  discount: CheckoutAmount;
  total: CheckoutAmount;
};

/**
 * Native `CheckoutElementsController.Session.DiscountAmount`.
 * Preview. May be removed.
 */
export type CheckoutDiscountAmount = CheckoutAmount & {
  displayName: string;
  promotionCode?: string;
  percentOff?: number;
};

/** Preview. May be removed. */
export type CheckoutAddress = {
  country: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
};

/** Preview. May be removed. */
export type CheckoutOrderSummaryAmountDetails = {
  total: CheckoutAmount;
  subtotal: CheckoutAmount;
  taxAmounts?: CheckoutTaxAmount[];
  taxInclusive: CheckoutAmount;
  taxExclusive: CheckoutAmount;
};

/** Preview. May be removed. */
export type CheckoutOrderSummaryLine = {
  key: string;
  displayName: string;
  images: string[];
  unitAmount: CheckoutAmount;
  unitAmountDecimal?: CheckoutAmount;
  unitLabel?: string;
  quantity: number;
  adjustableQuantity?: { minimum: number; maximum: number };
  amountDetails: CheckoutOrderSummaryAmountDetails;
};

/**
 * Native `CheckoutElementsController.Session.OrderSummaryItem`.
 * Preview. May be removed.
 */
export type CheckoutOrderSummaryItem = {
  type: 'one_time_price';
  key: string;
  description?: string;
  items: CheckoutOrderSummaryLine[];
};

/** Preview. May be removed. */
export type CheckoutSessionStatus =
  | { type: 'open' }
  | { type: 'expired' }
  | { type: 'complete'; paymentStatus: CheckoutPaymentStatus };

/** Preview. May be removed. */
export type CheckoutExpressPaymentMethod = {
  available: boolean;
  type: string;
};

/** Preview. May be removed. */
export type CheckoutSession = {
  id: string;
  availableExpressCheckoutPaymentMethods: {
    applePay: CheckoutExpressPaymentMethod;
    googlePay: CheckoutExpressPaymentMethod;
    link: CheckoutExpressPaymentMethod;
  };
  businessName?: string;
  livemode: boolean;
  currency?: string;
  minorUnitsAmountDivisor?: number;
  presentmentDetails?: { presentmentCurrency: string };
  email?: string;
  paymentOption?: {
    image: string;
    label: string;
    sublabel?: string;
    billingDetails?: {
      name?: string;
      email?: string;
      phone?: string;
      address?: Partial<CheckoutAddress>;
    };
    paymentMethodType: string;
    mandateHTML?: string;
  };
  shippingAddress?: { name?: string; address: CheckoutAddress };
  orderSummaryItems: CheckoutOrderSummaryItem[];
  discountAmounts: CheckoutDiscountAmount[];
  tax?: {
    status: 'ready' | 'requiresShippingAddress' | 'requiresBillingAddress';
  };
  taxAmounts?: CheckoutTaxAmount[];
  totals: CheckoutTotals;
  status: CheckoutSessionStatus;
};

/** Preview. May be removed. */
export type UpdateShippingAddressParams = {
  name?: string | null;
  address: CheckoutAddress | null;
};

export type CheckoutExpressApplePayButtonType =
  | 'plain'
  | 'buy'
  | 'setUp'
  | 'inStore'
  | 'donate'
  | 'checkout'
  | 'book'
  | 'subscribe'
  | 'reload'
  | 'addMoney'
  | 'topUp'
  | 'order'
  | 'rent'
  | 'support'
  | 'contribute'
  | 'tip'
  | 'continue';

export type CheckoutExpressGooglePayButtonType =
  | 'buy'
  | 'book'
  | 'checkout'
  | 'donate'
  | 'order'
  | 'pay'
  | 'subscribe'
  | 'plain';

/** Preview. May be removed. Native express checkout has no result callback. */
export type CheckoutExpressCheckoutElementConfiguration = {
  applePay?: { buttonType?: CheckoutExpressApplePayButtonType };
  googlePay?: {
    display?: 'automatic' | 'never';
    label?: string;
    buttonType?: CheckoutExpressGooglePayButtonType;
    additionalEnabledNetworks?: string[];
  };
  link?: { display?: 'automatic' | 'never' };
  appearance?: {
    buttonTheme?: 'automatic' | 'light' | 'dark';
    buttonLayout?: { maxColumns?: number; maxRows?: number };
    borderRadius?: number;
  };
};

/** Preview. May be removed. */
export type CheckoutShippingAddressElementConfiguration = {
  title?: string;
  buttonTitle?: string;
  appearance?: {
    colors?: unknown;
    primaryButton?: unknown;
    formInsetValues?: unknown;
    font?: unknown;
    shapes?: unknown;
  };
};

export type CheckoutNativeErrorCode =
  | 'Failed'
  | 'InvalidClientSecret'
  | 'SessionNotOpen'
  | 'SheetCurrentlyPresented'
  | 'Timeout'
  | 'Canceled';

/** Preview. May be removed. Native confirm resolves `completed`, not `succeeded`. */
export type CheckoutNativeResult =
  | { status: 'completed'; paymentStatus: CheckoutPaymentStatus }
  | { status: 'canceled' }
  | {
      status: 'failed';
      error: StripeErrorPayload<CheckoutNativeErrorCode>;
    };

/** Preview. May be removed. */
export type CheckoutCreateOptions = {
  clientSecret: string;
  returnURL: string;
  defaults?: {
    billingDetails?: { name?: string; address?: Partial<CheckoutAddress> };
    shippingDetails?: { name?: string; address?: Partial<CheckoutAddress> };
    phone?: string;
    email?: string;
  };
  merchantDisplayName?: string;
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  paymentElement?: Omit<
    CheckoutPaymentElementConfiguration,
    'preferredNetworks'
  > & {
    preferredNetworks?: number[];
  };
  shippingAddressElement?: CheckoutShippingAddressElementConfiguration;
  currencySelectorElement?: {
    appearance?: {
      contentVerticalPadding?: number;
      font?: unknown;
      colors?: unknown;
      shapes?: { cornerRadius?: number; borderWidth?: number };
      labelContent?: 'automatic' | 'currencyCode' | 'amount';
    };
  };
  expressCheckoutElement?: CheckoutExpressCheckoutElementConfiguration;
};

/** Preview. May be removed. */
export type CheckoutResult =
  | { status: 'succeeded'; paymentStatus: CheckoutPaymentStatus }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

/** Preview. May be removed. */
export type CheckoutControllerStatus =
  | 'ready'
  | 'updating'
  | 'confirming'
  | 'destroyed';

/** Preview. May be removed. */
export type CheckoutPaymentElement = {
  present(): Promise<void>;
};

/** Preview. May be removed. */
export type CheckoutCurrencySelectorElement = Record<string, never>;

/** Preview. May be removed. */
export type CheckoutPaymentElementConfiguration = {
  appearance?: Record<string, unknown>;
  preferredNetworks?: CardBrand[];
  removeSavedPaymentMethodMessage?: string;
  paymentMethodOrder?: string[];
  cardBrandAcceptance?: Record<string, unknown>;
  opensCardScannerAutomatically?: boolean;
  termsDisplay?: Record<string, string>;
  paymentMethodLayout?: 'Horizontal' | 'Vertical' | 'Automatic';
  displaysMandateText?: boolean;
  rowSelectionBehavior?: EmbeddedRowSelectionBehavior;
  applePay?: {
    buttonType?: string;
    display?: 'automatic' | 'never';
  };
  googlePay?: {
    display?: 'automatic' | 'never';
    label?: string;
    buttonType?: string;
    additionalEnabledNetworks?: string[];
  };
  link?: { display?: 'automatic' | 'never' | 'walletButtonHidden' };
};

/** Preview. May be removed. */
export type CheckoutCurrencySelectorElementConfiguration = {
  appearance?: {
    contentVerticalPadding?: number;
    font?: Record<string, unknown>;
    colors?: Record<string, unknown>;
    shapes?: { cornerRadius?: number; borderWidth?: number };
    labelContent?: 'automatic' | 'currencyCode' | 'amount';
  };
};

/** Preview. May be removed. */
export type CreateCheckoutOptions = {
  clientSecret: string;
  returnURL: string;
  defaults?: {
    billingDetails?: { name?: string; address?: Partial<CheckoutAddress> };
    shippingDetails?: { name?: string; address?: Partial<CheckoutAddress> };
    phone?: string;
    email?: string;
  };
  merchantDisplayName?: string;
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  paymentElement?: CheckoutPaymentElementConfiguration;
  currencySelectorElement?: CheckoutCurrencySelectorElementConfiguration;
};

/** Preview. May be removed. */
export type CheckoutController = {
  readonly status: CheckoutControllerStatus;
  readonly session: CheckoutSession;
  readonly paymentElement: CheckoutPaymentElement;
  readonly currencySelectorElement: CheckoutCurrencySelectorElement | null;
  updateEmail(email: string | null): Promise<void>;
  updateShippingAddress(params: UpdateShippingAddressParams): Promise<void>;
  applyPromotionCode(promotionCode: string): Promise<void>;
  removePromotionCode(): Promise<void>;
  runServerUpdate(serverUpdate: () => Promise<void>): Promise<void>;
  clearPaymentOption(): Promise<void>;
  confirm(): Promise<CheckoutResult>;
  destroy(): Promise<void>;
};

/** Preview. May be removed. */
export type CheckoutHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'updating'
  | 'confirming'
  | 'error';

/** Preview. May be removed. */
export type UseCheckoutOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreateCheckoutOptions>;
};

/** Preview. May be removed. */
export type UseCheckoutResult = {
  status: CheckoutHookStatus;
  error: Error | null;
  session: CheckoutSession | null;
  paymentElement: CheckoutPaymentElement | null;
  currencySelectorElement: CheckoutCurrencySelectorElement | null;
  reload: () => Promise<void>;
  updateEmail: CheckoutController['updateEmail'];
  updateShippingAddress: CheckoutController['updateShippingAddress'];
  applyPromotionCode: CheckoutController['applyPromotionCode'];
  removePromotionCode: CheckoutController['removePromotionCode'];
  runServerUpdate: CheckoutController['runServerUpdate'];
  clearPaymentOption: CheckoutController['clearPaymentOption'];
  confirm: CheckoutController['confirm'];
  destroy: CheckoutController['destroy'];
  controller: CheckoutController | null;
};

/** Preview. May be removed. */
export type CheckoutPaymentElementViewProps = {
  element: CheckoutPaymentElement;
};

/** Preview. May be removed. */
export type CheckoutCurrencySelectorElementViewProps = {
  element: CheckoutCurrencySelectorElement;
};
