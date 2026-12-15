import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';

export type ContentInsetChangeEvent = Readonly<{
  top: CodegenTypes.Double;
}>;

export interface NativeProps extends ViewProps {
  onContentInsetChange?: CodegenTypes.DirectEventHandler<ContentInsetChangeEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'StripeConnectContentInsetView'
) as ComponentType;
