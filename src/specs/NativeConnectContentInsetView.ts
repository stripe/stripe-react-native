import type { HostComponent, ViewProps } from 'react-native';
import type {
  DirectEventHandler,
  Double,
} from 'react-native/Libraries/Types/CodegenTypes';
import codegenNativeComponent from 'react-native/Libraries/Utilities/codegenNativeComponent';

export type ContentInsetChangeEvent = Readonly<{
  top: Double;
}>;

export interface NativeProps extends ViewProps {
  onContentInsetChange?: DirectEventHandler<ContentInsetChangeEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'StripeConnectContentInsetView',
  { excludedPlatforms: ['android'] }
) as ComponentType;
