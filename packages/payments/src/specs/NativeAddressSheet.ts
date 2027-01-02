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
import type { UnsafeMixed } from './utils';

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

type NativeCallClient = Readonly<{
  publishableKey: string;
  stripeAccountId?: string;
  merchantIdentifier?: string;
  urlScheme?: string;
}>;

export interface NativeProps extends ViewProps {
  client?: UnsafeMixed<NativeCallClient>;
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
  onSubmitAction: CodegenTypes.DirectEventHandler<OnSubmitActionEvent>;
  onErrorAction: CodegenTypes.DirectEventHandler<AddressSheetErrorEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'AddressSheetView'
) as ComponentType;
