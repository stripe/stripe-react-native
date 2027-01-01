import type { StripeError } from '@stripe/react-native-core';
import type { FontConfig, ThemedColor } from '../types/paymentSheetTypes';
import type * as PaymentSheet from '../types/paymentSheetTypes';
import type { CardBrand } from '../types/paymentMethod';

/**
 * Preview. The payment status of a completed Checkout Session.
 *
 * @beta
 */
export type CheckoutPaymentStatus = 'paid' | 'unpaid' | 'noPaymentRequired';

/**
 * Preview. Controller lifecycle. Disable mutation and confirmation UI unless
 * this is `ready`.
 *
 * @beta
 */
export type CheckoutControllerStatus =
  | 'ready'
  | 'updating'
  | 'confirming'
  | 'destroyed';

/**
 * Preview. Result of `CheckoutController.confirm`. Native `completed` is
 * reported as `succeeded`.
 *
 * @beta
 */
export type CheckoutResult =
  | {
      status: 'succeeded';
      paymentStatus: CheckoutPaymentStatus;
    }
  | {
      status: 'canceled';
    }
  | {
      status: 'failed';
      error: StripeError;
    };

/**
 * Preview. A monetary amount in display and minor-unit forms.
 *
 * @beta
 */
export type CheckoutAmount = {
  /** Localized display value, for example `$10.00`. */
  amount: string;
  /** Value in the currency's smallest unit. */
  minorUnitsAmount: number;
};

/**
 * Preview. A tax amount calculated for the order summary.
 *
 * @beta
 */
export type CheckoutTaxAmount = CheckoutAmount & {
  inclusive: boolean;
  displayName: string;
  percentage?: number;
};

/**
 * Preview. Tax and discount breakdown for the computed Checkout Session total.
 *
 * @beta
 */
export type CheckoutTotals = {
  subtotal: CheckoutAmount;
  taxExclusive: CheckoutAmount;
  taxInclusive: CheckoutAmount;
  discount: CheckoutAmount;
  total: CheckoutAmount;
};

/**
 * Preview. An aggregate discount amount for the Checkout Session.
 *
 * @beta
 */
export type CheckoutDiscountAmount = CheckoutAmount & {
  displayName: string;
  promotionCode?: string;
  percentOff?: number;
};

/**
 * Preview. A postal address.
 *
 * @beta
 */
export type CheckoutAddress = {
  country: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
};

/**
 * Preview. Aggregate amounts for an order summary item.
 *
 * @beta
 */
export type CheckoutOrderSummaryAmountDetails = {
  total: CheckoutAmount;
  subtotal: CheckoutAmount;
  taxAmounts?: CheckoutTaxAmount[];
  taxInclusive: CheckoutAmount;
  taxExclusive: CheckoutAmount;
};

/**
 * Preview. A one-time-price item the customer is purchasing.
 *
 * @beta
 */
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
 * Preview. An item or group of items in the Checkout order summary.
 *
 * @beta
 */
export type CheckoutOrderSummaryItem = {
  type: 'one_time_price';
  key: string;
  description?: string;
  items: CheckoutOrderSummaryLine[];
};

/**
 * Preview. Billing details associated with a selected payment method.
 *
 * @beta
 */
export type CheckoutBillingDetails = {
  name?: string;
  email?: string;
  phone?: string;
  address?: Partial<CheckoutAddress>;
};

/**
 * Preview. Display data for the customer's currently selected payment option.
 *
 * @beta
 */
export type CheckoutPaymentOption = {
  image: string;
  label: string;
  sublabel?: string;
  billingDetails?: CheckoutBillingDetails;
  paymentMethodType: string;
  mandateHTML?: string;
};

/**
 * Preview. The customer's shipping contact details and postal address.
 *
 * @beta
 */
export type CheckoutShippingAddress = {
  name?: string;
  address: CheckoutAddress;
};

/**
 * Preview. Tax computation status for the Checkout Session.
 *
 * @beta
 */
export type CheckoutTax = {
  status: 'ready' | 'requiresShippingAddress' | 'requiresBillingAddress';
};

/**
 * Preview. Currency presentation details for the Checkout Session.
 *
 * @beta
 */
export type CheckoutPresentmentDetails = {
  presentmentCurrency: string;
};

/**
 * Preview. The lifecycle status of a Checkout Session.
 *
 * @beta
 */
export type CheckoutSessionStatus =
  | { type: 'open' }
  | { type: 'expired' }
  | { type: 'complete'; paymentStatus: CheckoutPaymentStatus };

