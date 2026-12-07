# @stripe/react-native-core

Scoped Stripe client and shared platform requirements. Product packages depend on this package. Apps usually receive it transitively.

## Client

Create a client with the publishable key. The call is synchronous. It does not configure native Stripe. After a successful install, a later client with the same native configuration does not initialise again.

```tsx
import {
  createStripeClient,
  StripeClientProvider,
  useStripeClient,
} from '@stripe/react-native-core';

const client = createStripeClient({
  publishableKey: 'pk_...',
  stripeAccountId: 'acct_...',
  iosMerchantIdentifier: 'merchant.com.example',
  iosUrlScheme: 'myapp',
});

function App() {
  return (
    <StripeClientProvider client={client}>
      <Screen />
    </StripeClientProvider>
  );
}

function Screen() {
  const stripe = useStripeClient();
  return stripe?.publishableKey ?? null;
}
```

`useStripeClient` returns `null` when no provider is above the component.

A root `StripeClientProvider` configures native Stripe for that client. A root `StripeClientProvider` renders its children after native Stripe is configured for its client the first time. If that fails, it renders them and logs the error. `installStripeClient` is a low-level escape hatch that does the same when an app cannot mount a root provider. `createRadarSession` does not install its client, so install a client first. It creates the session on the client you call it on and returns a Radar session id string. Pass that id to your server when you create a PaymentIntent or SetupIntent.

## Process client

An app has one process client, the client native Stripe is configured with. The process client is the client last installed. A root `StripeClientProvider` installs, and so does `installStripeClient`. Mounting or unmounting a root provider, or changing a root provider's client, installs the most recently mounted root provider that is still mounted. This replaces any earlier `installStripeClient` call. When no root provider is left mounted, the process client does not change. A nested provider never installs. It changes only what `useStripeClient()` returns, for APIs that take a client: `client.createRadarSession()`, product packages that pass `resolveClientArgs`, and the `@stripe/stripe-react-native` APIs `useEmbeddedPaymentElement`, `PaymentMethodMessagingElement`, and `AddToWalletButton`, which use the nearest provider's client. Other `@stripe/stripe-react-native` calls pass no client and run on the process client ([Legacy call sites](../../docs/decisions/0001-per-call-client.md#legacy-call-sites)). Switching the process client while a payment flow is in progress (by mounting or unmounting a root provider, or by calling `installStripeClient`) is the app's responsibility. The SDK never installs a client for a single call. `appInfo` is set by the SDK and is the same for every client.

Each API either runs on the client passed with the call or, where the pinned native SDK for that platform cannot take a client, fails with `FailedError` and `stripeErrorCode: 'client_mismatch'` instead of using the process client. [Which client each API uses](../../docs/migration-1.0.md#which-client-each-api-uses) lists every API on each platform, and the Stripe fix that removes each failure.

Per-call routing uses native preview / SPI APIs (`@ApiConfigurationPreview`, `@CheckoutSessionPreview`, `@_spi(ReactNativeSDK)`, `@_spi(PaymentMethodMessagingElementPreview)`, `@_spi(CryptoOnrampAlpha)`). Those can change when the native pin moves; see [Preview native APIs this release uses](../../docs/migration-1.0.md#preview-native-apis-this-release-uses).

## Root configuration

`threeDSecure` and `advancedFraudSignalsEnabled` apply to the whole process. Pass them as props on the root `StripeClientProvider`, or call `configureStripe`. A nested provider ignores them and logs an error in development builds. Native Stripe keeps the last values applied: removing a prop does not revert it. If native configuration fails, the root provider logs the error and tries again when a prop value changes or it installs another client.

```tsx
import { configureStripe, StripeClientProvider } from '@stripe/react-native-core';

function Root() {
  return (
    <StripeClientProvider client={client} advancedFraudSignalsEnabled={false}>
      <App />
    </StripeClientProvider>
  );
}

// Without a provider:
await configureStripe({ threeDSecure: { timeout: 5 } });
```

## Package authors

`resolveClientArgs(client)` returns `{ publishableKey, stripeAccountId }` for a native call, leaving out an empty `stripeAccountId`. On iOS it also returns `merchantIdentifier` and `urlScheme` when they are set on the client. Pass it as the call's client argument instead of installing the client before the call. It never installs a client and never calls native code. Never call `installStripeClient` from package code. An API that takes a `client` argument passes `resolveClientArgs(client)` with each native call; a provider's client never replaces it. Only a hook API that takes no `client` argument uses the nearest provider: it passes `resolveClientArgs(useStripeClient())`, or `null` when there is no provider.

```tsx
import { resolveClientArgs } from '@stripe/react-native-core';

await NativeModule.someCall(params, resolveClientArgs(client));
```

## Constants and URL callbacks

`API_VERSIONS` and `SYSTEM_INFO` are frozen objects whose properties read from core native when first accessed. On web they are empty strings / `false`. `handleURLCallback(url)` is iOS only; on Android and web it resolves `false`.

## Errors

A failed operation throws `StripeError`. It does not return `{ error }`. `stripeErrorFromNative` maps a native failure, including a `{ error }` envelope, to the subclass for that code. Other packages use that mapper. `nativeErrorCode` is `<NSError domain>:<code>` on iOS and the exception class name on Android. `cause` is the value native returned.

Branch on `error.code`. The code is `Canceled`, `Failed`, `Timeout`, or `Unknown`.

| Code | Class | Missing message |
| --- | --- | --- |
| `Canceled` | `CanceledError` | `The operation was canceled` |
| `Failed` | `FailedError` | `The operation failed` |
| `Timeout` | `TimeoutError` | `The operation timed out` |
| `Unknown` | `UnknownError` | `The operation failed for an unknown reason` |

When the native payload includes a non-empty `message`, that message is kept. A missing native message is replaced with the message in that row on both platforms. `localizedMessage`, `declineCode`, `stripeErrorCode`, and `type` are copied when the native payload includes them. `type` is one of `api_connection_error`, `api_error`, `authentication_error`, `card_error`, `idempotency_error`, `invalid_request_error`, or `rate_limit_error`.

A code outside that table becomes `Unknown`. The native message is still kept.

```tsx
import { CanceledError, FailedError } from '@stripe/react-native-core';

try {
  const sessionId = await client.createRadarSession();
} catch (error) {
  if (error instanceof CanceledError) {
    return;
  }
  if (error instanceof FailedError) {
    console.error(error.message);
  }
}
```

`createRadarSession` throws `FailedError` with the message `Missing Radar session id` when native Stripe does not return an id.

On web, the call throws `StripeWebUnsupportedError`. Its `code` is `WebUnsupported`. Catch that class on its own.

Android return URLs are set on the payment call with `returnURL`. `iosUrlScheme` and `iosMerchantIdentifier` apply to calls made on this client. A client with the same publishable key and `stripeAccountId` as the process client is the process client, and uses the process client's values.

## Requirements

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

The legacy package `@stripe/stripe-react-native` builds with the new architecture enabled. Turning it off fails the native build:

- Android: set `newArchEnabled=true` in `android/gradle.properties`. `react.newArchEnabled=true` also enables the build. The build fails when neither value is true.
- iOS: set `RCT_NEW_ARCH_ENABLED=1` in the Podfile. `RCT_NEW_ARCH_ENABLED=0` fails `pod install`.
