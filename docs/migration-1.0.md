# Migrating to 1.0

## @stripe/stripe-react-native

The native SDK still ships in `@stripe/stripe-react-native`. `@stripe/react-native-core` holds the platform floor that package builds with.

### Android SDK versions

Android `minSdkVersion` 24 and `compileSdkVersion` 37 have been required since 0.86.0. Apps already on 0.86 or later already use these floors.

```gradle
android {
    compileSdkVersion 37

    defaultConfig {
        minSdkVersion 24
    }
}
```

### iOS deployment target

iOS 15.0 has been required since 0.85.1. Apps already on that release or later already use this floor.

```ruby
platform :ios, '15.0'
```

### React Native architecture

The React Native new architecture has been required since 0.77.0. Apps already on that release or later already use this floor.

```properties
newArchEnabled=true
```

```ruby
ENV['RCT_NEW_ARCH_ENABLED'] = '1'
```

The Android build fails when the new architecture is off. `newArchEnabled=true` or `react.newArchEnabled=true` turns it on. CocoaPods fails when `RCT_NEW_ARCH_ENABLED` is `0`.

### `initStripe`

Add `@stripe/react-native-core` to the app's dependencies. `@stripe/stripe-react-native` depends on that package, but it does not re-export `createStripeClient` or `StripeClientProvider`. Apps import those APIs from `@stripe/react-native-core`, so they must depend on it directly.

```sh
yarn add @stripe/react-native-core
```

Old: `initStripe({ publishableKey, stripeAccountId, merchantIdentifier, urlScheme, threeDSecureParams })`

New: `createStripeClient`. The call is synchronous. It does not configure native Stripe. Mount the client with a root `StripeClientProvider`, or call `installStripeClient` when the app cannot mount a root provider. `InitStripeParams` and `InitialiseParams` are no longer exported from `@stripe/stripe-react-native`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';

const client = createStripeClient({
  publishableKey: 'pk_...',
  stripeAccountId: 'acct_...',
  iosMerchantIdentifier: 'merchant.com.example',
  iosUrlScheme: 'myapp',
});
```

Mounting a root `StripeClientProvider` configures native Stripe for that client. `installStripeClient(client)` is the alternative for apps that cannot mount a root provider. `client.createRadarSession()` does not install its client. Install a client first with a root `StripeClientProvider` or `installStripeClient`. Native Stripe creates the session on the client you call it on. The call does not change the installed client. It returns the Radar session id string. A failure throws `StripeError`. It does not return `{ error }`.

### `merchantIdentifier`

Old: `merchantIdentifier` on `initStripe` or `StripeProvider`.

New: `iosMerchantIdentifier` on `createStripeClient`. Installing that client applies the value. `createPlatformPayPaymentMethod` uses the merchant identifier of the client passed in. `iosMerchantIdentifier` is not part of the client's identity: client comparisons use the publishable key and `stripeAccountId` only.

### `urlScheme`

Old: `urlScheme` on `initStripe` or `StripeProvider`.

New: `iosUrlScheme` on `createStripeClient`. Installing that client applies the value. On iOS, `confirmPayment` and `confirmSetupIntent` use `returnURL` when it is not empty. When `returnURL` is empty or missing, iOS falls back to `iosUrlScheme://safepay` only if `iosUrlScheme` is set on the installed client; without `iosUrlScheme`, iOS sends no return URL. `iosUrlScheme` is not part of the client's identity: client comparisons use the publishable key and `stripeAccountId` only.

### `threeDSecureParams`

Old: `threeDSecureParams` on `initStripe` or `StripeProvider`.

New: `threeDSecure` on the root `StripeClientProvider`, or `configureStripe({ threeDSecure })`. The fields are unchanged. `advancedFraudSignalsEnabled` moves the same way. `createStripeClient` does not accept either option, and installing a client does not change them. Native Stripe keeps the last values applied: removing a prop does not revert it. If native configuration fails, the root provider logs the error and tries again when a prop value changes or it installs another client. Both settings apply to the whole app. A nested `StripeClientProvider` ignores them and, in development builds, logs an error saying only the root provider applies them.

