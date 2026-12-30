import {
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type {
  PaymentMethodMessagingElementAppearance,
  PaymentMethodMessagingElementConfiguration,
} from '@stripe/stripe-react-native';
import type { UnsafeMixed } from './utils';
type ConfigureResultPayload = Readonly<{
  status?: string;
  message?: string;
  code?: string;
  viewTag?: CodegenTypes.Int32;
}>;
export interface NativeProps extends ViewProps {
  appearance?: UnsafeMixed<PaymentMethodMessagingElementAppearance>;
  configuration: UnsafeMixed<PaymentMethodMessagingElementConfiguration>;
  onConfigureResult?: CodegenTypes.DirectEventHandler<
    Readonly<{
      result: UnsafeMixed<ConfigureResultPayload>;
    }>
  >;
  onHeightChanged?: CodegenTypes.DirectEventHandler<
    Readonly<{
      height: CodegenTypes.Double;
      viewTag: CodegenTypes.Int32;
    }>
  >;
}
type ComponentType = HostComponent<NativeProps>;
declare const _default: ComponentType;
export default _default;
