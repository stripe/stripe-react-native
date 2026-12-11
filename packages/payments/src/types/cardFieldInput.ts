import type { StyleProp, ViewStyle } from 'react-native';
import type { CardBrand as ReportedCardBrand } from './paymentMethod';
import type { CardBrand } from './cardBrand';

export type FieldName = 'CardNumber' | 'Cvc' | 'ExpiryDate' | 'PostalCode';

export enum ValidationState {
  Valid = 'Valid',
  Invalid = 'Invalid',
  Incomplete = 'Incomplete',
  Unknown = 'Unknown',
}

export interface Details {
  last4: string;
  expiryMonth: number;
  expiryYear: number;
  postalCode?: string;
  brand: ReportedCardBrand;
  complete: boolean;
  validExpiryDate: ValidationState;
  validCVC: ValidationState;
  validNumber: ValidationState;
  /**
   * WARNING: Full card details are only returned when the `dangerouslyGetFullCardDetails` prop
   * on the `CardField` component is set to `true`.
   * Only do this if you're certain that you fulfill the necessary PCI compliance requirements.
   * Make sure that you're not mistakenly logging or storing full card details!
   * See the docs for details: https://stripe.com/docs/security/guide#validating-pci-compliance
   */
  number?: string;
  cvc?: string;
}

export interface Styles {
  borderWidth?: number;
  backgroundColor?: string;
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

export interface Methods {
  focus(): void;
  blur(): void;
  clear(): void;
}

export interface Props {
  style?: StyleProp<ViewStyle>;
  postalCodeEnabled?: boolean;
  countryCode?: string;
  disabled?: boolean;
  cardStyle?: Styles;
  placeholders?: Placeholders;
  autofocus?: boolean;
  onCardChange?(card: Details): void;
  onBlur?(): void;
  onFocus?(focusedField: FieldName | null): void;
  testID?: string;
  preferredNetworks?: Array<CardBrand>;
  onBehalfOf?: string;
  dangerouslyGetFullCardDetails?: boolean;
}