```tsx
import { configureStripe, StripeClientProvider } from '@stripe/react-native-core';

function Root() {
  return (
    <StripeClientProvider client={client} threeDSecure={{ timeout: 5 }}>
      <App />
    </StripeClientProvider>
  );
}

// Without a provider:
await configureStripe({ threeDSecure: { timeout: 5 } });
```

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

### The process client

An app has one process client: the client native Stripe is configured with. The process client is the client last installed. A root `StripeClientProvider` installs, and so does `installStripeClient`. Mounting or unmounting a root provider, or changing a root provider's client, installs the most recently mounted root provider that is still mounted. This replaces any earlier `installStripeClient` call. When no root provider is left mounted, the process client does not change. A nested provider never installs. It changes only what `useStripeClient()` returns. A nested provider whose publishable key or `stripeAccountId` differs from the root client logs a warning in development builds. Imperative imports from `@stripe/stripe-react-native` still run on the process client. A root `StripeClientProvider` renders its children after native Stripe is configured for its client the first time. If that fails, it renders them and logs the error. `@stripe/stripe-react-native` calls run on the process client. The SDK never installs a client on its own for a single call. Switching the process client while a payment flow is in progress (by mounting or unmounting a root provider, or by calling `installStripeClient`) is the app's responsibility: a flow that uses the process client may finish on either client.

`appInfo` is set by the SDK and is the same for every client in the process.

Do not call `installStripeClient` for a single call. That changes the process client for every later call. Package code passes `resolveClientArgs(client)` on the bridge instead.

Calls from `@stripe/stripe-react-native` use the process client. `client.createRadarSession()` runs on the client it is called on. It does not install that client.

`OnrampSdk.configureOnramp` on Android fails with `stripeErrorCode: 'client_mismatch'` when the installed client has a `stripeAccountId`. Configure would replace the installed client with a client that has no `stripeAccountId`. Use a root client without a `stripeAccountId`.

### Which client each API uses

Native Stripe has one process client. `@stripe/stripe-react-native` APIs run on that client. `client.createRadarSession()` is the core call that takes a client on the native bridge: JavaScript passes `resolveClientArgs(client)`, and native creates the session on that client. When no client is passed, or the passed client matches the process client, native uses the process client. The call does not install the client.

| API | Platform | What happens |
| --- | --- | --- |
| `StripeCoreSdk.createRadarSession` | ios | Runs on the passed client when it differs from the process client, otherwise on the process client. The passed client is not installed. |
| `StripeCoreSdk.createRadarSession` | android | Runs on the passed client when it differs from the process client, otherwise on the process client. The passed client is not installed. |
| `@stripe/react-native-payments` `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup` | android | Runs on the client passed in. The passed client is not installed. |
| `@stripe/react-native-payments` `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup` | ios | Uses the installed client. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. |
| `@stripe/react-native-payments/checkout` `createCheckout` and `useCheckout` | ios | Runs on the client passed in. Apple Pay uses that client's merchant identifier. Card number lookup still uses the installed client. |
| `@stripe/react-native-payments/checkout` `createCheckout` and `useCheckout` | android | Install that client first. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. |
| `@stripe/react-native-payments` `createPaymentMethodMessaging` and `usePaymentMethodMessaging` | ios | Runs on the client passed in, even when nothing is installed. |
| `@stripe/react-native-payments` `createPaymentMethodMessaging` and `usePaymentMethodMessaging` | android | Install that client first. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. |
| `@stripe/react-native-payments` `AddressSheet` | ios | Runs on the client passed in, or on the provider's client. Without either, it uses the installed client. |
| `@stripe/react-native-payments` `AddressSheet` | android | Uses the passed client's publishable key and ignores `stripeAccountId`. Nothing goes to the wrong account. |
| `@stripe/react-native-payments` `createCustomerSheet` and `useCustomerSheet` | ios | Runs on the client passed in. The configuration and the customer adapter use that client's `STPAPIClient`. Card number lookup still uses the installed client. US bank account linking needs that client to be the installed one. |
| `@stripe/react-native-payments` `createCustomerSheet` and `useCustomerSheet` | android | Install that client first and keep it installed while you use the sheet. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. |
| `@stripe/react-native-payments` `createPaymentSheet` | ios | Runs on the client you pass. The passed client is not installed. |
| `@stripe/react-native-payments` `createPaymentSheet` | android | Runs on the client you pass. The passed client is not installed. |
| `@stripe/react-native-payments` `createEmbeddedPaymentElement` | ios | Runs on the client you pass. Apple Pay uses that client's merchant identifier. The passed client is not installed. |
| `@stripe/react-native-payments` `createEmbeddedPaymentElement` | android | Runs on the client you pass. The element loads when `EmbeddedPaymentElementView` mounts. The passed client is not installed. |
| `@stripe/react-native-payments` `createFlowController` | ios | Runs on the client you pass. The passed client is not installed. |
| `@stripe/react-native-payments` `createFlowController` | android | Runs on the client you pass. The passed client is not installed. |

