import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type {
  AddressDetails,
  AddressSheetError,
  PaymentSheet,
  StripeError,
} from '@stripe/stripe-react-native';
import type { NativeCallClient, UnsafeMixed } from './codegenTypes';

type CollectAddressResult = Required<AddressDetails>;

type AddressSheetErrorEvent = Readonly<{
  error: UnsafeMixed<StripeError<AddressSheetError>>;
}>;

type AdditionalFields = Readonly<{
  phoneNumber?: string;
  checkboxLabel?: string;
}>;

type OnSubmitActionEvent = Readonly<{
  result: UnsafeMixed<CollectAddressResult>;
}>;

export interface NativeProps extends ViewProps {
  visible: boolean;
  presentationStyle?: CodegenTypes.WithDefault<string, 'popover'>;
  animationStyle?: CodegenTypes.WithDefault<string, 'slide'>;
  appearance?: UnsafeMixed<PaymentSheet.AppearanceParams>;
  defaultValues?: UnsafeMixed<AddressDetails>;
  additionalFields?: UnsafeMixed<AdditionalFields>;
  allowedCountries?: Array<string>;
  autocompleteCountries?: Array<string>;
  primaryButtonTitle?: string;
  sheetTitle?: string;
  client?: UnsafeMixed<NativeCallClient> | null;
  onSubmitAction: CodegenTypes.DirectEventHandler<OnSubmitActionEvent>;
  onErrorAction: CodegenTypes.DirectEventHandler<AddressSheetErrorEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'AddressSheetView'
) as ComponentType;
