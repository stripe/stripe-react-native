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

New: `createStripeClient`. The call is synchronous. It does not configure native Stripe. Mount the client with a root `StripeClientProvider`, or call `installStripeClient` when the app cannot mount a root provider.

```tsx
import { createStripeClient } from '@stripe/react-native-core';

const client = createStripeClient({
  publishableKey: 'pk_...',
  stripeAccountId: 'acct_...',
  iosMerchantIdentifier: 'merchant.com.example',
  iosUrlScheme: 'myapp',
});
```

Mounting a root `StripeClientProvider` configures native Stripe for that client. `installStripeClient(client)` is the alternative for apps that cannot mount a root provider. `client.createRadarSession()` does not install its client. Install a client first with a root `StripeClientProvider` or `installStripeClient`. The session is created on the client you call it on, and the installed client does not change. It returns the Radar session id string. A failure throws `StripeError`. It does not return `{ error }`.

### `merchantIdentifier`

Old: `merchantIdentifier` on `initStripe` or `StripeProvider`.

New: `iosMerchantIdentifier` on `createStripeClient`. It applies to calls made on this client. A call made with a client uses that client's `iosMerchantIdentifier`, or none when it has none, even when its publishable key and `stripeAccountId` match the process client. A call that passes no client uses the process client's value. `iosMerchantIdentifier` is not part of the client's identity: client comparisons use the publishable key and `stripeAccountId` only.

### `urlScheme`

Old: `urlScheme` on `initStripe` or `StripeProvider`.

New: `iosUrlScheme` on `createStripeClient`. It applies to calls made on this client. A call made with a client uses that client's `iosUrlScheme`, or none when it has none, even when its publishable key and `stripeAccountId` match the process client. A call that passes no client uses the process client's value. `iosUrlScheme` is not part of the client's identity: client comparisons use the publishable key and `stripeAccountId` only.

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