`CardField`, `CardForm` and `AuBECSDebitForm` take no `client` prop. `CardField` and `CardForm` use the process client to look up the card number and to check whether to offer a choice of card network, so pay with that same client. Install a client before you mount them: on Android the app crashes if no client was ever installed. `AuBECSDebitForm` makes no network request.

### Checkout

Old: `createCheckoutElements(options)`, `useCheckoutElements`, and `ExpressCheckoutElementView` from `@stripe/stripe-react-native`. The controller's `confirm()` resolves `completed`, `canceled`, or `failed`. Root `reload()` rejects when loading fails.

New: `createCheckout(client, options)` from `@stripe/react-native-payments/checkout`. The call runs on the client passed in and does not install that client. On iOS, Checkout uses that client's `STPAPIClient`, and Apple Pay uses that client's merchant identifier. iOS still looks up card numbers with the installed client. On Android, install that client first. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. `confirm()` resolves `succeeded` (with `paymentStatus`), `canceled`, or `failed`. Native `completed` is reported as `succeeded`. A finished payment never throws: if native reports completed without a known payment status, `confirm()` returns `failed` and says to check the Checkout Session status before retrying. `confirm()` at the wrong time returns `failed`. Other failures throw `StripeError`. Native `Canceled` stays `CanceledError` and native `Timeout` stays `TimeoutError`. `paymentElement.present()` resolves at once, not when the sheet closes. `updateShippingAddress` takes `name` and an `address` that may be `null`. Payment Element wallet settings go under `paymentElement`. Express Checkout wallet settings go under `expressCheckoutElement`. Several controllers may live at once. Session updates arrive through the payments module. `useCheckout({ client?, enabled?, getConfiguration })` owns that controller: `status` is `idle`, `loading`, `ready`, `updating`, `confirming`, or `error`, and `reload()` loads again. `reload()` does not reject when loading fails; read `error`. Render `CheckoutPaymentElementView` and `CheckoutCurrencySelectorElementView` with the hook's `paymentElement` and `currencySelectorElement`. The currency selector is `null` when native says it is not available. `CheckoutPaymentElementView` has `onHeightChanged`. Pass `expressCheckoutElement` with `onResult` to create the Express Checkout Element, and render `CheckoutExpressCheckoutElementView` with the hook's `expressCheckoutElement`. That element is `null` when the option was not passed or no express payment method is available. `onResult` receives `succeeded` where native reports `completed`. This API is Preview.

### Customer Sheet

Old: `CustomerSheet.initialize`, `CustomerSheet.present`, `CustomerSheet.retrievePaymentOptionSelection`, and `CustomerSheet.Component` from `@stripe/stripe-react-native`. Results are `{ paymentOption?, paymentMethod?, error? }`.

New: `createCustomerSheet(client, options)` and `useCustomerSheet({ client?, enabled?, getConfiguration })` from `@stripe/react-native-payments`. The call runs on the client passed in and does not install that client. On iOS, Customer Sheet uses that client's `STPAPIClient` on the configuration and on the customer adapter. iOS still looks up card numbers with the installed client. US bank account linking needs that client to be the installed one. On Android, install that client first and keep it installed while you use the sheet. A client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. `present` and `retrievePaymentOptionSelection` resolve `{ status: 'selected', paymentOption, paymentMethod? }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `retrievePaymentOptionSelection()` with nothing saved returns `{ status: 'canceled' }`. `presentationStyle` is now `iosPresentationStyle`, and `animationStyle` is now `iosAnimationStyle`. A canceled `present` no longer returns the payment option that was selected before the sheet closed; call `retrievePaymentOptionSelection()` after a cancel if you need that value. There is no `visible`-driven component: call `present()` from the hook. `allowsRemovalOfLastSavedPaymentMethod` is preview. The root `CustomerSheet` stays in place and keeps using the installed client. There is no Customer Sheet `resetCustomer`; the client-wide reset stays `resetPaymentSheetCustomer`.