/**
 * Preview. A view of the Checkout Session for the customer's checkout flow.
 * Fields follow the native Checkout Session snapshot. Mutate through the
 * controller, then re-read `session`.
 *
 * @beta
 */
export type CheckoutSession = {
  id: string;
  availableExpressCheckoutPaymentMethods: {
    applePay: { available: boolean; type: string };
    googlePay: { available: boolean; type: string };
    link: { available: boolean; type: string };
  };
  businessName?: string;
  livemode: boolean;
  currency?: string;
  minorUnitsAmountDivisor?: number;
  presentmentDetails?: CheckoutPresentmentDetails;
  email?: string;
  paymentOption?: CheckoutPaymentOption;
  shippingAddress?: CheckoutShippingAddress;
  orderSummaryItems: CheckoutOrderSummaryItem[];
  discountAmounts: CheckoutDiscountAmount[];
  tax?: CheckoutTax;
  taxAmounts?: CheckoutTaxAmount[];
  totals: CheckoutTotals;
  status: CheckoutSessionStatus;
};

/**
 * Preview. Known customer details used to prefill Checkout and its elements.
 *
 * @beta
 */
export type CheckoutDefaults = {
  billingDetails?: { name?: string; address?: CheckoutAddress };
  shippingDetails?: { name?: string; address?: CheckoutAddress };
  phone?: string;
  email?: string;
};

/**
 * Preview. Configuration for the Checkout-owned Payment Element. Wallet
 * settings (`applePay`, `googlePay`, `link`) go here.
 *
 * @beta
 */
export type CheckoutPaymentElementConfiguration = {
  appearance?: PaymentSheet.AppearanceParams;
  preferredNetworks?: CardBrand[];
  removeSavedPaymentMethodMessage?: string;
  paymentMethodOrder?: string[];
  cardBrandAcceptance?: PaymentSheet.CardBrandAcceptance;
  opensCardScannerAutomatically?: boolean;
  termsDisplay?: Record<string, PaymentSheet.TermsDisplay>;
  paymentMethodLayout?: PaymentSheet.PaymentMethodLayout;
  displaysMandateText?: boolean;
  applePay?: {
    buttonType?:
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
    display?: 'automatic' | 'never';
  };
  googlePay?: {
    display?: 'automatic' | 'never';
    label?: string;
    buttonType?:
      | 'buy'
      | 'book'
      | 'checkout'
      | 'donate'
      | 'order'
      | 'pay'
      | 'subscribe'
      | 'plain';
    additionalEnabledNetworks?: string[];
  };
  link?: {
    display?: 'automatic' | 'never' | 'walletButtonHidden';
  };
};

/**
 * Preview. Configuration used to create a Checkout controller.
 *
 * @beta
 */
export type CreateCheckoutOptions = {
  /** The Checkout Session client secret. */
  clientSecret: string;
  /** A URL that redirects back to your app after payment authentication. */
  returnURL: string;
  /** Customer information already known by your app. */
  defaults?: CheckoutDefaults;
  /** Customer-facing business name. */
  merchantDisplayName?: string;
  /** Overrides the light or dark appearance. */
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  /** Configuration for the Checkout-owned Payment Element. */
  paymentElement?: CheckoutPaymentElementConfiguration;
  /**
   * Configuration for the Currency Selector Element. Provide `{}` to enable
   * the element when Adaptive Pricing is available.
   */
  currencySelectorElement?: CheckoutCurrencySelectorElementConfiguration;
  /**
   * Configuration for the Checkout-owned Express Checkout Element.
   * `onResult` stays in JavaScript.
   */
  expressCheckoutElement?: CheckoutExpressCheckoutElementConfiguration;
};

/**
 * Preview. Parameters for updating or clearing the customer's shipping address.
 *
 * @beta
 */
export type CheckoutUpdateShippingAddressParams = {
  /** The recipient's name. */
  name?: string | null;
  /** The shipping address. Pass `null` to clear it. */
  address: CheckoutAddress | null;
};

/**
 * Preview. The Checkout-owned Payment Element. `present()` shows it as a
 * sheet and resolves at once, not when the sheet closes.
 *
 * @beta
 */
export type CheckoutPaymentElement = {
  present(): Promise<void>;
};

/**
 * Preview. Configuration for the Checkout-owned Currency Selector Element.
 *
 * @beta
 */
export type CheckoutCurrencySelectorElementConfiguration = {
  appearance?: CheckoutCurrencySelectorElementAppearance;
};

