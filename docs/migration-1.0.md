# Migrating to 1.0

## @stripe/stripe-react-native

The native SDK still ships in `@stripe/stripe-react-native`. `@stripe/react-native-core` holds the platform floor that package builds with.

### Android minimum SDK

Old: `minSdkVersion` 23

New: `minSdkVersion` 24

```gradle
android {
    defaultConfig {
        minSdkVersion 24
    }
}
```

### iOS deployment target

Old: an app or Podfile target below iOS 15.0

New: iOS 15.0

```ruby
platform :ios, '15.0'
```

### React Native architecture

Old: the old architecture (`newArchEnabled=false`, or `RCT_NEW_ARCH_ENABLED=0`)

New: the new architecture only

```properties
newArchEnabled=true
```

```ruby
ENV['RCT_NEW_ARCH_ENABLED'] = '1'
```

The Android build fails when the new architecture is off. `newArchEnabled=true` or `react.newArchEnabled=true` turns it on. CocoaPods fails when `RCT_NEW_ARCH_ENABLED` is `0`.

### `initStripe`

Old: `initStripe({ publishableKey, stripeAccountId, merchantIdentifier, urlScheme, threeDSecureParams })`

New: `createStripeClient`. The call is synchronous. It does not configure native Stripe. Mount the client with `StripeClientProvider`, or call `installStripeClient` before the next Stripe call.

```tsx
import { createStripeClient } from '@stripe/react-native-core';

const client = createStripeClient({
  publishableKey: 'pk_...',
  stripeAccountId: 'acct_...',
  iosMerchantIdentifier: 'merchant.com.example',
  iosUrlScheme: 'myapp',
  threeDSecure: { timeout: 5 },
});
```

Mounting `StripeClientProvider` configures native Stripe for that client. `installStripeClient(client)` does the same when a screen must configure Stripe before its next call. `client.createRadarSession()` configures native Stripe, then returns the Radar session id string. A failure throws `StripeError`. It does not return `{ error }`.

### `merchantIdentifier`

Old: `merchantIdentifier` on `initStripe` or `StripeProvider`.

New: `iosMerchantIdentifier` on `createStripeClient`.

### `urlScheme`

Old: `urlScheme` on `initStripe` or `StripeProvider`.

New: `iosUrlScheme` on `createStripeClient`. This is the iOS return URL scheme.

### `threeDSecureParams`

Old: `threeDSecureParams` on `initStripe` or `StripeProvider`.

New: `threeDSecure` on `createStripeClient`. The fields are unchanged.

### `StripeProvider`

Old: `StripeProvider` with a publishable key prop.

New: `StripeClientProvider` with a `client` from `createStripeClient`. `useStripeClient` reads that client. It returns `null` when there is no provider above the component.

```tsx
import {
  createStripeClient,
  StripeClientProvider,
  useStripeClient,
} from '@stripe/react-native-core';

const client = createStripeClient({ publishableKey: 'pk_...' });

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

### Errors

Old: a failed call from `@stripe/stripe-react-native` resolves `{ error: { code, message } }`. On the scoped client, `createRadarSession` threw that error object, and a missing session id threw `Error`.

New: `@stripe/react-native-core` throws `StripeError`. The codes stay `Canceled`, `Failed`, `Timeout`, and `Unknown`. Branch on `error.code`. A missing native message uses one message for that code on iOS and Android:

- `Canceled`: `The operation was canceled`
- `Failed`: `The operation failed`
- `Timeout`: `The operation timed out`
- `Unknown`: `The operation failed for an unknown reason`

A native code outside `Canceled`, `Failed`, `Timeout`, and `Unknown` becomes `Unknown`. The native message is kept. On web, `createRadarSession` throws `StripeWebUnsupportedError` with code `WebUnsupported`. Catch that class on its own.

A native message that is already set is kept. `localizedMessage`, `declineCode`, `stripeErrorCode`, and `type` are kept with it. `stripeErrorFromNative` is the mapper other packages call. `createRadarSession` resolves to the session id, or throws `FailedError` with `Missing Radar session id`.

```tsx
import { CanceledError } from '@stripe/react-native-core';

try {
  const sessionId = await client.createRadarSession();
} catch (error) {
  if (error instanceof CanceledError) {
    return;
  }
  throw error;
}
```

Payment and sheet methods on `@stripe/stripe-react-native` still resolve `{ error }` until those APIs move to a product package.

### `setReturnUrlSchemeOnAndroid`

Old: `setReturnUrlSchemeOnAndroid: true` with `urlScheme` on `initStripe`.

New: pass `returnURL` on the payment or UI call that needs an Android return URL. There is no process-wide Android return scheme.