### Platform Pay payment method

Old: `createPlatformPayPaymentMethod(params)` from `@stripe/stripe-react-native` resolves `{ paymentMethod, shippingContact }` or `{ error }`.

New: `createPlatformPayPaymentMethod(client, params)` and `useCreatePlatformPayPaymentMethod({ client? })` from `@stripe/react-native-payments`. Each call runs on the client passed in and does not install that client. Success returns `{ paymentMethod, shippingContact? }`. A cancel throws `CanceledError`. Other failures throw `StripeError`. The hook `status` is `idle`, `loading`, or `error`, returns to `idle` after success, and returns to `idle` after a cancel. Shipping and coupon callbacks live on `applePay` and return the sheet update.

### Platform Pay

Old: `confirmPlatformPayPayment` and `confirmPlatformPaySetupIntent` from `@stripe/stripe-react-native`, with shipping callbacks on `PlatformPayButton` that must call `updatePlatformPaySheet`.

New: `createPlatformPay(client, options)`, `usePlatformPay({ getConfiguration, client? })`, and `PlatformPayButton` with `onComplete` from `@stripe/react-native-payments`. `options.intent.onConfirm` receives a payment method and returns `{ clientSecret }`. There is no `confirmWith` and no `update()`. On iOS the Apple Pay sheet stays open until the payment is confirmed. On Android the call creates a PaymentMethod, asks `onConfirm`, then retrieves the intent and confirms on the same client if it is not already complete. Shipping callbacks live on `applePay`. Coupon callbacks live on `createPlatformPayPaymentMethod`. `setOrderTracking` returns `{ orderTypeIdentifier, orderIdentifier, webServiceUrl, authenticationToken }`.

### Link Controller

Old: `initLinkController`, `presentLinkController`, and `confirmLinkControllerSetupIntent` from `@stripe/stripe-react-native`. A failed init, present, or confirm resolves `{ error }`. `useLinkController()` returns `{ loading, initLinkController, presentLinkController, confirmLinkControllerSetupIntent }`.

New: `createLinkController(client, config)` and `useLinkController({ getConfiguration, client? })` from `@stripe/react-native-payments`. Create and present run on the client passed in and do not install that client. `confirmSetupIntent` needs that client to be the installed one, because the native SDKs confirm with the installed client. Mount a root `StripeClientProvider` or call `installStripeClient` with that client first. A different client fails with `stripeErrorCode: 'client_mismatch'`. `createLinkController` throws `StripeError` if configuration fails. `present` resolves `{ status: 'completed', paymentMethod, paymentMethodPreview? }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `confirmSetupIntent` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. A cancel is `canceled`, not an error. `confirmSetupIntent` confirms with the payment method from the last completed `present()`.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { createLinkController } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

const link = await createLinkController(client, {
  merchantDisplayName: 'Example Ltd.',
  email: 'jenny@example.com',
});

const presented = await link.present();
const confirmed = await link.confirmSetupIntent('seti_..._secret_...');
await link.destroy();
```

A missing `merchantDisplayName` throws `FailedError` with `merchantDisplayName is required.` One controller is live, across clients. Creating another destroys the previous controller. `present` and `confirmSetupIntent` on a destroyed controller, and on a controller replaced by another `createLinkController` call, resolve `{ status: 'failed', error }`. `destroy()` releases the native controller and answers an open present or confirm. Destroying an old controller does not release a newer one. Use this API or the root Link Controller functions, not both: they share one native controller.

