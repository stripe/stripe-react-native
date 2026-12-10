import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type { StripeErrorPayload } from '@stripe/react-native-core';
import type { AddressDetails } from '../types/common';
import type { AppearanceParams } from '../types/nativeSpec';
import type { NativeCallClient, UnsafeMixed } from './codegenTypes';

type CollectAddressResult = Required<AddressDetails>;

type AddressSheetErrorEvent = Readonly<{
  error: UnsafeMixed<StripeErrorPayload<'Failed' | 'Canceled'>>;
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
  appearance?: UnsafeMixed<AppearanceParams>;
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
