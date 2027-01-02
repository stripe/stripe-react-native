import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';

export type ContentInsetChangeEvent = Readonly<{
  top: CodegenTypes.Double;
}>;

export type DocumentStartReadyEvent = Readonly<{
  ready: boolean;
}>;

export interface NativeProps extends ViewProps {
  connectJsOrigin?: string;
  injectedObjectScript?: string;
  onContentInsetChange?: CodegenTypes.DirectEventHandler<ContentInsetChangeEvent>;
  onDocumentStartReady?: CodegenTypes.DirectEventHandler<DocumentStartReadyEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'StripeConnectContentInsetView'
) as ComponentType;