`useLinkController` reports `status` of `loading`, `ready`, or `error`. The status type also includes `idle`, which this hook does not report. The hook creates the controller when it mounts and destroys that controller when it unmounts. Pass `{ client }`, or mount `StripeClientProvider`. While the hook is not ready, `present` and `confirmSetupIntent` resolve `{ status: 'failed', error }`.

`initLinkController`, `presentLinkController`, `confirmLinkControllerSetupIntent`, and the `loading` flag are not part of the 1.0 payments API.

`createLinkController`, `useLinkController`, and `LinkAppearance` are in preview and may be removed. They have no effect unless the Stripe account is enrolled in the preview.

`@stripe/stripe-react-native` still exposes `initLinkController`, `presentLinkController`, `confirmLinkControllerSetupIntent`, and `useLinkController` until an app switches imports.

### One live sheet or Embedded Payment Element

Old: an app could present Payment Sheet, Flow Controller, or Customer Sheet while another of those was open, or keep more than one `EmbeddedPaymentElementView` mounted.

New: `@stripe/stripe-react-native` and `@stripe/react-native-payments` allow only one Payment Sheet, Flow Controller, Customer Sheet, or Embedded Payment Element to be live at a time, on Android and iOS. A second `presentPaymentSheet`, Flow Controller `confirmPaymentSheetPayment`, or `presentCustomerSheet` resolves Failed with `Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first.` On Android, a second Embedded Payment Element reports that message on the load-failure event, and `confirm` on that view fails with the same message. On iOS, the second element's hook sets `loadingError` to that message. If its create was rejected, `confirm` throws because the element is not ready. If both elements were created before either view mounted, the second view reports the load-failure event, and `confirm` is not blocked. Checkout, Link, Platform Pay, and Address Sheet do not take part.

A stack navigator that runs only in JavaScript keeps lower screens attached. Two `EmbeddedPaymentElementView` instances then stay mounted, and the second fails after a one-second wait. Unmount the previous screen's `EmbeddedPaymentElementView` before mounting the next one, or use a native stack that detaches the lower screen.

`presentPaymentSheet` and `presentCustomerSheet` fail while an Embedded Payment Element is on screen. Unmount the `EmbeddedPaymentElementView` before presenting a sheet. Dismiss the sheet before mounting an Embedded Payment Element.

The load-failure event is shared. A blocked second element can set `loadingError` on the first element as well. On Android, a blocked `confirm` or `update` can also finish the first element's open call of the same kind as failed.

### Preview native APIs this release uses

This release uses native preview / SPI surfaces that the pinned SDKs already expose:

- Checkout session / controller paths: Android `@CheckoutSessionPreview`.
- iOS `@_spi(ReactNativeSDK)` for core and payments bridge APIs that Stripe has opened for React Native.
- iOS `@_spi(PaymentMethodMessagingElementPreview)` for the Payment Method Messaging element.
- iOS `@_spi(LinkControllerPreview)` and Android `@LinkControllerPreview` for Link Controller.
- iOS `@_spi(CryptoOnrampAlpha)` for Crypto Onramp.

These can change in a native SDK update. This list matches stripe-ios 27.2.0 and stripe-android 24.3.0.

### `resetPaymentSheetCustomer`

`resetPaymentSheetCustomer()` takes no client. It clears the saved Link login for every client in the app, because native Stripe stores that login once per app. Call it when the user logs out of your app, for example on a shared device.

### Errors

Old: a failed call from `@stripe/stripe-react-native` resolves `{ error: { code, message } }`.

New: `@stripe/react-native-core` throws `StripeError`. The codes stay `Canceled`, `Failed`, `Timeout`, and `Unknown`. Branch on `error.code`. A missing native message uses one message for that code on iOS and Android:

- `Canceled`: `The operation was canceled`
- `Failed`: `The operation failed`
- `Timeout`: `The operation timed out`
- `Unknown`: `The operation failed for an unknown reason`

A native code outside `Canceled`, `Failed`, `Timeout`, and `Unknown` becomes `Unknown`. The native message is kept. On web, `client.createRadarSession()` throws `StripeWebUnsupportedError` with code `WebUnsupported`. Catch that class on its own.

