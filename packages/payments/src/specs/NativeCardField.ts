import {
  codegenNativeCommands,
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type { CardFieldInput } from '@stripe/stripe-react-native';
import type { UnsafeMixed } from './codegenTypes';

type CardChangeEvent = Readonly<{
  card: UnsafeMixed<CardFieldInput.Details>;
}>;

export type FocusChangeEvent = Readonly<{
  focusedField: string;
}>;

export interface NativeProps extends ViewProps {
  autofocus: boolean;
  cardStyle: UnsafeMixed<CardFieldInput.Styles>;
  countryCode?: string;
  dangerouslyGetFullCardDetails: boolean;
  disabled: boolean;
  onBehalfOf?: string;
  onCardChange?: CodegenTypes.DirectEventHandler<CardChangeEvent>;
  onFocusChange?: CodegenTypes.DirectEventHandler<FocusChangeEvent>;
  placeholders: UnsafeMixed<CardFieldInput.Placeholders>;
  postalCodeEnabled: boolean;
  preferredNetworks?: ReadonlyArray<CodegenTypes.Int32>;
}

type ComponentType = HostComponent<NativeProps>;

interface NativeCommands {
  blur: (viewRef: React.ElementRef<ComponentType>) => void;
  focus: (viewRef: React.ElementRef<ComponentType>) => void;
  clear: (viewRef: React.ElementRef<ComponentType>) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
  supportedCommands: ['blur', 'focus', 'clear'],
});

export default codegenNativeComponent<NativeProps>(
  'CardField'
) as ComponentType;
