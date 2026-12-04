export {
  configureStripe,
  createStripeClient,
  installStripeClient,
  installedClientUrlScheme,
  pendingClientUrlScheme,
  resolveClientArgs,
  StripeClientProvider,
  useLegacyClientGuard,
  useStripeClient,
} from './client';
export type {
  AppInfo,
  LegacyClientMismatchError,
  StripeClient,
  StripeClientOptions,
} from './client';
export { API_VERSIONS, SYSTEM_INFO, handleURLCallback } from './constants';
export {
  CanceledError,
  FailedError,
  StripeError,
  stripeErrorFromNative,
  StripeWebUnsupportedError,
  TimeoutError,
  UnknownError,
} from './errors';
export type {
  StripeApiErrorType,
  StripeErrorCode,
  StripeErrorDetails,
} from './errors';
export * from './threeDSecure';

export const IOS_DEPLOYMENT_TARGET = '15.0';
export const ANDROID_MIN_SDK = 24;

const NEW_ARCHITECTURE_ERROR =
  'stripe-react-native requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties and RCT_NEW_ARCH_ENABLED=1 in your Podfile.';

export function rejectDisabledNewArchitecture(enabled: boolean): void {
  if (!enabled) {
    throw new Error(NEW_ARCHITECTURE_ERROR);
  }
}
