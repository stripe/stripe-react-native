import {
  codegenNativeCommands,
  codegenNativeComponent,
  type CodegenTypes,
  type ColorValue,
  type HostComponent,
  type ViewProps,
} from 'react-native';

export type AttachEvent = Readonly<{
  attached: boolean;
}>;

export type OpenUrlEvent = Readonly<{
  url: string;
}>;

export interface NativeProps extends ViewProps {
  connectJsOrigin: string;
  injectedObjectScript?: string;
  scriptsRevision?: CodegenTypes.Int32;
  sheetBackgroundColor?: ColorValue;
  onAttach?: CodegenTypes.DirectEventHandler<AttachEvent>;
  onOpenUrl?: CodegenTypes.DirectEventHandler<OpenUrlEvent>;
}

type ComponentType = HostComponent<NativeProps>;

interface NativeCommands {
  sheetChanged: (
    viewRef: React.ElementRef<ComponentType>,
    sheetId: string,
    height: CodegenTypes.Double,
    dismissible: boolean
  ) => void;
  resetSheets: (viewRef: React.ElementRef<ComponentType>) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
  supportedCommands: ['sheetChanged', 'resetSheets'],
});

export default codegenNativeComponent<NativeProps>(
  'StripeConnectInlineHost'
) as ComponentType;