/**
 * Preview. Appearance of the Checkout-owned Currency Selector Element.
 *
 * @beta
 */
export type CheckoutCurrencySelectorElementAppearance = {
  contentVerticalPadding?: number;
  font?: Partial<FontConfig>;
  colors?:
    | CheckoutCurrencySelectorElementColors
    | {
        light: CheckoutCurrencySelectorElementColors;
        dark: CheckoutCurrencySelectorElementColors;
      };
  shapes?: {
    cornerRadius?: number;
    borderWidth?: number;
  };
  labelContent?: 'automatic' | 'currencyCode' | 'amount';
};

/**
 * Preview. Colors for the Checkout-owned Currency Selector Element.
 *
 * @beta
 */
export type CheckoutCurrencySelectorElementColors = {
  border?: ThemedColor;
  background?: ThemedColor;
  selectedBackground?: ThemedColor;
  text?: ThemedColor;
  selectedText?: ThemedColor;
  textSecondary?: ThemedColor;
  danger?: ThemedColor;
};

/**
 * Preview. The Checkout-owned Currency Selector Element. Render it with
 * `CheckoutCurrencySelectorElementView`.
 *
 * @beta
 */
export type CheckoutCurrencySelectorElement = Record<string, never>;

/**
 * Preview. Configuration for the Checkout-owned Express Checkout Element.
 *
 * @beta
 */
export type CheckoutExpressCheckoutElementConfiguration = {
  /**
   * Apple Pay configuration. iOS only. Enabled when `iosMerchantIdentifier` is
   * set on the installed Stripe client.
   */
  applePay?: {
    /** The type of Apple Pay button to display. */
    buttonType?:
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
  };
  /** Google Pay configuration. Android only. */
  googlePay?: {
    /** Controls when Google Pay is displayed. Defaults to `automatic`. */
    display?: 'automatic' | 'never';
    /** An optional label to display with the amount. Google Pay may omit it. */
    label?: string;
    /** The type of Google Pay button to display. Defaults to `pay`. */
    buttonType?:
      | 'buy'
      | 'book'
      | 'checkout'
      | 'donate'
      | 'order'
      | 'pay'
      | 'subscribe'
      | 'plain';
    /** Additional card networks to enable, for example `INTERAC`. */
    additionalEnabledNetworks?: string[];
  };
  /** Link configuration. */
  link?: {
    /** Controls when Link is displayed. Defaults to `automatic`. */
    display?: 'automatic' | 'never';
  };
  /** Customizes the appearance of Express Checkout Element. */
  appearance?: {
    /** Theme of the express payment buttons. Defaults to `automatic`. */
    buttonTheme?: 'automatic' | 'light' | 'dark';
    /** Arranges the express payment buttons in a grid. */
    buttonLayout?: {
      /** Maximum number of columns. Must be an integer between 1 and 10, inclusive. */
      maxColumns?: number;
      /** Maximum number of rows. Must be an integer between 1 and 10, inclusive. */
      maxRows?: number;
    };
    /**
     * Border radius of the express payment buttons, in density-independent
     * pixels. Omit to use the platform default.
     */
    borderRadius?: number;
  };
  /** Called when a payment finishes through Express Checkout Element. */
  onResult: (result: CheckoutResult) => void;
};

/**
 * Preview. The Checkout-owned Express Checkout Element. Render it with
 * `CheckoutExpressCheckoutElementView`.
 *
 * @beta
 */
export type CheckoutExpressCheckoutElement = Record<string, never>;

/**
 * Preview. Headless handle for a live Checkout Session.
 *
 * `createCheckout` runs on the client passed in. Several controllers may live
 * at once. Checkout is not limited by the one-live-sheet rule.
 *
 * @beta
 */
export type CheckoutController = {
  readonly status: CheckoutControllerStatus;
  readonly session: CheckoutSession;
  readonly paymentElement: CheckoutPaymentElement | null;
  readonly currencySelectorElement: CheckoutCurrencySelectorElement | null;
  readonly expressCheckoutElement: CheckoutExpressCheckoutElement | null;
  updateEmail(email: string | null): Promise<void>;
  updateShippingAddress(
    params: CheckoutUpdateShippingAddressParams
  ): Promise<void>;
  applyPromotionCode(promotionCode: string): Promise<void>;
  removePromotionCode(): Promise<void>;
  runServerUpdate(serverUpdate: () => Promise<void>): Promise<void>;
  clearPaymentOption(): Promise<void>;
  confirm(): Promise<CheckoutResult>;
  destroy(): Promise<void>;
};
