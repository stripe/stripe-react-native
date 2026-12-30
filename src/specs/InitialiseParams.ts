import type { AppInfo } from '../types';
import type * as ThreeDSecure from '../types/ThreeDSecure';

/** Native initialise params. Specs only; not part of the public package API. */
export interface InitStripeParams {
  publishableKey: string;
  stripeAccountId?: string;
  /**
   * Android root `initialise` still applies this. iOS root `initialise` forwards
   * to the core module, which ignores it.
   */
  threeDSecureParams?: ThreeDSecure.ConfigurationParams;
  /** iOS only. */
  merchantIdentifier?: string;
  urlScheme?: string;
}

export interface InitialiseParams extends InitStripeParams {
  appInfo: AppInfo;
}
