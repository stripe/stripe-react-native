import { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';

import * as PaymentSheetTypes from '../PaymentSheet';

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

/**
 * The error of a failed PaymentMethodMessagingElement. `code` is the native error code when there is one.
 * `stripeErrorCode` is `'client_mismatch'` on Android when the element's client differs from the process client (`component:PaymentMethodMessagingElementView` is `hard-fail` for that differing client), and when native Stripe's configuration no longer matches the installed Stripe client.
 */
export type PaymentMethodMessagingElementError = Error & {
  code?: string;
  stripeErrorCode?: string;
};

/**
 * The current state of the PaymentMethodMessagingElement view. Typically loading, succeeded, no_content, or failed.
 */
export type PaymentMethodMessagingElementState =
  | { status: 'loading' }
  | { status: 'loaded' }
  | { status: 'no_content' }
  | { status: 'failed'; error: PaymentMethodMessagingElementError };

/** Style for the images displayed by the element. */
export enum PaymentMethodMessagingElementStyle {
  /** A flat style */
  Flat = 'flat',
  /** A dark style */
  Dark = 'dark',
  /** A light style */
  Light = 'light',
  /** Follows the device appearance. This is the default. */
  Automatic = 'automatic',
}

export interface PaymentMethodMessagingElementFont {
  /**
   * The font used for the element text.
   *
   * On iOS, this should be the "PostScript name" found in Font Book after installing the font.
   * On Android, this should be the name of the font file (containing only alphanumeric characters and underscores) in android/app/src/main/res/font
   *
   * @default The OS's system font
   */
  family?: string;
  /** The font size for text in the element. This value is required to be greater than 0.
   * @default The OS's default text size.
   */
  size?: number;
}

export interface PaymentMethodMessagingElementAppearance {
  /** Font settings for the element. */
  font?: PaymentMethodMessagingElementFont;
  /** The color used for the element text. */
  textColor?: PaymentSheetTypes.ThemedColor;
  /** The color used for the text that links to available BNPL plans. */
  linkTextColor?: PaymentSheetTypes.ThemedColor;
  /** The theme of the images displayed by the element. */
  style?: PaymentMethodMessagingElementStyle;
}

/**
 * Configuration object.
 */
export interface PaymentMethodMessagingElementConfiguration {
  /** Amount intended to be collected in the smallest currency unit (e.g. 100 cents to charge $1.00). */
  amount: number;
  /** Three-letter ISO currency code, in lowercase. Must be a supported currency. */
  currency: string;
  /**
   * Language code used to localize message displayed in the element.
   * See [the Stripe documentation](https://docs.stripe.com/js/appendix/supported_locales) for a list of
   * supported values. Defaults to the current device locale language.
   * **Note**: Not all device locales are supported by Stripe, and English will be used in the case of
   * an unsupported locale. If you want to ensure a specific locale is used, pass it explicitly.
   */
  locale?: string;
  /** Two letter country code of the customer's location. If not provided, country will be determined based on IP Address. */
  country?: string;
  /**
   * The payment methods to request messaging for. Supported values are "affirm", "afterpay_clearpay", and "klarna".
   * If null, uses your preferences from the [Stripe dashboard](https://dashboard.stripe.com/settings/payment_methods) to show the relevant payment methods.
   * See [Dynamic payment methods](https://docs.stripe.com/payments/payment-methods/dynamic-payment-methods) for more details.
   */
  paymentMethodTypes?: Array<string>;
}

export type OnStateChangeEvent = NativeSyntheticEvent<{
  result: PaymentMethodMessagingElementState;
}>;

export interface NativeProps {
  style?: StyleProp<ViewStyle>;
  appearance?: PaymentMethodMessagingElementAppearance;
  configuration: PaymentMethodMessagingElementConfiguration;
  onStateChange(event: OnStateChangeEvent): void;
}
