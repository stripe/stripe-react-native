import type { StyleProp, ViewStyle } from 'react-native';
import type { CardBrand as ReportedCardBrand } from './paymentMethod';
import type { CardBrand } from './cardBrand';

export type FieldName = 'CardNumber' | 'Cvc' | 'ExpiryDate' | 'PostalCode';

export interface Details {
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  postalCode?: string;
  brand: ReportedCardBrand;
  complete: boolean;
  country: string;
  /**
   * Full card details are returned only when `dangerouslyGetFullCardDetails` is true.
   */
  number?: string;
  cvc?: string;
}

export interface Styles {
  backgroundColor?: string;
  borderWidth?: number;
  borderColor?: string;
  borderRadius?: number;
  textColor?: string;
  fontSize?: number;
  placeholderColor?: string;
  cursorColor?: string;
  textErrorColor?: string;
  fontFamily?: string;
}

export interface Placeholders {
  number?: string;
  expiration?: string;
  cvc?: string;
  postalCode?: string;
}

export type DefaultValues = {
  /** Two-letter country code selected by default on Android. If this is null, it is set by the device's configured region in the Settings app. */
  countryCode?: string;
};

export interface Methods {
  focus(): void;
  blur(): void;
  clear(): void;
}

export interface Props {
  style?: StyleProp<ViewStyle>;
  autofocus?: boolean;
  testID?: string;
  disabled?: boolean;
  /** `backgroundColor`, `cursorColor`, `borderColor`, and `borderRadius` apply on both platforms. The other fields apply on Android. */
  cardStyle?: Styles;
  preferredNetworks?: Array<CardBrand>;
  /** Android only. Ignored on iOS. */
  androidPlaceholders?: Placeholders;
  /** Android only. Ignored on iOS. */
  androidDefaultValues?: DefaultValues;
  onFormComplete?(card: Details): void;
  dangerouslyGetFullCardDetails?: boolean;
}