An app has one process client: the client native Stripe is configured with. The process client is the client last installed. A root `StripeClientProvider` installs, and so does `installStripeClient`. Mounting or unmounting a root provider, or changing a root provider's client, installs the most recently mounted root provider that is still mounted. This replaces any earlier `installStripeClient` call. When no root provider is left mounted, the process client does not change. A nested provider never installs. It changes only what `useStripeClient()` returns, for APIs that take a client. A root `StripeClientProvider` renders its children after native Stripe is configured for its client the first time. If that fails, it renders them and logs the error. `@stripe/stripe-react-native` calls that pass no client run on the process client. `useEmbeddedPaymentElement`, `PaymentMethodMessagingElement`, and `AddToWalletButton` pass the nearest provider's client ([Legacy call sites](decisions/0001-per-call-client.md#legacy-call-sites)). The SDK never installs a client on its own for a single call. Switching the process client while a payment flow is in progress (by mounting or unmounting a root provider, or by calling `installStripeClient`) is the app's responsibility: a flow started without a client may finish on either client. A sheet, element, or controller created with a client keeps that client, or fails with `client_mismatch` before a follow-on call that reaches Stripe where its row is `hard-fail` ([Long-lived objects](decisions/0001-per-call-client.md#long-lived-objects)).

`appInfo` is set by the SDK and is the same for every client in the process.

Calling `installStripeClient` for a single call is the forbidden swap: it changes the process client for every later legacy call. Package code passes `resolveClientArgs(client)` on the bridge instead.

Calls from `@stripe/stripe-react-native` that pass no per-call client use the process client. `useEmbeddedPaymentElement`, `PaymentMethodMessagingElement`, and `AddToWalletButton` pass the nearest provider's client instead. A call that takes a client runs on that client, or fails when that API cannot take one. [Which client each API uses](#which-client-each-api-uses) is the list. Legacy `@stripe/stripe-react-native` calls do not detect a process-client switch mid-flow; they keep using whichever client is installed when native runs.

A legacy hook call or `CustomerSheet` that sends no client, under a `StripeClientProvider` whose client is not the process client, returns `{ error }` with `stripeErrorCode: 'client_mismatch'` and does not call native. That provider is a nested provider whose client differs, a sibling root provider that is not the most recently mounted root, or any provider after a later `installStripeClient` call installed a different client. Under any provider before any client is installed, the call reaches native, which reports that Stripe is not initialised. `useCheckoutElements` reports that error in its `error` state. A hook call whose row is `no-client`, such as `resetPaymentSheetCustomer`, `canAddCardToWallet`, `openPlatformPaySetup`, or `updatePlatformPaySheet`, reads no account and calls native under any provider. Imperative functions imported from `@stripe/stripe-react-native`, including `createCheckoutElements`, have no provider: under the same provider they still run on the process client without that error.

### Which client each API uses

The rule is the same on both platforms. Each API on each platform is `call-client`, `hard-fail`, or `no-client`. Every public API that takes a client runs on that client. An explicit `client` argument wins over `useStripeClient()`. Silent use of the wrong account is forbidden, and a missing row is a hole, not a platform default.

- `call-client`: the pinned SDK for that API can take a client. The bridge passes the call's client.
- `hard-fail`: that API cannot take a client and would read the shared process key. The bridge compares the call client's publishable key and `stripeAccountId` (nil equals empty) with the installed process client and fails with code `Failed` and `stripeErrorCode: 'client_mismatch'`.
- `no-client`: the API takes no client, so no call client can differ.

| API | Platform | Rule | Implementation | What happens | Removed when |
| --- | --- | --- | --- | --- | --- |
| `StripeSdk.createRadarSession` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createRadarSession` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createPaymentMethod` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createPaymentMethod` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createToken` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createToken` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createTokenForCVCUpdate` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createTokenForCVCUpdate` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.retrievePaymentIntent / retrieveSetupIntent` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.retrievePaymentIntent / retrieveSetupIntent` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.verifyMicrodeposits` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.verifyMicrodeposits` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.confirmPayment` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client. | Removed when stripe-ios exposes `STPPaymentHandler(apiClient:)` under `_spi(ReactNativeSDK)`. |
| `StripeSdk.confirmPayment` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.confirmSetupIntent` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client. | Removed when stripe-ios exposes `STPPaymentHandler(apiClient:)` under `_spi(ReactNativeSDK)`. |
| `StripeSdk.confirmSetupIntent` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.handleNextAction` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client. | Removed when stripe-ios exposes `STPPaymentHandler(apiClient:)` under `_spi(ReactNativeSDK)`. |
| `StripeSdk.handleNextAction` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.handleNextActionForSetup` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client. | Removed when stripe-ios exposes `STPPaymentHandler(apiClient:)` under `_spi(ReactNativeSDK)`. |
| `StripeSdk.handleNextActionForSetup` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.collectBankAccount` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client. | Removed when the pinned stripe-ios collects a bank account on the collector's own client ([stripe-ios#7758](https://github.com/stripe/stripe-ios/pull/7758)). |
| `StripeSdk.collectBankAccount` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.collectBankAccountToken / collectFinancialConnectionsAccounts` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.collectBankAccountToken / collectFinancialConnectionsAccounts` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.initPaymentSheet (Payment Sheet and FlowController)` | ios | call-client | this PR | Runs on the call's client. Card number lookup uses the process client and creates no object. 3D Secure uses the default styling. | — |
| `StripeSdk.initPaymentSheet (Payment Sheet and FlowController)` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createEmbeddedPaymentElement + component:EmbeddedPaymentElementView` | ios | call-client | this PR | Runs on the call's client. One embedded instance: a second create replaces it and its client. Card number lookup uses the process client and creates no object. 3D Secure uses the default styling. | — |
| `StripeSdk.createEmbeddedPaymentElement + component:EmbeddedPaymentElementView` | android | call-client | this PR | Runs on the call's client. Each view uses its own `client` prop. A null prop leaves `apiConfiguration` unset and does not replace another view's client. A view configures only after its `client` prop is applied. | — |
| `StripeSdk.initCustomerSheet (Customer Session)` | ios | call-client | this PR | Runs on the call's client. 3D Secure uses the default styling. | — |
| `StripeSdk.initCustomerSheet (Customer Session)` | android | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client, at init and again before every follow-on call that reaches Stripe. | Removed when `CustomerSheet.create` takes a client configuration. |
| `StripeSdk.initCustomerSheet (ephemeral key, adapter)` | ios | call-client | this PR | Runs on the call's client. 3D Secure uses the default styling. | — |
| `StripeSdk.initCustomerSheet (ephemeral key, adapter)` | android | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client, at init and again before every follow-on call that reaches Stripe. | Removed when `CustomerSheet.create` and `CustomerAdapter.create` take a client. |
| `StripeSdk.createCheckout (and its component:CheckoutPaymentElement, currency selector, shipping address, Express Checkout elements)` | ios | call-client | this PR | Runs on the call's client. 3D Secure uses the default styling. | — |
| `StripeSdk.createCheckout (and its component:CheckoutPaymentElement, currency selector, shipping address, Express Checkout elements)` | android | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client, at create and again before every follow-on call that reaches Stripe. | Removed when `CheckoutElementsController` takes a client configuration. |
| `component:PaymentMethodMessagingElementView` | ios | call-client | this PR | Runs on the call's client. | — |
| `component:PaymentMethodMessagingElementView` | android | hard-fail | this PR | Fails with `client_mismatch` on any configure where the element's client differs from the process client, and when `PaymentConfiguration` drifts from the installed client. Configures only after its `client` prop is applied. | Removed when the element takes a key or client. |
| `StripeSdk.createPlatformPayPaymentMethod` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.createPlatformPayPaymentMethod` | android | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.confirmPlatformPay (client secret)` | ios | call-client | this PR | Runs on the call's client. | — |
| `StripeSdk.confirmPlatformPay (client secret)` | android | hard-fail | this PR | Fails with `client_mismatch` when the call's client differs from the process client, at the call and again immediately before `GooglePayLauncher` is created. | Removed when `GooglePayLauncher` takes a client configuration. |
| `StripeSdk.confirmPlatformPayDeferred` | ios | call-client | this PR | Runs on the call's client. A result that needs a next action cannot be completed on a differing client, because `StripeSdk.handleNextAction` is `hard-fail`. | — |
| `component:AddressSheetView` | ios | call-client | payments package | `AddressSheetView.client` sets `AddressViewController.Configuration.apiClient` (publishable key and `stripeAccountId`). A null prop keeps `STPAPIClient.shared`. | — |
| `component:AddressSheetView` | android | call-client | payments package | `AddressSheetView.client` passes the publishable key to `AddressLauncher.present`. A null prop keeps the process publishable key. That API drops `stripeAccountId`. | — |
| `component:AddToWalletButton` | ios | call-client | this PR | Runs on the call's client. | — |
| `component:AddToWalletButton` | android | call-client | this PR | Reads no publishable key. The ephemeral key scopes the call, so the button's client is not used. | — |
| `StripeSdk.canAddCardToWallet` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.canAddCardToWallet` | android | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.isCardInWallet` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.isCardInWallet` | android | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.resetPaymentSheetCustomer, StripeSdk.clearCheckoutLocalCustomerData` | ios | no-client | this PR | Takes no client. Clears the saved customer for every client. | — |
| `StripeSdk.resetPaymentSheetCustomer, StripeSdk.clearCheckoutLocalCustomerData` | android | no-client | this PR | Takes no client. Clears the saved customer for every client. | — |
| `StripeSdk.isPlatformPaySupported` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.isPlatformPaySupported` | android | no-client | this PR | Takes no client. The Google Pay readiness check uses `GooglePayPaymentMethodLauncher` and sends no Stripe request. | — |
| `StripeSdk.dismissPlatformPay, StripeSdk.updatePlatformPaySheet, StripeSdk.openApplePaySetup, StripeSdk.configureOrderTracking` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.dismissPlatformPay, StripeSdk.updatePlatformPaySheet, StripeSdk.openApplePaySetup, StripeSdk.configureOrderTracking` | android | no-client | this PR | Takes no client. Does nothing. | — |
| `StripeSdk.handleURLCallback, StripeSdk.setFinancialConnectionsForceNativeFlow` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `StripeSdk.handleURLCallback, StripeSdk.setFinancialConnectionsForceNativeFlow` | android | no-client | this PR | Takes no client. Does nothing. | — |
| `StripeSdk.openAuthenticatedWebView, StripeSdk.downloadAndShareFile, StripeSdk.storeStripeConnectDeepLink, StripeSdk.pollAndClearPendingStripeConnectUrls, StripeSdk.authWebViewDeepLinkHandled, component:ConnectAccountOnboardingView` | ios | no-client | this PR | Takes no client. No publishable key is read. The Connect components take their own publishable key. `collectBankAccountToken` from a Connect component passes `{ publishableKey }` from the Connect init params and no `stripeAccountId`. On iOS the call passes the nearest provider's `urlScheme` when a provider is present, and the installed client's `urlScheme` when it is not. | — |
| `StripeSdk.openAuthenticatedWebView, StripeSdk.downloadAndShareFile, StripeSdk.storeStripeConnectDeepLink, StripeSdk.pollAndClearPendingStripeConnectUrls, StripeSdk.authWebViewDeepLinkHandled, component:ConnectAccountOnboardingView` | android | no-client | this PR | Takes no client. No publishable key is read. The Connect components take their own publishable key. `collectBankAccountToken` from a Connect component passes `{ publishableKey }` from the Connect init params and no `stripeAccountId`. On iOS the call passes the nearest provider's `urlScheme` when a provider is present, and the installed client's `urlScheme` when it is not. | — |
| `component:ApplePayButton, component:NavigationBar, component:StripeContainer` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `component:GooglePayButton` | ios | no-client | this PR | Takes no client. No publishable key is read. | — |
| `component:ApplePayButton, component:NavigationBar, component:StripeContainer` | android | no-client | this PR | Takes no client. No publishable key is read. | — |
| `component:GooglePayButton` | android | no-client | this PR | Takes no client. Reads the process key and account from `PaymentConfiguration` for the tokenization spec. Sends no Stripe request. | — |
| `StripeSdk.initLinkController and LinkController calls` | ios | call-client | this PR | Runs on the call's client. 3D Secure uses the default styling. | — |
| `StripeSdk.initLinkController and LinkController calls` | android | call-client | this PR | Runs on the call's client. | — |
| `OnrampSdk.configureOnramp` | ios | hard-fail | this PR | Fails with `client_mismatch` when the call client differs from the process client. | Removed when stripe-ios looks up the Link auth token on the coordinator's client. |
| `OnrampSdk.configureOnramp` | android | hard-fail | this PR | Fails with `client_mismatch` when the call client differs from the process client, when the process client has a `stripeAccountId`, and again if configuration changes during the call. | Removed when stripe-android `OnrampInteractor.configure` stops calling `PaymentConfiguration.init`, or Onramp configure takes a client. |
| `StripeOnrampProvider` | ios | hard-fail | this PR | Fails with `client_mismatch` when its client prop, or a nested `StripeClientProvider` client, differs from the installed process client, because `configureOnramp` fails. It does not install that client. | Removed with the iOS `configureOnramp` hard-fail. |
| `StripeOnrampProvider` | android | hard-fail | this PR | Fails with `client_mismatch` when its client prop, or a nested `StripeClientProvider` client, differs from the installed process client, because `configureOnramp` fails. It does not install that client. | Removed with the Android `configureOnramp` hard-fail. |
| `OnrampSdk.authenticateUserWithToken` | ios | hard-fail | this PR | Fails with `client_mismatch` when the Onramp client differs from the process client. | Removed when stripe-ios looks up the Link auth token on the coordinator's client. |
| `OnrampSdk.authenticateUserWithToken` | android | hard-fail | this PR | Fails with `client_mismatch` when the client recorded when the latest `configureOnramp` completed differs from the process client. After `logout`, call `configureOnramp` again. | Removed when `authenticateUserWithToken` takes a client. |
| `OnrampSdk.hasLinkAccount, registerLinkUser, registerWalletAddress, deleteWalletAddress, getWalletOwnershipChallenge, submitWalletOwnershipSignature, attachKycInfo, retrieveMissingIdentifiers, submitIdentifiers, presentUserAttestation, fulfillKycRequirements, presentTermsAndConditionsIfNeeded, presentTermsOfServiceIfNeeded, updatePhoneNumber, verifyIdentity, presentKycInfoVerification, collectPaymentMethod, createCryptoPaymentToken, performCheckout, onrampAuthorize, logout` | ios | call-client | this PR | Runs on the coordinator created with the call's client. | — |
| `OnrampSdk.hasLinkAccount, registerLinkUser, registerWalletAddress, deleteWalletAddress, getWalletOwnershipChallenge, submitWalletOwnershipSignature, attachKycInfo, retrieveMissingIdentifiers, submitIdentifiers, presentUserAttestation, fulfillKycRequirements, presentTermsAndConditionsIfNeeded, presentTermsOfServiceIfNeeded, updatePhoneNumber, verifyIdentity, presentKycInfoVerification, collectPaymentMethod, createCryptoPaymentToken, performCheckout, onrampAuthorize, logout` | android | hard-fail | this PR | Fails with `client_mismatch` when the client recorded when the latest `configureOnramp` completed differs from the process client. After `logout`, call `configureOnramp` again. | Removed when stripe-android session and presenter methods take a client. |
| `OnrampSdk.provideCheckoutClientSecret, OnrampSdk.getCryptoTokenDisplayData, OnrampSdk.isSamsungPaySupported` | ios | no-client | this PR | Takes no client. | — |
| `OnrampSdk.provideCheckoutClientSecret, OnrampSdk.getCryptoTokenDisplayData, OnrampSdk.isSamsungPaySupported` | android | no-client | this PR | Takes no client. | — |
| `component:CardField, component:CardForm, component:AuBECSDebitForm` | ios | no-client | this PR | Takes no client. Card number lookup uses the process client. Maintenance mode. | — |
| `component:CardField, component:CardForm, component:AuBECSDebitForm` | android | no-client | this PR | Takes no client. Card number lookup uses the process client. Maintenance mode. | — |

A `hard-fail` row fails with code `Failed` (`FailedError` in `@stripe/react-native-core`) and `stripeErrorCode: 'client_mismatch'`. The message names that API and that platform, then the call's client and the installed client by truncated publishable key and `stripeAccountId` (nil equals empty). `StripeSdk.initCustomerSheet`, `StripeSdk.confirmPlatformPay`, `OnrampSdk.configureOnramp`, `OnrampSdk.authenticateUserWithToken`, and a legacy hook under a nested provider report `{ error }`. `StripeSdk.createCheckout` rejects. `component:PaymentMethodMessagingElementView` reports `state.error`. Each of these errors carries `stripeErrorCode`.

`OnrampSdk.configureOnramp` on Android runs only when its publishable key equals the process client's key and the process client has no `stripeAccountId`. Under that invariant, the process configuration rewrite is the same value the process client already holds, and the check after configure only catches an install that ran during configure. Use a root client without a `stripeAccountId`, and pass a per-call client for connected-account work. `OnrampSdk.configureOnramp` on iOS runs only when the call's client equals the process client, because `authenticateUserWithToken` reads the process client. One Onramp session at a time: configuring again replaces the previous session (one native coordinator).

Follow-on calls take no client parameter and have no row of their own. Each runs on the sheet, element, or controller that its init or create call built, so that call's row applies. They are `StripeSdk.presentPaymentSheet`, `StripeSdk.confirmPaymentSheetPayment`, `StripeSdk.intentCreationCallback`, `StripeSdk.confirmationTokenCreationCallback`, `StripeSdk.customPaymentMethodResultCallback`, `StripeSdk.confirmEmbeddedPaymentElement`, `StripeSdk.updateEmbeddedPaymentElement`, `StripeSdk.clearEmbeddedPaymentOption`, `StripeSdk.presentCustomerSheet`, `StripeSdk.retrieveCustomerSheetPaymentOptionSelection`, `StripeSdk.customerAdapterFetchPaymentMethodsCallback`, `StripeSdk.customerAdapterAttachPaymentMethodCallback`, `StripeSdk.customerAdapterDetachPaymentMethodCallback`, `StripeSdk.customerAdapterSetSelectedPaymentOptionCallback`, `StripeSdk.customerAdapterFetchSelectedPaymentOptionCallback`, `StripeSdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback`, `StripeSdk.clientSecretProviderSetupIntentClientSecretCallback`, `StripeSdk.clientSecretProviderCustomerSessionClientSecretCallback`, `StripeSdk.platformPayIntentCreationCallback`, and the Checkout controller methods `StripeSdk.updateCheckoutEmail`, `StripeSdk.updateCheckoutShippingAddress`, `StripeSdk.applyCheckoutPromotionCode`, `StripeSdk.removeCheckoutPromotionCode`, `StripeSdk.clearCheckoutPaymentOption`, `StripeSdk.presentCheckoutPaymentElement`, `StripeSdk.presentCheckoutShippingAddressElement`, `StripeSdk.confirmCheckout`, `StripeSdk.runCheckoutServerUpdate`, `StripeSdk.completeCheckoutServerUpdate`, and `StripeSdk.destroyCheckout`.

`StripeSdk.confirmPlatformPayDeferred` is `call-client` on iOS. A result that needs a next action cannot be completed on a differing client, because `StripeSdk.handleNextAction` on iOS is `hard-fail`. `StripeSdk.confirmPlatformPayDeferred` has no Android row. Android `StripeSdk.confirmPlatformPayDeferred` resolves `Failed` with the message `confirmPlatformPayDeferred is only available on iOS.` The payments intent and `onConfirm` path uses `StripeSdk.createPlatformPayPaymentMethod`, `StripeSdk.confirmPayment` or `StripeSdk.confirmSetupIntent`, and `StripeSdk.handleNextAction` or `StripeSdk.handleNextActionForSetup`, and each of those is `call-client` on Android.

`component:AddressSheetView` is `call-client` on iOS and `call-client` on Android. The payments `<AddressSheet client>` view passes that client. On iOS, `AddressSheetView` sets `AddressViewController.Configuration.apiClient` from the publishable key and `stripeAccountId`. On Android, `AddressSheetView` passes the publishable key to `AddressLauncher.present`, which drops `stripeAccountId`. A null `client` prop presents with the process client.

### Preview native APIs this release uses

This release opts into native preview / SPI surfaces so per-call clients can work where the pinned SDKs expose them:

- Android `@ApiConfigurationPreview` on `StripeSdk.initPaymentSheet` (Payment Sheet and FlowController) and `StripeSdk.createEmbeddedPaymentElement` + `component:EmbeddedPaymentElementView`: per-call `apiConfiguration` (`PaymentElementConfig.kt`, `PaymentSheetManager.kt`, `EmbeddedPaymentElementViewManager.kt`).
- Checkout session / controller paths: Android `@CheckoutSessionPreview`, iOS `@_spi(CheckoutSessionPreview)`.
- iOS `@_spi(ReactNativeSDK)` for core and payments bridge APIs that Stripe has opened for React Native.
- iOS `@_spi(PaymentMethodMessagingElementPreview)` for the Payment Method Messaging element.
- iOS `@_spi(CryptoOnrampAlpha)` for Crypto Onramp.

These can change in a native SDK update. This list matches stripe-ios 27.0.0 and stripe-android 24.0.0.

### `resetPaymentSheetCustomer`

`resetPaymentSheetCustomer()` takes no client. It clears the saved Link login for every client in the app, because native Stripe stores that login once per app. Call it when the user logs out of your app, for example on a shared device.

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

Payment and sheet methods on `@stripe/stripe-react-native` still resolve `{ error }` until those APIs move to `@stripe/react-native-payments`.

`nativeErrorCode` is `<NSError domain>:<code>` on iOS and the exception class name on Android. `cause` is the value native returned.

`API_VERSIONS`, `SYSTEM_INFO`, and `handleURLCallback` are exported from `@stripe/react-native-core`. `handleURLCallback` is iOS only.

### `setReturnUrlSchemeOnAndroid`

Old: `setReturnUrlSchemeOnAndroid: true` with `urlScheme` on `initStripe`.

New: pass `returnURL` on the payment or UI call that needs an Android return URL. There is no process-wide Android return scheme.

```tsx
confirmPayment(secret, params, { returnURL: 'myapp://safepay' });
```

## @stripe/react-native-payments

Headless payment calls belong to `@stripe/react-native-payments`. There is no separate wallets package.

This package depends on `@stripe/react-native-core` and uses the platform floor that package owns: iOS 15.0, Android `minSdkVersion` 24, and the React Native new architecture. It does not define a second floor.

### Headless payment calls

These calls take the client from `createStripeClient` and throw `StripeError` (`Canceled`, `Failed`, `Timeout`, `Unknown`). They return the PaymentIntent, SetupIntent, PaymentMethod, or CVC token id. They do not return `{ error }`.

`confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` are the headless calls. `retrievePaymentIntent` and `retrieveSetupIntent` stay functions. The others also have a hook. The hook reads the client from `StripeClientProvider`, or from `{ client }` when you pass one. It reports `status` of `idle`, `loading`, or `error`.

`createToken` is not on this package. Create a PaymentMethod with `createPaymentMethod` instead. `createTokenForCVCUpdate` is the CVC update path. It resolves to the token id string.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { confirmPayment } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const paymentIntent = await confirmPayment(client, clientSecret, {
  paymentMethodType: 'Card',
});
```

```tsx
import { FailedError } from '@stripe/react-native-core';
import { useConfirmPayment } from '@stripe/react-native-payments';

const { confirmPayment, status, error } = useConfirmPayment();

try {
  const paymentIntent = await confirmPayment(clientSecret, {
    paymentMethodType: 'Card',
  });
} catch (caught) {
  if (caught instanceof FailedError) {
    return;
  }
  throw caught;
}
```

Old: `confirmPayment(clientSecret, params, options)` from `@stripe/stripe-react-native` resolves `{ paymentIntent, error }`. `useConfirmPayment()` returns `{ confirmPayment, loading }`.

New: `confirmPayment(client, clientSecret, params, options)` from `@stripe/react-native-payments` resolves the PaymentIntent or throws. `useConfirmPayment()` returns `{ confirmPayment, status, error }`. The bound function does not take a client.

Setup confirmation, next action, creating a PaymentMethod, and creating a CVC update token use that same shape: the call takes the client and throws, and the matching hook binds the client. `retrievePaymentIntent` and `retrieveSetupIntent` take the client and throw, and they have no hook. Pass `returnURL` to `handleNextAction` and `handleNextActionForSetup` when the next action redirects.

`@stripe/stripe-react-native` still exposes the previous functions, which resolve `{ error }`, until an app switches imports.

### Payment Sheet and Flow Controller

Old: `initPaymentSheet`, `presentPaymentSheet`, `confirmPaymentSheetPayment`, and `resetPaymentSheetCustomer` from `@stripe/stripe-react-native`. A failed init or present resolves `{ error }`. `usePaymentSheet()` returns `{ loading, initPaymentSheet, presentPaymentSheet, confirmPaymentSheetPayment, resetPaymentSheetCustomer }`. Custom flow is `customFlow: true` on `initPaymentSheet`, then `confirmPaymentSheetPayment()`.

New: `createPaymentSheet(client, options)` and `createFlowController(client, options)` from `@stripe/react-native-payments`. There is no `customFlow` flag and no `createCustomPaymentSheet`. Do not pass a Checkout handle. `resetPaymentSheetCustomer()` takes no client. These calls throw `StripeError`. They do not return `{ error }`. `present` and `confirm` resolve a `PaymentSheetResult`: `completed`, `canceled`, `failed`, or `selected`.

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
```

`usePaymentSheet({ getConfiguration, client, enabled })` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. `useFlowController` uses the same options and adds `selected`, `confirming`, `confirm`, and `paymentOption`. The hook loads when `enabled` is not `false`, and `reload` runs `getConfiguration` again. `enabled: false` is idle during render, and present, update, and confirm reject immediately while disabled.

An empty `merchantDisplayName` throws `FailedError` with `merchantDisplayName cannot be empty or null.` A PaymentIntent client secret in the wrong format throws `FailedError` with `` `secret` format does not match expected client secret formatting. `` An intent configuration that sets both confirm handlers throws `FailedError` with:

    You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both

iOS and Android use those messages. The error code stays `Failed`.

`update()` resolves `'succeeded'`, `'canceled'` when a newer update supersedes it, or `'failed'` on an operational init failure. A sheet created with a client secret throws `FailedError` from `update`. Destroy that sheet and create it again. A destroyed controller also throws `FailedError` from `update`.

`@stripe/stripe-react-native` still exposes `initPaymentSheet`, `presentPaymentSheet`, `confirmPaymentSheetPayment`, and `resetPaymentSheetCustomer`, which resolve `{ error }`, until an app switches imports.

### Embedded Payment Element

Old: `useEmbeddedPaymentElement(intentConfig, configuration)` from `@stripe/stripe-react-native`. A failed load sets `loadingError` and does not throw. `update` resolves the native result, such as `{ status: 'succeeded' }` or `{ status: 'canceled' }`. A failed update sets `loadingError` and does not resolve `'failed'`.

New: `createEmbeddedPaymentElement(client, options)` and `useEmbeddedPaymentElement({ getConfiguration, client, enabled })` from `@stripe/react-native-payments`. Pass `intent` on the options. Do not pass a Checkout handle. `createEmbeddedPaymentElement` throws `StripeError` and does not return `{ error }`. The hook reports a failed load on `error` with `status` `error`. Render with `EmbeddedPaymentElementView` and the hook result, or the controller from `createEmbeddedPaymentElement`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  EmbeddedPaymentElementView,
  useEmbeddedPaymentElement,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const element = useEmbeddedPaymentElement({
  client,
  getConfiguration: async () => ({
    intent: {
      mode: { amount: 1099, currencyCode: 'USD' },
      onConfirm: async () => ({ clientSecret: 'pi_..._secret_...' }),
    },
    merchantDisplayName: 'Example Ltd.',
    returnURL: 'myapp://stripe-redirect',
  }),
});

return <EmbeddedPaymentElementView element={element} />;
```

`useEmbeddedPaymentElement` reports `status` of `idle`, `loading`, `ready`, `confirming`, or `error`. The hook loads when `enabled` is not `false`. `enabled: false` is idle during render, and confirm, update, clear, and reload reject immediately while disabled.

`createEmbeddedPaymentElement` throws `FailedError` with `merchantDisplayName cannot be empty or null.` when `merchantDisplayName` is empty. It throws `FailedError` when `intent` is missing. It throws `FailedError` when the intent configuration sets both confirm handlers, with:

    You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both

iOS and Android use those messages. The error code stays `Failed`.

`confirm` resolves an `EmbeddedPaymentElementResult`: `completed`, `canceled`, or `failed`. `update()` resolves `'succeeded'`, `'canceled'` when a newer update supersedes it, or `'failed'` on an operational failure. A destroyed controller throws `FailedError` from `update`, `confirm`, and `clear`.

`customPaymentMethodResultCallback` resolves code `Failed` and `Internal error: no custom payment method callback` on iOS and Android when nothing is waiting.

`@stripe/stripe-react-native` still exposes `useEmbeddedPaymentElement`, which reports `loadingError`, until an app switches imports.

### Platform Pay

Old: `isPlatformPaySupported`, `confirmPlatformPayPayment`, `confirmPlatformPaySetupIntent`, `createPlatformPayPaymentMethod`, `createPlatformPayToken`, `dismissPlatformPay`, `updatePlatformPaySheet`, and `openPlatformPaySetup` from `@stripe/stripe-react-native`. A failed call resolves `{ error }`. `usePlatformPay()` returns `{ loading }` and those functions. `PlatformPayButton` takes `onPress`.

New: `createPlatformPay(client, options)`, `usePlatformPay({ getConfiguration, client, enabled })`, and `createPlatformPayPaymentMethod(client, params)` from `@stripe/react-native-payments`. These calls throw `StripeError`. They do not return `{ error }`. `createPlatformPayToken` is not on this package. Create a PaymentMethod with `createPlatformPayPaymentMethod` instead.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createPlatformPay } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const platformPay = await createPlatformPay(client, {
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic',
    },
    onConfirm: async () => ({ clientSecret: 'pi_..._secret_...' }),
  },
  applePay: {
    merchantCountryCode: 'US',
    currencyCode: 'USD',
    cartItems: [
      { paymentType: 'Immediate', label: 'Example Ltd.', amount: '10.99' },
    ],
  },
  googlePay: {
    testEnv: true,
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
});

const result = await platformPay.present();
```

`createPlatformPay` requires `intent` and does not accept a PaymentIntent client secret or a SetupIntent client secret. `onConfirm` receives the PaymentMethod and returns `{ clientSecret }`. `confirmHandler` does the same through its callback. The path calls `StripeSdk.createPlatformPayPaymentMethod`, then `StripeSdk.confirmPayment` or `StripeSdk.confirmSetupIntent`, then `StripeSdk.handleNextAction` or `StripeSdk.handleNextActionForSetup` when the status is `RequiresAction`. Optional `returnURL` on `createPlatformPay` is the only return URL, used as the confirm `options.returnURL` and as the next-action return URL. On iOS, `StripeSdk.confirmPayment` and `StripeSdk.handleNextAction` fail with `stripeErrorCode: 'client_mismatch'` when the client differs from the process client, after the wallet authorizes. The payments path does not call `StripeSdk.confirmPlatformPayDeferred`. Do not pass `confirmationTokenConfirmHandler`.

`present` resolves a `PlatformPayResult`: `completed`, `canceled`, or `failed`. iOS requires `applePay`. Android requires `googlePay`. `isSupported` is on the controller. `update`, `dismiss`, and `openSetup` run on iOS. On Android they do nothing. A destroyed controller throws `FailedError` from `This Platform Pay has been destroyed.`

`usePlatformPay` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. It also reports `supported`. The hook loads when `enabled` is not `false`. `enabled: false` is idle during render, and present, update, dismiss, openSetup, and reload reject immediately while disabled. `PlatformPayButton` takes a `platformPay` prop with `present` from the hook, presents on press, and calls `onComplete`. It does not take `onPress`.

`ButtonType` and `ButtonStyle` were replaced by `PlatformPayButtonType` and `PlatformPayButtonAppearance`. `IsGooglePaySupportedParams` was removed. Pass `testEnv` and `existingPaymentMethodRequired` on `googlePay` when creating the controller, then call `isSupported()` with no arguments. The wallet `ConfirmParams` was removed with `confirmPlatformPayPayment` and `confirmPlatformPaySetupIntent`. Use `applePay` and `googlePay` on the create options. `ApplePaySheetError`, `ApplePaySheetErrorType`, and `InvalidShippingField` have no 1.0 replacement. `update()` accepts only cart items and shipping methods.

`createPlatformPayPaymentMethod` returns `{ paymentMethod, shippingContact? }`. A shopper cancel throws `CanceledError`. `useCreatePlatformPayPaymentMethod` reports `status` of `idle`, `loading`, or `error`.

`@stripe/stripe-react-native` still exposes the previous Platform Pay functions, which resolve `{ error }`, until an app switches imports.

### Customer Sheet

Old: `CustomerSheet.initialize`, `CustomerSheet.present`, and `CustomerSheet.retrievePaymentOptionSelection` from `@stripe/stripe-react-native`. A failed call resolves `{ error }` on a flat `{ paymentOption?, paymentMethod?, error? }` result. `CustomerSheet.Component` presents when `visible` is true. Present options use `presentationStyle` and `animationStyle`.

New: `createCustomerSheet(client, options)` and `useCustomerSheet({ getConfiguration, client, enabled })` from `@stripe/react-native-payments`. These calls throw `StripeError`. They do not return `{ error }`. There is no `CustomerSheet.initialize`, no `CustomerSheet.Component`, and no Customer Sheet `resetCustomer`. `resetPaymentSheetCustomer()` stays the process-wide Payment Sheet call.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createCustomerSheet } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createCustomerSheet(client, {
  customerId,
  customerEphemeralKeySecret,
  setupIntentClientSecret,
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await sheet.present();
```

Pass either `customerId` with `customerEphemeralKeySecret` (optional `setupIntentClientSecret` and `customerAdapter`) or a Customer Session with `intentConfiguration` and `clientSecretProvider`. Passing both is a type error.

`present` and `retrievePaymentOptionSelection` resolve a `CustomerSheetResult`: `selected`, `canceled`, or `failed`. `failed` carries a `StripeError`. `selected` carries the payment option and, when there is one, the PaymentMethod. `present` takes `timeout`, `iosPresentationStyle`, and `iosAnimationStyle`. `presentationStyle` and `animationStyle` are not on this package.

`useCustomerSheet` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. The hook loads when `enabled` is not `false`, and `reload` runs `getConfiguration` again. `enabled: false` is idle during render, and present, retrieve, and reload reject immediately while disabled. The hook destroys the native sheet on unmount and on reload.

`allowsRemovalOfLastSavedPaymentMethod` is in preview and may be removed.

`customerAdapterFetchPaymentMethodsCallback` resolves code `Failed` and `Internal error: no customer adapter fetch payment methods callback` on iOS and Android when nothing is waiting.

`@stripe/stripe-react-native` still exposes `CustomerSheet.initialize`, `CustomerSheet.present`, `CustomerSheet.retrievePaymentOptionSelection`, and `CustomerSheet.Component`, which resolve `{ error }`, until an app switches imports.

### Address Sheet

Old: `<AddressSheet visible onSubmit onError />` from `@stripe/stripe-react-native`. Submit calls `onSubmit` with the address. Cancel and failure both call `onError` (`AddressSheetError.Canceled` or `AddressSheetError.Failed`). `presentationStyle` and `animationStyle` sit on the component. The host keeps `visible` in sync with dismiss.

New: `<AddressSheet visible client onSubmit onError />` from `@stripe/react-native-payments`. Pass `client`, or mount `StripeClientProvider`. A missing client sends `null` and does not throw.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { AddressSheet } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

<AddressSheet
  visible
  client={client}
  sheetTitle="Shipping address"
  primaryButtonTitle="Use this address"
  defaultValues={{ name: 'Jane Doe', address: { country: 'US' } }}
  additionalFields={{ phoneNumber: 'optional' }}
  allowedCountries={['US', 'GB']}
  onSubmit={(address) => {
    setAddress(address);
  }}
  onError={(error) => {
    setError(error);
  }}
/>
```

`onSubmit` receives the collected address (`CollectAddressResult`). `onError` receives a `StripeError`. Cancel arrives as code `Canceled`. `presentationStyle` and `animationStyle` apply on iOS.

`AddressSheetView` on iOS sets `AddressViewController.Configuration.apiClient` from the client's publishable key and `stripeAccountId`. On Android, `AddressSheetView` passes that client's publishable key to `AddressLauncher.present`, which drops `stripeAccountId`. A null `client` prop presents with the process client.

`@stripe/stripe-react-native` still exposes `<AddressSheet visible onSubmit onError />` until an app switches imports. It sends no `client`, so that view keeps the process client.

### Checkout

Old: `createCheckoutElements` and `useCheckoutElements` from `@stripe/stripe-react-native`. `confirm` resolves `{ status: 'completed', paymentStatus }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. The controller can expose a Shipping Address Element, an Express Checkout Element, and `clearLocalCustomerData`.

New: `createCheckout(client, options)` and `useCheckout({ getConfiguration, client, enabled })` from `@stripe/react-native-payments/checkout`. These calls throw `StripeError`. They do not return `{ error }`. `confirm` resolves a `CheckoutResult`: `succeeded` (with `paymentStatus` of `paid`, `unpaid`, or `noPaymentRequired`), `canceled`, or `failed`. `failed` carries a `StripeError`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createCheckout } from '@stripe/react-native-payments/checkout';

const client = createStripeClient({ publishableKey: 'pk_...' });

const checkout = await createCheckout(client, {
  clientSecret: 'cs_test_...',
  returnURL: 'myapp://stripe-redirect',
  paymentElement: {},
  currencySelectorElement: {},
});

const result = await checkout.confirm();
```

`useCheckout` reports `status` of `idle`, `loading`, `ready`, `updating`, `confirming`, or `error`. The hook loads when `enabled` is not `false`, and `reload` runs `getConfiguration` again. Status is `confirming` while `confirm()` runs. `checkout.paymentElement` is the only Payment Element for that controller, and it is the same instance for the controller's life. `CheckoutPaymentElementView` takes that element. `paymentElement.present()` shows it as a sheet.

`currencySelectorElement` on create, `checkout.currencySelectorElement`, and `CheckoutCurrencySelectorElementView` are the currency selector. There is no client `adaptivePricing` flag. `runServerUpdate` keeps the native timeout, which is 20 seconds on Android.

This checkout has no `updateBillingAddress`, no Shipping Address Element, no Express Checkout Element, and no `clearLocalCustomerData`. Do not pass a checkout handle to `createPaymentSheet` or `createEmbeddedPaymentElement`.

`createCheckout`, `useCheckout`, `CheckoutPaymentElement`, `CheckoutPaymentElementView`, and `CheckoutCurrencySelectorElementView` are in preview and may be removed.

`@stripe/stripe-react-native` still exposes `createCheckoutElements` and `useCheckoutElements` until an app switches imports.

### Link Controller

Old: `initLinkController`, `presentLinkController`, and `confirmLinkControllerSetupIntent` from `@stripe/stripe-react-native`. A failed init, present, or confirm resolves `{ error }`. `useLinkController()` returns `{ loading, initLinkController, presentLinkController, confirmLinkControllerSetupIntent }`.

New: `createLinkController(client, config)` and `useLinkController({ getConfiguration, client })` from `@stripe/react-native-payments/link`. These calls throw `StripeError`. They do not return `{ error }`. `present` resolves `{ status: 'completed', paymentMethod, paymentMethodPreview? }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `confirmSetupIntent` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `failed` carries a `StripeError`. `confirmSetupIntent` confirms with the payment method from the last completed `present()`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createLinkController } from '@stripe/react-native-payments/link';

const client = createStripeClient({ publishableKey: 'pk_...' });

const link = await createLinkController(client, {
  merchantDisplayName: 'Example Ltd.',
  email: 'jenny@example.com',
});

const presented = await link.present();
const confirmed = await link.confirmSetupIntent('seti_..._secret_...');
await link.destroy();
```

A missing `merchantDisplayName` throws `FailedError` with `merchantDisplayName is required.` One controller is live. Creating another destroys the previous. `present` and `confirmSetupIntent` on a destroyed controller resolve `{ status: 'failed', error }`.

`useLinkController` reports `status` of `idle`, `loading`, `ready`, or `error`. The hook creates the controller when it mounts and destroys that controller when it unmounts. Pass `{ client }`, or mount `StripeClientProvider`.

`initLinkController`, `presentLinkController`, `confirmLinkControllerSetupIntent`, and the `loading` flag are not part of the 1.0 payments API.

`createLinkController`, `useLinkController`, and `LinkAppearance` are in preview and may be removed.

`@stripe/stripe-react-native` still exposes `initLinkController`, `presentLinkController`, `confirmLinkControllerSetupIntent`, and `useLinkController` until an app switches imports.

### Card entry

Old: `CardField`, `CardForm`, `AuBECSDebitForm`, and `StripeContainer` from `@stripe/stripe-react-native`. `CardForm` takes `placeholders` and `defaultValues`. Its ref methods are `focus` and `blur`. Keyboard dismissal uses `StripeContainer`.

New: `CardField`, `CardForm`, and `AuBECSDebitForm` from `@stripe/react-native-payments`. `StripeContainer` is not part of this package. Put the card view in a `ScrollView` with `keyboardShouldPersistTaps` and call `blur()` on `CardField` or `CardForm` to dismiss the keyboard. `CardField` ref methods are `focus`, `blur`, and `clear`. `CardForm` ref methods are `focus`, `blur`, and `clear` on iOS and Android. On Android, `clear()` sets the country back to `androidDefaultValues.countryCode` when that default is set. Android placeholders and default values are `androidPlaceholders` and `androidDefaultValues`. `placeholders` and `defaultValues` are not props. iOS ignores `androidPlaceholders` and `androidDefaultValues`. `CardForm` has no `postalCodeEnabled`. `AuBECSDebitForm` has no ref methods. `dangerouslyGetFullCardDetails` defaults to false. These views pair with `createPaymentMethod` and `confirmPayment`. They have no `create`, `present`, or `getConfiguration`.

`onCardChange`, `onFormComplete`, and `onComplete` keep their names. The nested style and details types keep their fields.

```tsx
import { useRef } from 'react';
import { Button, ScrollView } from 'react-native';
import { CardForm } from '@stripe/react-native-payments';
import type { CardFormView } from '@stripe/react-native-payments';

const cardForm = useRef<CardFormView.Methods>(null);

<ScrollView keyboardShouldPersistTaps="handled">
  <CardForm
    ref={cardForm}
    androidDefaultValues={{ countryCode: 'US' }}
    onFormComplete={(card) => {
      setComplete(card.complete);
    }}
    style={{ height: 260 }}
  />
  <Button title="Clear" onPress={() => cardForm.current?.clear()} />
</ScrollView>
```

`@stripe/stripe-react-native` still exposes `CardField`, `CardForm`, `AuBECSDebitForm`, and `StripeContainer` until an app switches imports.

### Payment method messaging

Old: `<PaymentMethodMessagingElement configuration appearance onStateChange />` from `@stripe/stripe-react-native`. The host keeps `configuration` in state and reads `onStateChange` (`loading`, `loaded`, `no_content`, or `failed`).

New: `createPaymentMethodMessaging(client, options)` and `usePaymentMethodMessaging({ getConfiguration, client, enabled })` from `@stripe/react-native-payments`. Render `<PaymentMethodMessagingElement element={…} appearance={…} />`. The view has no `configuration` prop and no `onStateChange` prop. Options are `amount`, `currency`, and optional `locale`, `country`, and `paymentMethodTypes`. `appearance` stays on the view. `PaymentMethodMessagingElementStyle` stays, and the default style is `automatic`. The view height follows the native content. `createPaymentMethodMessaging` does not call `installStripeClient`. The view passes that client to `PaymentMethodMessagingElementView`. `PaymentMethodMessagingElementView` configures on iOS with the client you pass. On Android, `PaymentMethodMessagingElementView` fails with `stripeErrorCode: 'client_mismatch'` when its client differs from the process client, including after `PaymentConfiguration` drift.

`usePaymentMethodMessaging` reports `status` of `idle`, `loading`, `loaded`, `no_content`, or `error`. `idle` means `enabled` is false. `error` is set when `status` is `error`. `reload()` runs `getConfiguration` again and replaces the native handle. The hook destroys that handle on unmount. Pass `{ client }`, or mount `StripeClientProvider`.

`createPaymentMethodMessaging` returns a controller with `status` (`loading`, `loaded`, `no_content`, or `destroyed`), `error`, `update(options)`, and `destroy()`. A non-integer `amount` fails configuration. Unknown `paymentMethodTypes` entries are dropped. In development, that drop is logged.

iOS and Android both require `amount` and `currency`, reject a non-integer, NaN, or infinite `amount` with `amount must be an integer`, and drop unknown `paymentMethodTypes` in development. iOS also rejects an `amount` outside the signed 64-bit integer range with that message. Android reads `amount` as a double and stores a long, and it does not reject a finite integral value above that range.

`createPaymentMethodMessaging`, `usePaymentMethodMessaging`, `PaymentMethodMessagingElement`, and `PaymentMethodMessagingElementStyle` are in preview and may be removed.

```tsx
import {
  PaymentMethodMessagingElement,
  PaymentMethodMessagingElementStyle,
  usePaymentMethodMessaging,
} from '@stripe/react-native-payments';

const messaging = usePaymentMethodMessaging({
  getConfiguration: async () => ({
    amount: 5000,
    currency: 'usd',
    country: 'US',
    paymentMethodTypes: ['klarna', 'affirm', 'afterpay_clearpay'],
  }),
});

if (messaging.status === 'error') {
  return <Text>{messaging.error?.message}</Text>;
}

<PaymentMethodMessagingElement
  element={messaging}
  appearance={{ style: PaymentMethodMessagingElementStyle.Light }}
/>
```

`@stripe/stripe-react-native` still exposes `<PaymentMethodMessagingElement configuration appearance onStateChange />` until an app switches imports.

## @stripe/react-native-onramp

Every export of `@stripe/react-native-onramp` is in preview. Install the package and rebuild the app: it autolinks its native module like any other package. `pod 'stripe-react-native/Onramp'` fails `pod install`, and `StripeSdk_includeOnramp` is ignored. The Stripe Expo config plugin no longer takes `includeOnramp`; remove a leftover `pod 'stripe-react-native/Onramp'` line from an earlier prebuild, or run `expo prebuild --clean`. StripeCryptoOnramp captures identity documents with the camera, so iOS needs `NSCameraUsageDescription`, and iOS terminates the app when the camera opens without it. In Expo, add `@stripe/react-native-onramp` to `plugins`: it sets the key only if the app has not, and takes `cameraPermission` to set the string. In a bare app, add the key to `Info.plist`. Android needs nothing. This package depends on `@stripe/react-native-core` and `@stripe/react-native-payments`, and uses the platform floor core owns. `LinkAppearance`, `ApplePayBaseParams`, and `ApplePayPaymentMethodParams` come from `@stripe/react-native-payments`. The `OnrampSdk` native module lives in `@stripe/react-native-onramp` (`stripe-react-native-onramp`, which links StripeCryptoOnramp). `@stripe/stripe-react-native` no longer exports `useOnramp`, the `Onramp` namespace, or the Onramp types.

Old: `useOnramp()` from `@stripe/stripe-react-native` returns `configure` and one async function per step. Each resolves `{ error }` on failure, and status literals are PascalCase (`Consented`, `Denied`, `Confirmed`, `UpdateAddress`).

New: `createOnramp(client, options)` resolves an `OnrampSession`, and every step is a function that takes the session first. `StripeOnrampProvider` creates the session in React, and `useOnramp()` reads it. Each step also has a hook. Functions throw `StripeError` and do not return `{ error }`. Status literals are camelCase (`consented`, `denied`, `confirmed`, `updateAddress`).

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import {
  authorize,
  createOnramp,
  hasLinkAccount,
} from '@stripe/react-native-onramp';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

const onramp = await createOnramp(client, {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' },
});

if (await hasLinkAccount(onramp, 'jane@example.com')) {
  const result = await authorize(onramp, linkAuthIntentId);
}
```

| Old | New |
| --- | --- |
| `configure(config)` | `createOnramp(client, options)` or `StripeOnrampProvider` |
| `hasLinkAccount(email)` resolves `{ hasLinkAccount }` | `hasLinkAccount(onramp, email)` resolves `boolean` |
| `authorize(id)` resolves `{ status: 'Consented', customerId }` | `authorize(onramp, id)` resolves `{ status: 'consented', customerId }` |
| `registerLinkUser(info)` resolves `{ customerId }` | `registerLinkUser(onramp, info)` resolves the customer id |
| `registerWalletAddress(address, network)` | `registerWalletAddress(onramp, { walletAddress, network })` |
| `deleteWalletAddress(walletId)` | `deleteWalletAddress(onramp, walletId)` |
| `getWalletOwnershipChallenge(address, network)` resolves `{ challenge }` | `getWalletOwnershipChallenge(onramp, { walletAddress, network })` resolves the challenge |
| `submitWalletOwnershipSignature(challengeId, signature)` resolves `{ consumerWallet }` | `submitWalletOwnershipSignature(onramp, { challengeId, signature })` resolves the wallet |
| `fulfillKycRequirements()` resolves `{ status: 'Submitted' }` | `fulfillKycRequirements(onramp)` resolves `{ status: 'submitted' }`, `pendingVerification`, or `notRequired` |
| `presentTermsAndConditionsIfNeeded()` and `presentTermsOfServiceIfNeeded()` resolve `{ status: 'Accepted' }` | Both take the session and resolve `{ status: 'accepted' }` or `notRequired` |
| `presentKycInfoVerification(address \| null)` | `presentKycInfoVerification(onramp)`, then `result.updateAddress(address)` |
| `presentUserAttestation()` resolves `{ status: 'Confirmed' }` | `presentUserAttestation(onramp)` resolves `void` |
| `collectPaymentMethod(type, params)` then `createCryptoPaymentToken()` | `collectPaymentMethod(onramp, type, params)` resolves `createCryptoPaymentToken` with the display data |
| `isSamsungPaySupported()` | `isSamsungPaySupported(onramp)`; Android needs `samsungPay` in the `createOnramp` options |
| `getCryptoTokenDisplayData(token)` resolves `{ displayData }` | `getCryptoTokenDisplayData(onramp, token)` resolves the display data |
| `performCheckout(id, provideSecret)` | `performCheckout(onramp, id, getCheckoutClientSecret)`; the callback receives the session id |
| `logOut()` | `logOut(onramp)` |
| `isAuthError(error)` | `isAuthError(error)` on a thrown error, plus `refreshLinkAuth` and `withLinkAuthRetry` |

`createOnramp` does not call `installStripeClient`. Install the client first, as the example does, or mount a root `StripeClientProvider`. `configureOnramp`, and so `createOnramp`, rejects any other client with `stripeErrorCode: 'client_mismatch'` on iOS and Android. On Android, `configureOnramp` also rejects an installed client with a `stripeAccountId`. `StripeOnrampProvider` fails the same way when its `client` prop, or a nested `StripeClientProvider` client, differs from the installed process client. Only one session is active at a time, and `createOnramp` destroys the previous session before it configures, so the provider ends any active Onramp session before it fails. A `performCheckout` running on that session rejects with 'This Onramp session has been destroyed.' The provider does not install that client. After the root `StripeClientProvider` switches clients, a provider that follows it can stay in `error` with `client_mismatch`; call `reload()` from `useOnramp`. `destroy()` and provider unmount end the JS session only. The native coordinator stays until the next `createOnramp` or `logOut`. On Android, a JS reload also ends it. On iOS, it stays across a JS reload until the app restarts; the reload only fails a checkout that is waiting for its client secret.

`logOut(onramp)` logs out and destroys the session. On iOS and Android, Onramp is no longer configured, the session is not `ready`, hook `can*` flags are false, and a later call throws. Call `createOnramp` again before the next step. On Android, after another client was installed, `logOut` fails with `client_mismatch` like the other session calls that use the coordinator or presenter, including `OnrampSdk.authenticateUserWithToken`. It does not log out natively, and it still destroys the session.

`attachKycInfo`, `updatePhoneNumber`, `authenticateUserWithToken`, `verifyIdentity`, `retrieveMissingIdentifiers`, and `submitIdentifiers` take the session first and resolve the success value.

Pass `getAuthIntentId` to `createOnramp` or `StripeOnrampProvider` to let `refreshLinkAuth`, `withLinkAuthRetry`, and the auth-gated hooks re-authenticate an expired Link session once.

`collectPaymentMethod` takes `Card`, `BankAccount`, `CardAndBankAccount`, `PlatformPay`, or `SamsungPay`. `SamsungPay` is Android only and needs `samsungPay` in the `createOnramp` options.

