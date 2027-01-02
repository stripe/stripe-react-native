import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  StripeWebUnsupportedError,
} from '@stripe/react-native-core';
import type { Spec } from './specs/NativeOnrampSdkModule';

export function nativeOnramp(): Spec {
  if (Platform.OS === 'web') {
    throw new StripeWebUnsupportedError('Onramp');
  }
  const native = TurboModuleRegistry.get<Spec>('OnrampSdk');
  if (native == null) {
    throw new FailedError(
      "Onramp module is not available. Install '@stripe/react-native-onramp'."
    );
  }
  return native;
}
