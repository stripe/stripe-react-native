import { NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';
import {
  PaymentMethodMessagingElementStyle,
  type PaymentMethodMessagingElementConfiguration,
  type PaymentMethodMessagingElementFont,
  type PaymentMethodMessagingElementState,
} from '@stripe/react-native-payments/rootTypes';

import * as PaymentSheetTypes from '../PaymentSheet';

export {
  PaymentMethodMessagingElementStyle,
  type PaymentMethodMessagingElementConfiguration,
  type PaymentMethodMessagingElementFont,
  type PaymentMethodMessagingElementState,
};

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

export type OnStateChangeEvent = NativeSyntheticEvent<{
  result: PaymentMethodMessagingElementState;
}>;

export interface NativeProps {
  style?: StyleProp<ViewStyle>;
  appearance?: PaymentMethodMessagingElementAppearance;
  configuration: PaymentMethodMessagingElementConfiguration;
  onStateChange(event: OnStateChangeEvent): void;
}
