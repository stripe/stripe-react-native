import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type {
  CreatePaymentMethodMessagingOptions,
  PaymentMethodMessagingElementAppearance,
} from '../paymentMethodMessaging';
import type { NativeCallClient, UnsafeMixed } from './codegenTypes';

type ConfigureResultPayload = Readonly<{
  status?: string;
  message?: string;
  code?: string;
  viewTag?: CodegenTypes.Int32;
}>;

export interface NativeProps extends ViewProps {
  appearance?: UnsafeMixed<PaymentMethodMessagingElementAppearance>;
  client?: UnsafeMixed<NativeCallClient> | null;
  configuration: UnsafeMixed<CreatePaymentMethodMessagingOptions>;
  onConfigureResult?: CodegenTypes.DirectEventHandler<
    Readonly<{
      result: UnsafeMixed<ConfigureResultPayload>;
    }>
  >;
  onHeightChanged?: CodegenTypes.DirectEventHandler<
    Readonly<{ height: CodegenTypes.Double; viewTag: CodegenTypes.Int32 }>
  >;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'PaymentMethodMessagingElementView'
) as ComponentType;
