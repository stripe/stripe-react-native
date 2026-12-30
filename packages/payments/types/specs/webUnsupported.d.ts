import { type ComponentType } from 'react';
/**
 * Web stand-ins for React Native codegen specs and TurboModules.
 *
 * Expo apps with `web.output: "server"` (the Expo SDK 58 default template) pull every route
 * into a web server bundle. These stubs let that bundle resolve `@stripe/stripe-react-native`
 * without importing `react-native/Libraries/*` codegen internals. Payment UI still does not run
 * on web; imports succeed and calls fail with {@link StripeWebUnsupportedError}.
 *
 * **Error styles on web**
 * - Result-style APIs (for example `initPaymentSheet`, `confirmPayment`) catch native failures and
 *   return `{ error }` where `error.code === 'WebUnsupported'`.
 * - Direct native calls (for example `isPlatformPaySupported`) throw
 *   {@link StripeWebUnsupportedError} at call time.
 * - Fabric components render `null` and throw from `useEffect` on mount so static rendering does
 *   not fail while still surfacing an error in the client.
 */
export declare const webUnsupportedMessage: (name: string) => string;
export declare class StripeWebUnsupportedError extends Error {
  code: string;
  constructor(name: string);
}
/** A native module stand-in whose every method throws when called. */
export declare function unsupportedModule<T extends object>(name: string): T;
/** A native component stand-in that throws when it renders. */
export declare function unsupportedComponent<P = object>(
  name: string
): ComponentType<P>;