A native message that is already set is kept. `localizedMessage`, `declineCode`, `stripeErrorCode`, and `type` are kept with it. `stripeErrorFromNative` is the mapper other packages call. `client.createRadarSession()` resolves to the session id, or throws `FailedError` with `Missing Radar session id`.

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

Payment and sheet methods on `@stripe/stripe-react-native` still resolve `{ error }`.

`nativeErrorCode` is `<NSError domain>:<code>` on iOS and the exception class name on Android. `cause` is the value native returned.

`API_VERSIONS`, `SYSTEM_INFO`, and `handleURLCallback` are exported from `@stripe/react-native-core`. `handleURLCallback` is iOS only. `@stripe/stripe-react-native` still exports `handleURLCallback` as well.

### Payment Sheet

Old: `initPaymentSheet`, `presentPaymentSheet`, and `resetPaymentSheetCustomer` from `@stripe/stripe-react-native`. A failed init or present resolves `{ error }`. Deferred confirmation uses `intentConfiguration.confirmHandler` or `confirmationTokenConfirmHandler`.

New: `createPaymentSheet(client, options)` and `resetPaymentSheetCustomer()` from `@stripe/react-native-payments`. The sheet runs on the client you pass. Creating a sheet does not install the client. `createPaymentSheet` throws `StripeError` when loading fails. The controller has `status`, `present`, `update`, and `destroy`. `present` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. A timeout, an empty native answer, a destroyed sheet, a wrong sheet id, and a second `present` while one is running all resolve `failed`. `update` is only for a sheet created with `intent`. It resolves `'succeeded'`, `'failed'`, or `'canceled'` when a newer update replaced it. Only one Payment Sheet is loaded at a time. A later successful `createPaymentSheet` destroys the older controller: its `status` is `'destroyed'`, `present` resolves `failed`, and `update` throws, both with `A newer Payment Sheet replaced this one. Create it again.` Create the sheet again to use it. A present or update for a sheet that is no longer the loaded one fails and says to load the sheet again. After a completed payment the controller has ended: `status` is `'destroyed'` and the next `present` resolves `failed` with `This Payment Sheet already completed a payment. Create it again.`

Pass exactly one of `paymentIntentClientSecret`, `setupIntentClientSecret`, and `intent`. `intent` requires `onConfirm`. Set `confirmWith` to `'paymentMethod'` or `'confirmationToken'`; the default is `'paymentMethod'`. `intent` also takes `allowedPaymentMethodTypes` and `excludedPaymentMethodTypes`. There is no `customFlow` on this API.

`applePay.setOrderTracking` takes no argument and returns an object, or a promise of one, with `orderTypeIdentifier`, `orderIdentifier`, `webServiceUrl`, and `authenticationToken`. If the handler throws, the Apple Pay sheet still closes. The old type listed `orderIdentifier` first and used a completion callback.

