import type { StyleProp, ViewStyle } from 'react-native';

export interface FormDetails {
  accountNumber: string;
  bsbNumber: string;
  email: string;
  name: string;
}

export interface Styles {
  borderWidth?: number;
  backgroundColor?: string;
  borderColor?: string;
  borderRadius?: number;
  textColor?: string;
  fontSize?: number;
  placeholderColor?: string;
  textErrorColor?: string;
}

export interface Props {
  companyName: string;
  onComplete(value: FormDetails): void;
  formStyle?: Styles;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}
