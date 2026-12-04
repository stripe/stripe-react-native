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

export declare const IOS_DEPLOYMENT_TARGET: '15.0';
export declare const ANDROID_MIN_SDK: 24;
export declare function rejectDisabledNewArchitecture(enabled: boolean): void;
