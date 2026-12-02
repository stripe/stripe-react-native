import type { HostComponent, ViewProps } from 'react-native';
import type {
  DirectEventHandler,
  Double,
} from 'react-native/Libraries/Types/CodegenTypes';
import codegenNativeComponent from 'react-native/Libraries/Utilities/codegenNativeComponent';

export type ContentInsetChangeEvent = Readonly<{
  // A best guess at where the page's content starts, before the page reports its own inset.
  top: Double;
  // Where the web view puts the page's top, before the page's own padding. Negative until there's a web view.
  contentOffset: Double;
}>;

export interface NativeProps extends ViewProps {
  onContentInsetChange?: DirectEventHandler<ContentInsetChangeEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'StripeConnectContentInsetView'
) as ComponentType;
