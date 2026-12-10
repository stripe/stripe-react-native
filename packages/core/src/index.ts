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
  StripeErrorPayload,
} from './errors';
export * from './threeDSecure';

export const IOS_DEPLOYMENT_TARGET = '15.0';
export const ANDROID_MIN_SDK = 24;