Take enum values such as `PaymentSheet.CollectionMode` from `@stripe/react-native-payments`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createPaymentSheet } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createPaymentSheet(client, {
  paymentIntentClientSecret,
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await sheet.present();
await sheet.destroy();
```

`resetPaymentSheetCustomer()` still takes no client.

`@stripe/stripe-react-native` still exposes `initPaymentSheet`, `presentPaymentSheet`, and `resetPaymentSheetCustomer`, which resolve `{ error }`, until an app switches imports.

### Embedded Payment Element

Old: `useEmbeddedPaymentElement` from `@stripe/stripe-react-native`. Confirm, update, and clear go through that hook.

New: `createEmbeddedPaymentElement(client, options)`, `useEmbeddedPaymentElement`, and `EmbeddedPaymentElementView` from `@stripe/react-native-payments`. The element runs on the client you pass. Creating it does not install the client. `intent` requires `onConfirm`. Set `confirmWith` to `'paymentMethod'` or `'confirmationToken'`. `confirm` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. A destroyed element and a second `confirm` while one is running resolve `failed`. If the element is destroyed while `confirm` is open, the result is `failed` and asks you to check the intent status before retrying. `update` resolves `'succeeded'`, `'failed'`, or `'canceled'` when a newer update replaced it. On Android the element loads when `EmbeddedPaymentElementView` mounts, so `createEmbeddedPaymentElement` returns before that load finishes; a failed load is reported on the hook's `error`. If another screen takes this element's place, confirm fails and says to load it again; call `reload()`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  EmbeddedPaymentElementView,
  PaymentSheet,
  useEmbeddedPaymentElement,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

function Screen() {
  const element = useEmbeddedPaymentElement({
    client,
    getConfiguration: async () => ({
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: PaymentSheet.CaptureMethod.Automatic,
        },
        onConfirm: async () => ({ clientSecret: 'pi_..._secret_...' }),
      },
    }),
  });
  return <EmbeddedPaymentElementView element={element} />;
}
```

### Flow Controller

Old: `initPaymentSheet` with `customFlow: true`, then `presentPaymentSheet` and `confirmPaymentSheetPayment`. Present resolves `{ paymentOption, didCancel }`. Closing the options without choosing still returns the earlier `paymentOption` with `didCancel: true`.

New: `createFlowController(client, options)`, `usePaymentSheet`, and `useFlowController` from `@stripe/react-native-payments`. The controller has `present`, `confirm`, `paymentOption`, `update`, and `destroy`. `present` resolves `{ status: 'selected', paymentOption }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. Closing the options without choosing resolves `canceled` and keeps the earlier `paymentOption`. A second `confirm` while one is running resolves `failed` with `A payment confirmation is already in progress.` `confirmPaymentSheetPayment` on the payments module takes the sheet id. The root package still calls it with no id.

`usePaymentSheet` and `useFlowController` take `getConfiguration`, `client`, and `enabled`. `reload` returns a promise. `useFlowController` adds `selected` and `confirming`. After a failed or canceled `confirm`, or a `present` that fails or is dismissed, the hook stays `selected` when native still has the option. After a completed payment the hook `status` is `idle` and `error` is null; call `reload` before the next payment. If a newer Payment Sheet or Flow Controller replaced this one, `status` is `error` with `A newer Payment Sheet replaced this one. Call reload().` `present` and `confirm` then fail with `A newer Payment Sheet replaced this one. Create it again.`

On iOS, Flow Controller `update` uses Stripe's `update(intentConfiguration:)`, which keeps the customer's choice. After `update` fails, call `update` again before `present` or `confirm`.

```tsx
import { createFlowController } from '@stripe/react-native-payments';

const controller = await createFlowController(client, {
  paymentIntentClientSecret,
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const selected = await controller.present();
if (selected.status === 'selected') {
  await controller.confirm();
}
await controller.destroy();
```

### Headless calls

Old: `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` from `@stripe/stripe-react-native`. A failed call resolves `{ error }`. The matching hooks are `useConfirmPayment` and `useConfirmSetupIntent`. `useStripe()` also returns these functions.

New: the same names from `@stripe/react-native-payments`. Each function takes a `StripeClient` first. A failure throws `StripeError`. `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` run on the client passed in. On Android, `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, and `handleNextActionForSetup` also run on the client passed in. On iOS those four calls use the installed client; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. Matching hooks are `useConfirmPayment`, `useConfirmSetupIntent`, `useHandleNextAction`, `useHandleNextActionForSetup`, `useCreatePaymentMethod`, and `useCreateTokenForCVCUpdate`. Each hook takes `{ client }` or uses `StripeClientProvider`, and returns `status` (`idle`, `loading`, or `error`) and `error`. Apps that used `useStripe()` import these functions, or the hooks, instead.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { confirmPayment } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

const paymentIntent = await confirmPayment(client, 'pi_..._secret_...', {
  paymentMethodType: 'Card',
});
```

`@stripe/stripe-react-native` still exposes the old functions, which resolve `{ error }`, until an app switches imports.

### Card entry

Old: `CardField`, `CardForm`, and `AuBECSDebitForm` from `@stripe/stripe-react-native`. They use the installed client after `initStripe` or `StripeProvider`.

New: the same components from `@stripe/react-native-payments`. They take no `client` prop. `CardField` and `CardForm` look up the card number and check whether to offer a choice of card network on the installed client, so pay with that same client. Install a client before you mount them: on Android the app crashes if no client was ever installed. `AuBECSDebitForm` makes no network request. After `CardField` or `CardForm` is complete, call `createPaymentMethod` or `confirmPayment` with `paymentMethodType: 'Card'`. After `AuBECSDebitForm` is complete, pass the `onComplete` value as `paymentMethodData.formDetails` with `paymentMethodType: 'AuBecsDebit'`. Check that every field is non-empty first: on iOS `onComplete` also fires when the form becomes incomplete.

```tsx
import { CardField } from '@stripe/react-native-payments';

function CardEntry() {
  return (
    <CardField
      postalCodeEnabled={false}
      style={{ height: 50 }}
    />
  );
}
```

`@stripe/stripe-react-native` still exports `CardField`, `CardForm`, and `AuBECSDebitForm` until an app switches imports.

### Address Sheet

Old: `AddressSheet` from `@stripe/stripe-react-native`. It uses the installed client. `onError` receives the root package error shape.

New: `AddressSheet` from `@stripe/react-native-payments`, with the same props plus optional `client`. Without `client`, the sheet uses the client from `StripeClientProvider`. Without either, it uses the installed client. On iOS the sheet runs on that client. On Android it uses that client's publishable key and ignores `stripeAccountId`. `onError` receives `StripeError`. Set `visible` back to `false` in both `onSubmit` and `onError`.

```tsx
import { useState } from 'react';
import { AddressSheet } from '@stripe/react-native-payments';

function AddressForm() {
  const [visible, setVisible] = useState(false);

  return (
    <AddressSheet
      visible={visible}
      onSubmit={() => {
        setVisible(false);
      }}
      onError={(error) => {
        setVisible(false);
        if (error.code !== 'Canceled') {
          console.error(error.message);
        }
      }}
    />
  );
}
```

`@stripe/stripe-react-native` still exports `AddressSheet` until an app switches imports.

### Payment Method Messaging

Old: `PaymentMethodMessagingElement` from `@stripe/stripe-react-native`, with `configuration` and `onStateChange`. This API is Preview.

New: `createPaymentMethodMessaging(client, options)`, `usePaymentMethodMessaging({ client?, enabled?, getConfiguration })`, and `PaymentMethodMessagingElement` from `@stripe/react-native-payments`. The view takes `element` and optional `appearance`. Creating a controller does not install the client. On iOS the element runs on the client passed in, even when nothing is installed. On Android, install that client first; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. Mount `PaymentMethodMessagingElement` with the controller or the hook result: native loads messaging only while that element is mounted. `usePaymentMethodMessaging` reports `status` of `idle`, `loading`, `loaded`, `no_content`, or `error`. It has no `configurationKey`. Call `reload` after the amount or currency changes. This API is Preview.

```tsx
import {
  PaymentMethodMessagingElement,
  usePaymentMethodMessaging,
} from '@stripe/react-native-payments';

function Messaging() {
  const messaging = usePaymentMethodMessaging({
    getConfiguration: async () => ({
      amount: 1099,
      currency: 'usd',
    }),
  });

  return <PaymentMethodMessagingElement element={messaging} />;
}
```

`@stripe/stripe-react-native` still exports `PaymentMethodMessagingElement` with `configuration` until an app switches imports.

### `setReturnUrlSchemeOnAndroid`

Old: `setReturnUrlSchemeOnAndroid: true` with `urlScheme` on `initStripe`. In 0.88 that made Android confirm send `urlScheme://safepay`.

New: pass `returnURL` on the payment or UI call that needs a return URL. There is no process-wide Android return scheme, and `setReturnUrlSchemeOnAndroid` is removed. On Android, confirm sends `returnURL` when it is not empty, and sends no return URL when `returnURL` is empty or missing. Without a `returnURL`, Android opens the payment page in the browser instead of inside the app. If the app does nothing, Android redirects that relied on `setReturnUrlSchemeOnAndroid` stop working. On iOS, `confirmPayment` and `confirmSetupIntent` use `returnURL` when it is not empty. When `returnURL` is empty or missing, iOS falls back to `iosUrlScheme://safepay` only if `iosUrlScheme` is set on the installed client; without `iosUrlScheme`, iOS sends no return URL.

```tsx
confirmPayment(secret, params, { returnURL: 'myapp://safepay' });
```
