import {
  codegenNativeComponent,
  type CodegenTypes,
  type HostComponent,
  type ViewProps,
} from 'react-native';
import type { GooglePayCardToken, IssuedCardDetails } from '../types';
import type { UnsafeMixed } from './codegenTypes';

type OnCompleteActionEvent = Readonly<{
  status: string;
  error: UnsafeMixed<{ code?: string; message?: string } | null>;
}>;

export interface NativeProps extends ViewProps {
  iosTheme?: string;
  androidDisplayMode?: string;
  testEnv?: CodegenTypes.WithDefault<boolean, false>;
  isBounceProvisioned?: CodegenTypes.WithDefault<boolean, false>;
  client?: UnsafeMixed<object> | null;
  cardDetails?: UnsafeMixed<IssuedCardDetails>;
  ephemeralKey?: UnsafeMixed<object>;
  token?: UnsafeMixed<GooglePayCardToken> | null;
  onCompleteAction?: CodegenTypes.DirectEventHandler<OnCompleteActionEvent>;
}

type ComponentType = HostComponent<NativeProps>;

export default codegenNativeComponent<NativeProps>(
  'StripeIssuingAddToWalletButton'
) as ComponentType;
