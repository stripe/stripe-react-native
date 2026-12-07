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

`StripeClientProvider` configures native Stripe for that client. `installStripeClient` does the same when a screen configures Stripe before its next call. `createRadarSession` configures native Stripe, then returns a Radar session id string. Pass that id to your server when you create a PaymentIntent or SetupIntent.

## Errors

A failed operation throws `StripeError`. It does not return `{ error }`. `stripeErrorFromNative` maps a native failure, including a `{ error }` envelope, to the subclass for that code. Other packages use that mapper.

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

Android return URLs are set on the payment call with `returnURL`. `iosUrlScheme` is the iOS return URL scheme for this client.

## Requirements

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

The legacy package `@stripe/stripe-react-native` builds with the new architecture enabled. Turning it off fails the native build:

- Android: set `newArchEnabled=true` in `android/gradle.properties`. `react.newArchEnabled=true` also enables the build. The build fails when neither value is true.
- iOS: set `RCT_NEW_ARCH_ENABLED=1` in the Podfile. `RCT_NEW_ARCH_ENABLED=0` fails `pod install`.
