# CHANGELOG

## Unreleased

**Breaking changes**

* [Changed] Apps that install `@stripe/stripe-react-native` also install `@stripe/react-native-connect`, because Connect's native views now live in that package.
* [Changed] Connect sign-in, CSV export, and Android deep links now run in `@stripe/react-native-connect`.
* [Changed] Android apps that stored Connect deep links with `StripeSdkModule.storeStripeConnectDeepLink` should remove that call, because the interceptor activity stores the links, or call `StripeConnectModule.storeStripeConnectDeepLink` instead.
* [Changed] Apps that use Crypto Onramp install `@stripe/react-native-onramp`, because Onramp's native module now lives in that package.
* [Removed] The Expo `includeOnramp` option, the `StripeSdk_includeOnramp` Gradle property, and the `stripe-react-native/Onramp` Podfile subspec are removed; install `@stripe/react-native-onramp` instead.
* [Removed] `initStripe` and `StripeProvider` are removed; create a client with `createStripeClient` and mount `StripeClientProvider` from `@stripe/react-native-core`, and set `threeDSecure` and `advancedFraudSignalsEnabled` on the root provider or with `configureStripe`.
* [Removed] `InitStripeParams` and `InitialiseParams` are no longer exported from `@stripe/stripe-react-native`.
* [Removed] `setReturnUrlSchemeOnAndroid` is removed, so Android confirm no longer sends `urlScheme://safepay` and, unless the app passes `returnURL`, sends no return URL and opens the payment page in the browser instead of inside the app.
* [Added] `@stripe/react-native-onramp` exports `createOnramp`, `StripeOnrampProvider`, `useOnramp`, and the Link sign-in and account calls. `createOnramp` runs on the client you pass. On iOS, `authenticateUserWithToken` uses the installed client.
* [Changed] `OnrampSdk.configureOnramp` on Android uses the client passed in. It fails with `stripeErrorCode: 'client_mismatch'` when that client has a `stripeAccountId`, because the native configuration takes a publishable key and no account.
* [Changed] `@stripe/stripe-react-native` and `@stripe/react-native-payments` allow only one Payment Sheet, Flow Controller, Customer Sheet, or Embedded Payment Element to be live at a time, and a second one fails until the first is dismissed or unmounted.

**Changes**

* [Added] `@stripe/react-native-core` provides `createStripeClient`, `StripeClientProvider`, and the other client APIs that apps import directly.
* [Added] `@stripe/react-native-core`: `resolveClientArgs(client)` returns the publishable key and account to pass to a native call without installing the client.
* [Changed] Calls from `@stripe/stripe-react-native` use the installed client ([the process client](docs/migration-1.0.md#the-process-client)).
* [Changed] `@stripe/stripe-react-native` now calls the payments native module directly, with no change to the public API.
* [Added] `client.createRadarSession()` creates the Radar session on the client it is called on, without installing that client.
* [Added] `@stripe/react-native-payments` exports `AddressSheet`, with the same props as the root `AddressSheet` plus `client`. Without `client`, the sheet uses the provider's client. On iOS the sheet runs on that client. On Android it uses that client's publishable key and ignores `stripeAccountId`.
* [Added] `@stripe/react-native-payments` exports `CardField`, which keeps card details in the native view unless `dangerouslyGetFullCardDetails` is set, so apps create or confirm a card payment method without passing the card number.
* [Added] `@stripe/react-native-payments` exports `CardForm` and `AuBECSDebitForm`; `CardForm` has `clear()` on its ref, and Android placeholders and default values use `androidPlaceholders` and `androidDefaultValues`.
* [Added] `@stripe/react-native-payments` exports `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, `createTokenForCVCUpdate`, `SetupIntent`, and `PaymentMethod`; each function takes a `StripeClient` first and throws on failure. `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` run on the client passed in. On Android, `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, and `handleNextActionForSetup` also run on the client passed in. On iOS those four calls use the installed client, and a different client fails with `stripeErrorCode: 'client_mismatch'`.
* [Added] `@stripe/react-native-payments` exports `useConfirmPayment`, `useConfirmSetupIntent`, `useHandleNextAction`, `useHandleNextActionForSetup`, `useCreatePaymentMethod`, and `useCreateTokenForCVCUpdate`, which report loading and error state for those headless calls. `useCreatePaymentMethod` and `useCreateTokenForCVCUpdate` run on the client passed in. On Android, `useConfirmPayment`, `useConfirmSetupIntent`, `useHandleNextAction`, and `useHandleNextActionForSetup` also run on the client passed in. On iOS those four hooks use the installed client, and a different client fails with `stripeErrorCode: 'client_mismatch'`.
* [Added] `confirmPayment` and `confirmSetupIntent` accept `returnURL` on both platforms; iOS sends `iosUrlScheme://safepay` when `returnURL` is empty or missing and `iosUrlScheme` is set, and sends no return URL when `iosUrlScheme` is unset.
* [Added] `@stripe/react-native-payments` exports `createPaymentMethodMessaging` and `PaymentMethodMessagingElement`. On iOS the element runs on the client passed in. On Android install that client first; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`.
* [Added] `@stripe/react-native-payments` exports `usePaymentMethodMessaging`, which loads Payment Method Messaging for `PaymentMethodMessagingElement` and reloads it with `reload()`.
* [Added] `@stripe/react-native-payments` exports `createPlatformPayPaymentMethod` and `useCreatePlatformPayPaymentMethod`, which present Apple Pay or Google Pay and return a PaymentMethod without confirming an intent. Each call runs on the client passed in. Shipping and coupon callbacks live on `applePay` and return the sheet update.
* [Added] `@stripe/react-native-payments/checkout` exports `createCheckout(client, options)`, which creates a Checkout Session controller. On iOS Checkout runs on the client passed in. On Android install that client first; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. Checkout events come from the payments module, so an app that installs only core and payments can use Checkout on iOS.
* [Added] `@stripe/react-native-payments/checkout` exports `useCheckout`, `CheckoutPaymentElementView`, and `CheckoutCurrencySelectorElementView`. The hook loads a Checkout Session, and the views render the Payment Element and the currency selector inline.
* [Added] `@stripe/react-native-payments/checkout` exports `CheckoutExpressCheckoutElementView`. `createCheckout` and `useCheckout` accept `expressCheckoutElement`, and the element is `null` when no express payment method is available.
* [Added] `@stripe/react-native-payments` exports `createCustomerSheet` and `useCustomerSheet`. On iOS Customer Sheet runs on the client passed in; card number lookup still uses the installed client, and US bank account linking needs that client to be the installed one. On Android install that client first and keep it installed while you use the sheet; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. `retrievePaymentOptionSelection()` with nothing saved returns `{ status: 'canceled' }`. `allowsRemovalOfLastSavedPaymentMethod` is preview. Customer Sheet events come from the payments module, so an app that installs only core and payments can use Customer Sheet on iOS.
* [Added] `@stripe/react-native-payments` exports preview `createLinkController` and `useLinkController` for Link Controller. `createLinkController` and `present` run on the client passed in. `confirmSetupIntent` needs that client to be the installed one. `present` and `confirmSetupIntent` resolve `completed`, `canceled`, or `failed`. `destroy` releases the native controller.
* [Added] `@stripe/react-native-payments` exports `createPaymentSheet` and `resetPaymentSheetCustomer`; `createPaymentSheet` takes a `StripeClient` and returns a controller with `present`, `update`, and `destroy`, and `applePay.setOrderTracking` returns named order-tracking fields.
* [Added] `@stripe/react-native-payments` exports `createEmbeddedPaymentElement`, `useEmbeddedPaymentElement`, and `EmbeddedPaymentElementView`; the element runs on the client you pass, and on Android it loads when the view mounts.
* [Added] `@stripe/react-native-payments` exports `createFlowController`, `usePaymentSheet`, and `useFlowController`; Flow Controller `present` shows the payment options and `confirm` charges the selected option.
* [Added] `@stripe/react-native-payments` exports `createPlatformPay`, `usePlatformPay`, and `PlatformPayButton`; `createPlatformPay` takes a `StripeClient` and an `intent` with `onConfirm`, and `present` keeps the Apple Pay sheet open until the payment is confirmed. Shipping callbacks live on `applePay`. Coupon callbacks live on `createPlatformPayPaymentMethod`.
* [Added] `@stripe/react-native-payments` exports the `PaymentSheet` namespace with its enum values, `AddressDetails`, `PaymentMethodMessagingElementAppearance`, `PaymentMethodMessagingElementStyle`, and `PaymentMethodLayout`.

**Fixes**

* [Fixed] Android: `presentPaymentSheet` and `confirmPaymentSheetPayment` no longer return a `Timeout` error instead of the real result when the `presentPaymentSheet` timeout runs out after the sheet has reported a completed payment, while the options sheet is closing with a payment method selected, or after payment options time out with a payment method already selected.
* [Fixed] iOS: an Embedded Payment Element screen no longer shows, updates, or confirms another screen's element after that other screen has loaded. Confirm with no element now resolves Failed instead of hanging.
* [Fixed] iOS: a second `createPlatformPayPaymentMethod` or `createPlatformPayToken` while Apple Pay is open, and `createPlatformPayPaymentMethod` while `confirmPlatformPay` is open or the other way round, now fails with `Apple Pay is already in progress` instead of replacing the first call.
* [Fixed] iOS: `dismissPlatformPay` now settles an open `createPlatformPayPaymentMethod` promise as canceled.
* [Fixed] iOS: `createPlatformPayPaymentMethod` and `createPlatformPayToken` called while another screen is closing now open Apple Pay after that screen has closed. Before, the sheet did not open and the promise never settled.
* [Fixed] iOS: Apple Pay waits for another screen's opening or closing transition before `confirmPlatformPay` or `createPlatformPay` presents the sheet.
* [Fixed] iOS: if Apple Pay cannot wait for another screen's transition, `createPlatformPayPaymentMethod`, `createPlatformPayToken`, `confirmPlatformPay`, and `createPlatformPay` present the sheet at once instead of waiting for a completion that may never come.
* [Fixed] iOS: `setOrderTracking` now lets the Apple Pay sheet finish on iOS 15 after a successful payment.
* [Fixed] iOS: Apple Pay now applies `supportedCountries` from JavaScript for `createPlatformPayPaymentMethod`, `confirmPlatformPay`, and onramp Apple Pay.
* [Fixed] Customer Sheet now matches each adapter or SetupIntent answer to the request that asked for it, reports an error from the app instead of hanging, and fails open requests when the sheet is replaced or the module is invalidated.
* [Fixed] Customer Sheet `initialize` and `present` now answer once, a failed `initialize` keeps the previous sheet, a present timeout no longer closes a later sheet, Android `present` with a `timeout` returns `Timeout` when the sheet closes, and `CustomerSheetError` includes `Timeout`.
* [Fixed] Customer Sheet `fetchPaymentMethods` now fails when a returned payment method cannot be read, instead of dropping that payment method.
* [Fixed] Android: Address Sheet uses the publishable key of the Stripe client installed when the sheet opens.
* [Fixed] Android: Address Sheet reports a missing activity instead of failing silently, and applies props from the same commit before presenting.
* [Fixed] iOS: Address Sheet reports that Stripe has not been initialized when the process client is missing, even if a previous publishable key is still set.
* [Fixed] When two custom payment method confirmations overlap, each one now completes from the result sent with its request id.
* [Fixed] Android: `PaymentMethodMessagingElement` now rejects a non-integer `amount` instead of truncating it.
* [Fixed] iOS: `PaymentMethodMessagingElement` now rejects a non-integer `amount`, drops unknown `paymentMethodTypes`, and reapplies its props after the native view is recycled.
* [Fixed] iOS: a second `confirmPayment` started while one is open no longer drops the first result, and `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, and `handleNextActionForSetup` return Failed with `A payment confirmation is already in progress.` when called while another of them is still open.
* [Fixed] iOS: `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` report that Stripe has not been initialized when the process client is missing, even if a previous publishable key is still set.
* [Fixed] iOS: when Stripe reports success without returning the intent, `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, and `handleNextActionForSetup` return Failed with a message to check its status before retrying. Before, `confirmSetupIntent` crashed and the others never finished.
* [Fixed] Android: `confirmPayment`, `confirmSetupIntent`, `handleNextAction`, and `handleNextActionForSetup` now return a `Failed` error that says to check the intent status before retrying if the host activity is destroyed while the confirmation is open, and a second confirmation started while one is open now returns Failed.
* [Fixed] Android: Embedded Payment Element fails a `confirm()` that cannot finish with a message to check the PaymentIntent or SetupIntent status before retrying, and a second confirm while one is open on a view with a surface id returns Failed.
* [Changed] Android: a failed Embedded Payment Element `update()` now resolves `{ status: 'failed', message }` instead of `null`.
* [Fixed] Link Controller now settles every promise: destroying it answers a pending present or SetupIntent confirmation, a second present or confirmation while one is open fails, and a slower older initialization no longer replaces a newer controller.
* [Fixed] Android: Payment Sheet matches each deferred confirm answer to its request, keeps the newest Flow Controller load, and settles confirm once. After a failed Flow Controller load, load the sheet again before you present or confirm.
* [Fixed] Android: with `customFlow`, `presentPaymentSheet` now returns the `Timeout` error also when a payment method was already chosen.
* [Fixed] Android: with `customFlow`, an icon that cannot be drawn no longer fails `initPaymentSheet` or `presentPaymentSheet`; `paymentOption.image` is then an empty string.
* [Fixed] Android: calling `initPaymentSheet` while a Payment Sheet is open no longer leaves `presentPaymentSheet` waiting forever. It now returns the open sheet's result.
* [Changed] Android: `initPaymentSheet` without a payment intent secret, setup intent secret, or intent configuration now returns Failed.
* [Fixed] Android: Payment Sheet and Embedded Payment Element each ignore the other's deferred confirm events, so an app that loaded both no longer creates two intents.
* [Fixed] iOS: Payment Sheet keeps the newest load, waits for each deferred confirm answer by request id, tags each deferred confirm event with its source, settles present and confirm once, and returns Failed when a second confirm starts while one is open. Payment Sheet and Embedded Payment Element each ignore the other's deferred confirm events.

## 0.88.1 - 2026-12-22

**Fixes**

* [Fixed] iOS: Scrolling a screen no longer opens a dialog from an inline Connect component, such as `ConnectNotificationBanner`, when the scroll starts on one of its buttons or rows.
* [Fixed] Android: `threeDSecureParams.nextButton` customization is now applied to the Next button instead of the Select button.
* [Fixed] iOS: `defaultBillingDetails.address` is no longer dropped in PaymentSheet, EmbeddedPaymentElement, and CustomerSheet when one of its fields is `null`. Onramp's `presentKycInfoVerification` also accepts an address with `null` fields instead of returning an error.

## 0.88.0 - 2026-12-15

**Features**

* [Added] Connect: Added the `ConnectNotificationBanner` embedded component, which shows the connected account's open tasks, like onboarding requirements and risk interventions, inline in your own screen.

**Fixes**

* [Fixed] Android: Connect account onboarding now lists the bank accounts linked through Financial Connections. Previously the payout step reset with "We encountered an error while loading data." after the customer linked their accounts.
* [Fixed] Android: Connect's deep-link handler now only handles `stripe-connect://` links addressed to your app's application ID, so it no longer appears in the "Open with" chooser for other apps' links. If your app registers the `stripe-connect` URL scheme itself, remove it.

## 0.87.0 - 2026-12-08

**Features**

* [Added] Added `linkCardBrandAcceptance` to Crypto Onramp configuration for filtering accepted card brands in Link passthrough mode on iOS and Android. Wallet card brand filters are configured separately: use the existing `samsungPay.allowedCardBrands` in `configure` for Samsung Pay and `applePay.supportedNetworks` in `collectPaymentMethod` for Apple Pay.
* [Added] Android: Added `googlePayCardBrandAcceptance` to Crypto Onramp configuration for filtering Google Pay card brands independently of Link.

## 0.86.0 - 2026-12-01

See our [migration guide](https://github.com/stripe/stripe-react-native/blob/master/MIGRATING.md) to migrate the breaking changes in 0.86.

**Breaking changes**

* [Changed] Minimum supported React Native version is now 0.87 (previously 0.75).
* [Changed] Minimum supported Expo SDK is now 58.
* [Changed] `PaymentSheet.PaymentMode.captureMethod` is now required. If you previously did not set `captureMethod`, use the same value set on during `PaymentIntent` creation on your backend.
* [Changed] `IntentConfiguration.mode` now requires an explicit `type` (`'payment'` or `'setup'`). Previously the mode was inferred from whether `amount` was present.
* [Removed] `AddressSheetProps.googlePlacesApiKey`, deprecated in 0.83.0. Address autocomplete no longer requires a Google Places API key.
* [Changed] Updated Stripe iOS SDK from 26.16.1 to 27.0.0. See the [stripe-ios 27.0.0 changelog](https://github.com/stripe/stripe-ios/releases/tag/27.0.0) and [MIGRATING.md](https://github.com/stripe/stripe-ios/blob/master/MIGRATING.md).
* [Changed] Updated Stripe Android SDK from 23.26.0 to 24.0.0. See the [stripe-android 24.0.0 changelog](https://github.com/stripe/stripe-android/releases/tag/v24.0.0) and [MIGRATING.md](https://github.com/stripe/stripe-android/blob/master/MIGRATING.md).
* [Changed] iOS: Apps that include Onramp (the `stripe-react-native/Onramp` pod or the Expo `includeOnramp` option) now require Xcode 26.4 or later. `pod install` now enables the `Identity` package trait on the Stripe iOS Swift package, which StripeCryptoOnramp requires as of stripe-ios 27.0.0.
* [Changed] Android: `minSdkVersion` is now 24 (previously 23) and `compileSdkVersion` must be 37 or higher (previously 36).
* [Changed] The native SDKs now use Stripe API version `2026-09-30.endive` instead of `2020-08-27`. Your server can keep using its current API version.

**Features**

* [Added] Added `allowedPaymentMethodTypes` and `excludedPaymentMethodTypes` to `IntentConfiguration`. If your server creates the PaymentIntent or SetupIntent with `allowed_payment_method_types` or `excluded_payment_method_types`, set the matching property to the same list.

**Fixes**

* [Fixed] iOS: Connect now blocks top-frame WebView navigation away from the hosted Connect page for every navigation type (previously only navigation triggered by a click was blocked), and routes it to the system browser instead.
* [Fixed] Connect popups (e.g. links that open a new window) now open in the system browser on both platforms. Previously they were silently dropped on Android.
* [Fixed] Connect now opens only `https:` links (in the system browser), `mailto:` and `tel:` links (handed to the OS), and Stripe's CSV export storage (share sheet). Links with other schemes, including custom app schemes and `http:`, are no longer opened. On Android, Connect hosts must now also be served over https.
* [Fixed] Connect: hardened validation of messages received from embedded component WebViews.
* [Fixed] Android: Connect now loads the hosted Connect page only at its configured URL.
* [Fixed] Connect now delivers responses only to the hosted Connect page instance that requested them.

## 0.85.1 - 2026-11-10

**Changes**

* Updated Stripe iOS SDK from 26.16.0 to 26.16.1.
* Updated Stripe Android SDK from 23.25.1 to 23.26.0.
* [Changed] iOS: Payment Sheet now titles the card entry form "Add a card" instead of "Add card".
* [Changed] Documented platform support for Payment Sheet, Embedded Payment Element, Customer Sheet, Onramp, and `initStripe` options that apply on a single platform only.

**Fixes**

* [Fixed] Android: Payment Sheet no longer hides the Bank payment method unnecessarily.
* [Fixed] Android: Payment Sheet no longer leaks its Activity when closed before passive CAPTCHA warm-up finishes.
* [Fixed] Example iOS CocoaPods bootstrap on Ruby 3.4 by pinning CocoaPods 1.16.2 and json below 3; align root `react-native-webview` with the example app and type Connect's dynamic WebView load for that release.
* [Fixed] Android: `updateEmbeddedPaymentElement` now resolves with a Failed error instead of hanging.
* [Fixed] Android: Customer Sheet adapter callbacks now resolve after completing their deferred work, including decode failures on attach and detach.
* [Fixed] Android: `initCustomerSheet` no longer resolves twice when both an ephemeral key and an intent configuration are provided.
* [Fixed] Android: `dismissPlatformPay` and `updatePlatformPaySheet` now settle their promises.
* [Fixed] iOS and Android: `intentCreationCallback` and `confirmationTokenCreationCallback` now resolve after completing; Android no longer returns a Payment Sheet missing-init error when only Embedded was waiting.
* [Fixed] Android: 3D Secure `textField` customization is now applied to the challenge UI.
* [Fixed] Card `metadata` is now included when creating or confirming card payment methods on Android and when using CardField on iOS.
* [Fixed] iOS: 3D Secure `timeout` now sets the authentication timeout (in minutes).
* [Fixed] Declared optional card `metadata` on `PaymentMethod.CardParams` and `shippingDetails` on `PaymentIntent.CardParams`.
* [Fixed] iOS: `CardForm` emits `onFocusChange` when card fields gain or lose focus, enabling keyboard dismissal with `StripeContainer`. ([#954](https://github.com/stripe/stripe-react-native/issues/954))
* [Fixed] iOS: `CardForm` keeps entered card details when style-related props update without changing the form type.
* [Fixed] iOS: `AuBECSDebitForm` keeps entered bank details when only style props change.
* [Fixed] Android: `CardField` `clear()` resets validation and error states on all fields, not only the text.
* [Fixed] Android: `AuBECSDebitForm` `borderWidth` and `borderRadius` use density-independent pixels, matching `CardField` and iOS (this may change appearance for apps that tuned around the previous scaling).
* [Fixed] Android: `AddToWalletButton` passes the ephemeral key map to Google Pay as JSON instead of Kotlin map text.
* [Fixed] Added web platform stand-ins for native specs so Expo SDK 58 apps using the default template (`web.output: "server"`) no longer fail native release builds when a route imports the SDK; calling Stripe APIs on web still returns `WebUnsupported` errors.
* [Fixed] Declared `paymentMethodOrder` on Customer Sheet initialization params (Android).
* [Fixed] Android: Embedded Payment Element reports invalid configuration through `embeddedPaymentElementLoadingFailed` instead of crashing when props cannot be parsed.
* [Fixed] iOS: Declared the iOS 15 deployment target in the podspec to match the pinned Stripe iOS SDK.
* [Fixed] Exclude Android unit test sources and other test globs from the published npm package.
* [Fixed] CI: Made Bitrise Maestro end-to-end test shards fail clearly when the CLI install is incomplete and invoke the installed binary directly.
* [Fixed] Android: Report `PaymentMethodMessagingElement` configuration and appearance errors to JavaScript instead of crashing the host.
* [Fixed] `PaymentMethodMessagingElement` now surfaces native configuration error messages in the `onStateChange` failed state.
* [Fixed] Corrected the `PaymentMethodMessagingElement` documentation example property names and removed the undeclared `onLoadComplete` iOS export.
* [Fixed] `PaymentMethodMessagingElement` events are scoped to each mounted element when multiple instances are on screen.

## 0.85.0 - 2026-11-03

**Features**

* [Added] Added `fulfillKycRequirements` to Crypto Onramp for collecting additional KYC documents and questionnaire answers.
* [Added] Added `presentTermsAndConditionsIfNeeded` and `presentTermsOfServiceIfNeeded` to Crypto Onramp for collecting acceptance of transaction terms and partner terms of service.
* [Added] Added Celo network support to Crypto Onramp.

**Changes**

* Updated Stripe iOS SDK from 26.15.1 to 26.16.0.

**Fixes**

* [Fixed] iOS: Fixed a race condition where `PaymentMethodMessagingElement` could render with a stale `appearance` or `configuration` when both props updated in quick succession. ([#2779](https://github.com/stripe/stripe-react-native/pull/2779))

## 0.84.0 - 2026-10-27

**Breaking changes**

* [Removed] iOS: The `disableSPM` Expo option and `$StripeDisableSPM = true` Podfile flag are no longer supported because the Stripe iOS SDK no longer supports CocoaPods resolution. Remove these options and use dynamic frameworks with Swift Package Manager. See the [migration guide](MIGRATING.md#ios-swift-package-manager-dependency-resolution-and-dynamic-linking).
* [Removed] Support for React Native versions below 0.75. React Native 0.75 or later is now required.

**Fixes**

* [Fixed] Android: Connect external links now use the configured browser presentation regardless of navigation type.
* [Fixed] Connect CSV exports now open the native share sheet again for exports served from Stripe's export storage.

## 0.83.0 - 2026-10-20

**Changes**

* Updated Stripe iOS SDK from 26.14.0 to 26.15.0.
* Updated Stripe Android SDK from 23.23.0 to 23.24.0.
* [Deprecated] `AddressSheet`'s Android-only `googlePlacesApiKey` prop. Autocomplete now does not require a Google Places API key.

**Fixes**

* [Fixed] Connect embedded components no longer hang without calling `onLoadError` when an init param contains a double quote, backslash, or backtick, such as a double-quoted family name in `appearance.variables.fontFamily`.

## 0.82.0 - 2026-10-13

**Changes**

* Updated Stripe iOS SDK from 26.13.0 to 26.14.0.
* Updated Stripe Android SDK from 23.22.0 to 23.23.0.

**Fixes**

* [Fixed] Android: Fixed custom font validation rejecting font resource names containing underscores in PaymentSheet and PaymentMethodMessagingElement. ([#2573](https://github.com/stripe/stripe-react-native/pull/2573))
* [Fixed] Fixed an issue where PaymentSheet could close immediately on Android after a JavaScript reload and Activity recreation.
* [Fixed] Android: Fixed R8 build failures when the optional push provisioning dependency is not included. ([#2715](https://github.com/stripe/stripe-react-native/pull/2715))

## 0.81.0 - 2026-10-06

**Features**

* [Added] Onramp: Expose Platform Pay email, E.164 phone, and raw phone for Link registration prefill on iOS and Android, and add Samsung Pay contact collection configuration.
* [Added] Added `financialConnectionsSessionId` to Financial Connections `FinancialConnectionsEvent`. Events are now emitted once the session identifier is available.

**Changes**

* Updated Stripe iOS SDK from 26.12.1 to 26.13.0.
* Updated Stripe Android SDK from 23.21.0 to 23.22.0.

**Fixes**

* [Fixed] Android: Fixed PaymentSheet presentation failures after the host Activity changes. ([#2705](https://github.com/stripe/stripe-react-native/pull/2705))
* [Fixed] Fixed an issue where CustomerSheet could crash on iOS or remain stuck loading on Android when using CustomerSession.
* [Fixed] Android: ConfirmationToken `setupFutureUsage` now returns the `FutureUsage` values (`OffSession` / `OnSession` / `None`), matching iOS. ([#2697](https://github.com/stripe/stripe-react-native/pull/2697))

## 0.80.0 - 2026-09-30

**Features**

* [Added] Added support for pre-collected consent in Financial Connections flows. (private preview)

## 0.79.0 - 2026-09-29

**Changes**

* Updated Stripe iOS SDK from 26.12.0 to 26.12.1.
* Updated Stripe Android SDK from 23.20.0 to 23.21.0.

**Fixes**

* [Fixed] Connect embedded components now use the configured appearance background and text colors for their loading indicator. ([#2665](https://github.com/stripe/stripe-react-native/pull/2665))

## 0.78.0 - 2026-09-23
**Changes**
* [Changed] React Native versions < 0.75 are deprecated.
* [Changed] iOS: By default, the Stripe iOS SDK is now resolved through Swift Package Manager instead of CocoaPods (the Stripe iOS SDK is deprecating CocoaPods support). This requires building with dynamic frameworks: add `use_frameworks! :linkage => :dynamic` to your Podfile (for Expo, set `"useFrameworks": "dynamic"` via the `expo-build-properties` plugin). See [Stripe iOS SDK resolution](https://github.com/stripe/stripe-react-native#ios-dependency-resolution) in the README for details, troubleshooting, and temporary workarounds.

## 0.77.0 - 2026-09-16

**Changes**
* Updated Stripe iOS SDK from 26.9.0 to 26.11.0.
* Updated Stripe Android SDK from 23.17.1 to 23.19.0.

**Features**

* [Added] Added `idType` to Crypto Onramp `KycInfo`, supporting US SSN, Canada SIN, Colombia NIT, and Philippines TIN.

**Changes**

* Updated Stripe iOS SDK from 26.9.0 to 26.11.0.
* Updated Stripe Android SDK from 23.17.1 to 23.19.0.
* [Changed] Android: Migrated Google Pay payment method and token creation to the Activity Result API.
* [Changed] Android: Checkout billing details collection is now controlled by the Checkout Session; `paymentElement.billingDetailsCollectionConfiguration` applies only to iOS.

**Breaking changes**

* [Removed] Removed support for the React Native old architecture. Enable the new architecture with `newArchEnabled=true` in `gradle.properties` for Android, `RCT_NEW_ARCH_ENABLED=1` in your `Podfile` for iOS, or `newArchEnabled: true` in your app configuration for Expo.

**Fixes**

* [Fixed] Android: Fixed Crypto Onramp presentation failures after Activity recreation by recreating the presenter for the current Activity.

## 0.76.0 - 2026-09-01
**Features**
* [Added] Added `deleteWalletAddress` to Crypto Onramp for deleting a registered wallet from the current Link account.

## 0.75.0 - 2026-08-18
**Features**
* [Added] Android: Added Crypto Onramp Samsung Pay configuration, availability checks, payment collection, and example integration.
* [Added] Added typed Crypto Onramp error coverage for wallet ownership verification failures.

## 0.74.0 - 2026-08-11
**Features**
* [Added] iOS: Added `supportedNetworks` to the Apple Pay params, which restricts the card networks offered in the Apple Pay sheet.

## 0.73.0 - 2026-08-04
**Changes**
* Updated Stripe iOS SDK from 26.4.1 to 26.5.0.
* Updated Stripe Android SDK from 23.13.1 to 23.14.0.
* [Added] `useLinkController` (private preview): Added `billingDetailsCollectionConfiguration` to `LinkController.Configuration` to control which billing fields are collected in the Link sheet.
* [Added] `useLinkController` (private preview): Added `appearance` to `LinkController.Configuration` to customize Link UI colors and styling.
* [Added] Added Tempo network support to Crypto Onramp.

## 0.72.0 - 2026-07-27
**Changes**
* Updated Stripe iOS SDK from 26.3.0 to 26.4.1.
* Updated Stripe Android SDK from 23.12.0 to 23.13.1.
* [Changed] `useLinkController` (private preview): SetupIntent confirmation is now a separate step. The SDK no longer confirms the SetupIntent automatically inside `presentLinkController`; instead, confirmation is triggered explicitly after the payment method is selected.

## 0.71.0 - 2026-07-22
**Features**
* [Added] Added support for the Pay by Bank payment method (`paymentMethodType: 'PayByBank'`) in `confirmPayment` and `confirmSetupIntent`.

## 0.70.0 - 2026-07-16
**Changes**
* [Changed] Renamed the Crypto Onramp error status enum from `OnrampError` to `OnrampErrorStatus`. Existing generic Onramp errors now use `StripeError<OnrampErrorStatus>`.
* [Changed] Split rich Crypto Onramp errors into `OnrampSdkError` for SDK-owned diagnostics and `OnrampApiError` for API response context. Rich SDK errors use an `onrampErrorType` discriminator typed as `OnrampErrorType`, while API errors narrow it to `OnrampApiErrorType` and add fields such as `reason`, `requestId`, and API message/code details.
* [Fixed] Android: `PaymentMethod.Card.availableNetworks` and `PaymentMethod.USBankAccount.supportedNetworks` now return the expected array of network strings instead of always returning `null`, matching iOS behavior.

**Features**
* [Added] Added `AppAttestationUnavailableError` for local SDK app attestation availability/setup failures.
* [Added] Added Crypto Onramp wallet ownership verification APIs, `getWalletOwnershipChallenge` and `submitWalletOwnershipSignature`, for EU Travel Rule compliance.
* [Added] Added Arbitrum network support to Crypto Onramp.

## 0.69.0 - 2026-07-15
**Changes**
* Updated Stripe iOS SDK from 26.0.0 to 26.3.0.
* Updated Stripe Android SDK from 23.11.0 to 23.12.0.
* [Changed] Connect embedded components — `ConnectAccountOnboarding`, `ConnectPayments`, and `ConnectPayouts` — are now generally available. No API changes; existing integrations continue to work without modification.

**Features**
* [Added] Added standalone Link wallet APIs in private preview via `useLinkController`.

## 0.68.0 - 2026-06-29
**Changes**
* Updated Stripe iOS SDK from 25.17.0 to 26.0.0.
* Updated Stripe Android SDK from 23.10.1 to 23.11.0.
* [Breaking] Updated Stripe Issuing Android Push Provisioning SDK from 1.1.0+ to 1.3.0+.
* [Breaking] Updated Google Wallet Android Push Provisioning to the Unified Push Provisioning flow. This enables issued cards to be provisioned onto wearable devices via a mobile phone. `canAddCardToWallet` now requires `cardBrand`, and now checks if the card can be provisioned onto the mobile device or any connected wearable devices. See [documentation](https://docs.stripe.com/issuing/cards/digital-wallets?platform=react-native#push-provisioning) for integration guide.

**Features**
* [Added] Added Issuing support for Google Wallet Bounce Provisioning via the `isBounceProvisioned` parameter on `AddToWalletButton`. See [documentation](https://docs.stripe.com/issuing/cards/digital-wallets?platform=react-native#push-provisioning) for integration guide.

**Fixes**
* [Fixed] Manual bank-account entry in ConnectAccountOnboarding now creates an external account on iOS/Android by collecting a bank-account token instead of only Financial Connections accounts.

## 0.67.0 - 2026-06-09
**Changes**
* Updated Stripe iOS SDK from 25.16.0 to 25.17.0.
* Updated Stripe Android SDK from 23.9.+ to 23.10.+.
* [Changed] Renamed the React Native Crypto Onramp wrapper API from `presentCRSCARFDeclaration` to `presentUserAttestation`.
* [Changed] Updated Crypto Onramp `submitIdentifiers` results to return `completed` and `carfTinRequired`, and removed the `valid` field.

**Features**
* [Added] Added typed Crypto Onramp API errors for app attestation and uncategorized API failures, including developer diagnostics and structured SDK version metadata.

**Fixes**
* Updated Stripe iOS SDK from 25.15.0 to 25.16.0.
* [Fixed] Matched iOS Onramp `LinkAppearance.PrimaryButtonConfiguration` mapping to Android so unspecified custom height and corner radius values use Link defaults.

## 0.66.0 - 2026-05-20
**Changes**
* Updated Stripe iOS SDK from 25.14.0 to 25.15.0.
* Updated Stripe Android SDK from 23.8.+ to 23.9.+.

**Features**
* [Added] Added EU support to Onramp. This includes three new APIs, `retrieveMissingIdentifiers`, `submitIdentifiers`, and `presentCRSCARFDeclaration`, EU-specific additions to `KycInfo` including `birthCountry`, `birthCity`, and `nationalities`, as well as associated helper model types in `Onramp.ts`.

## 0.65.1 - 2026-05-11
**Fixes**
* [Fixed] Fixed bug preventing PaymentSheet from dismissing when presenting with timeout. ([#2451](https://github.com/stripe/stripe-react-native/pull/2451))
* [Fixed] Fixed spurious `onExit` events firing when using `ASWebAuthenticationSession`. ([#2447](https://github.com/stripe/stripe-react-native/pull/2447))

## 0.65.0 - 2026-04-29
**Changes**
* Updated Stripe iOS SDK from 25.11.0 to 25.12.+.
* Updated Stripe Android SDK from 23.4.+ to 23.6.+.
* [Removed] Removed UPI support.

**Features**
* [Added] Added PaymentMethodMessagingElement support in public preview. See [documentation](https://docs.stripe.com/payments/mobile/payment-method-messaging-element) for integration guide. ([#2351](https://github.com/stripe/stripe-react-native/pull/2351))

**Fixes**
* [Fixed] Fixes a crash when `retrievePaymentIntent` or `retrieveSetupIntent` is called with no network connectivity on Android. ([#2409](https://github.com/stripe/stripe-react-native/pull/2409))

## 0.64.0 - 2026-04-16
**Changes**
* [Breaking] `platformPayParams` has changed from `PlatformPay.PaymentMethodParams` to `Onramp.OnrampPlatformPayParams` to better match expectations for GooglePay. ([#2390] (https://github.com/stripe/stripe-react-native/pull/2390))
* [Added] `CollectPaymentMethodResult` has changed to include an optional `kycInfo` field that includes billing contact information (name and address), if requested as part of  `platformPayParams`. If not already collected, this information can be used by the client app to attach KYC information using `attachKYCInfo` or pre-fill KYC collection fields in client UI.
* [Added] Now accepts `isEmailRequired` and `allowCreditCards` as part of `GooglePayConfig`. ([#2390] (https://github.com/stripe/stripe-react-native/pull/2390))
* Updated Stripe iOS SDK from 25.10.+ to 25.11.+.
* Updated Stripe Android SDK from 23.3.+ to 23.4.+.

**Fixes**
* [Fixed] `autocompleteCountries` prop on `AddressSheet` was silently ignored on iOS.
* [Fixed] Calling `confirmPayment` without `params` no longer crashes in iOS builds. ([#2331](https://github.com/stripe/stripe-react-native/issues/2331))

**Features**
* [Added] Added Multibanco support on iOS and Android. ([#2352](https://github.com/stripe/stripe-react-native/issues/2352))

## 0.63.0 - 2026-04-06
**Changes**
- Updated Stripe iOS SDK from 25.9.+ to 25.10.+.
- Updated Stripe Android SDK from 23.2.+ to 23.3.+.

**Features**
* [Added] Added types for new theming tokens for Connect Embedded Components ([#2372](https://github.com/stripe/stripe-react-native/pull/2372))

## 0.62.0 - 2026-03-31
**Changes**
- Updated Stripe Android SDK from 23.1.+ to 23.2.+

**Fixes**
* [Fixed] Allow usage of PaymentSheet with customFlow and non customFlow configurations in same session. ([#2361](https://github.com/stripe/stripe-react-native/pull/2361))
* [Fixed] Downgrade Kotlin version from 2.3.10 to 2.2.21 to prevent build errors with Expo. ([#2374](https://github.com/stripe/stripe-react-native/pull/2374))

## 0.61.0 - 2026-03-25
**Changes**
- Updated Stripe iOS SDK from 25.7.+ to 25.9.+.
- Updated Stripe Android SDK from 23.0.+ to 23.1.+.

**Fixes**
* [Fixed] Enum type mismatch that caused iOS build failures on Xcode 26+. ([#2357](https://github.com/stripe/stripe-react-native/issues/2357))

## 0.60.0 - 2026-03-23
**Changes**
- Updated Stripe Android SDK from 22.8.+ to 23.0.+. See our [migration guide](https://github.com/stripe/stripe-android/blob/master/MIGRATING.md#migrating-from-versions--2300) for more information.

**Fixes**
* [Fixed] Multiple instances of PaymentSheet being held in memory when calling `initPaymentSheet` multiple times. ([2347](https://github.com/stripe/stripe-react-native/pull/2347))

## 0.59.2 - 2026-03-04
**Features**
* [Added] Added `termsDisplay` to `PaymentSheet.Configuration`, allowing control over whether legal agreements are shown per payment method type. ([#2322](https://github.com/stripe/stripe-react-native/pull/2322))

**Changes**
- Updated Stripe iOS SDK from 25.6.+ to 25.7.+
- Updated Stripe Android SDK from 22.7.+ to 22.8.+

## 0.59.1 - 2026-02-25
**Fixes**
* [Fixed] A build issue when using Xcode 16 ([#2323](https://github.com/stripe/stripe-react-native/issues/2323))

**Changes**
* [Breaking] `authenticateUser` has been removed in favor of `onrampAuthorize` in `useOnramp` hook.
* [Changed] Updated Stripe Android from 22.7.+ to 22.8.+

## 0.59.0 - 2026-02-20

**Features**
* [Added] Connect embedded components are now available in private preview, including Account Onboarding, Payments, and Payouts.

**Changes**
* [Added] Added support for creating a [Radar session](https://docs.stripe.com/radar/radar-session).

## 0.58.0 - 2026-01-27

**Changes**
- Updated Stripe iOS SDK from 25.0.1 to 25.6.0
- Updated Stripe Android SDK from 22.2.+ to 22.7.+

## 0.57.3 - 2026-01-21

**Fixes**
- `react-native-webview` is no longer a dependency of the SDK.

## 0.57.2 - 2025-12-16

**Fixes**
- Fixed `update()` not working on Android for EmbeddedPaymentElement. The intent configuration is now properly passed to the native side when calling `update()`.

## 0.57.1 - 2025-12-11
**Fixes**
- Fixed Android crash `NoSuchKeyException: customFlow` when initializing PaymentSheet without explicitly setting the `customFlow` parameter.
- Fixed `confirmPlatformPayPayment` not resolving on Android.
- Fixed Android crash `IllegalStateException: Cannot locate windowRecomposer; View is not attached to a window` in EmbeddedPaymentElement. This occurred when React Native measured the view before it was attached to the window hierarchy.

## 0.57.0 - 2025-11-12
**Changes**
- [Changed] Updated Stripe iOS SDK from 24.25.0 to 25.0.0
- [Changed] Updated Stripe Android SDK from 21.29.+ to 22.0.+
- [Removed] Removed Giropay. Use alternative payment methods instead. See [this page](https://docs.stripe.com/payments/giropay) for more information.

**Fixes**
- [#2201](https://github.com/stripe/stripe-react-native/issues/2201) Fixed iOS sheets (PaymentSheet, CustomerSheet, AddressSheet, etc.) not presenting in scene-based lifecycle apps. The SDK now properly supports both traditional app delegates and scene-based lifecycles (iOS 13+) by using `RCTKeyWindow`.

## 0.56.0 - 2025-11-06

**Changes**
- [Added] CustomerSession is now generally available. The `customerSessionClientSecret` parameter is no longer experimental.
- [Added] ConfirmationTokens are now generally available. The `confirmationTokenConfirmHandler` parameter and `ConfirmationToken.Result` type are no longer experimental.
- [Added] Added support for `CustomerSession` to CustomerSheet. The CustomerSession object grants the SDK temporary access to the Customer and provides additional configuration options. These configuration options allow you to customize the behavior of CustomerSheet. A complete list of features exposed on the CustomerSession are [in our API docs](https://docs.corp.stripe.com/api/customer_sessions/create#create_customer_session-components-customer_sheet). 
* [Added] Added support for `onBehalfOf` to CustomerSheet.IntentConfiguration. This parameter makes CustomerSheet use a connected account to determine the payment method that users see and whether CardBrandChoice is enabled. For more information, see the [SetupIntent docs](https://docs.stripe.com/api/setup_intents/object#setup_intent_object-on_behalf_of).

**Fixes**
- Fixed Android crash `IllegalStateException: State must be at least CREATED to move to DESTROYED` when removing payment methods in EmbeddedPaymentElement. The crash occurred when views were destroyed before completing the lifecycle initialization. 

## 0.55.1 - 2025-10-23

**Fixes**
- Fixes an issue with `FinancialConnectionsEvent` not being populated properly on Android
- Fixes an issue with Link payment methods having an `Unknown` payment method type

## 0.55.0 - 2025-10-20
* [Added] Added appearance.applyLiquidGlass. When set to `true`, changes the values of various properties on the Appearance object used by PaymentSheet, PaymentSheet.FlowController, EmbeddedPaymentElement, CustomerSheet, and AddressViewController to match Liquid Glass when building with Xcode 26 or later and running on iOS 26. This includes appearance.cornerRadius, appearance.borderWidth, appearance.navigationBarStyle, colors.background, navigationBarStyle, and others. This feature is in public preview while we gather feedback and is subject to change. Please use https://github.com/stripe/stripe-ios/issues to file feedback!

| <img src="https://github.com/user-attachments/assets/0d9d333e-41e0-43d0-816b-675916d19d0b" /> | <img src="https://github.com/user-attachments/assets/d043fe5d-65de-4901-be08-21945a2657c1" /> |
| ------ | ------ |

* [Added] appearance.navigationBarStyle. Setting to NavigationBarStyle.Glass will change the sheet navigation bar to a glassy appearance when building with Xcode 26 or later and running on iOS 26. Setting appearance.applyLiquidGlass to `true` will set this value to NavigationBarStyle.Glass.
## 0.54.1 - 2025-10-01

**Fixes**

- [#2147](https://github.com/stripe/stripe-react-native/pull/2147) Fix Stripe UI errors when rotating screen

## 0.54.0 - 2025-09-29

**Features**
- [#2140](https://github.com/stripe/stripe-react-native/pull/2140) Added support for the Alma payment method

## 0.53.1 - 2025-09-19

**Fixes**

- [#2128](https://github.com/stripe/stripe-react-native/pull/2128) Fix headless task not registered by StripeProvider.
- [#2129](https://github.com/stripe/stripe-react-native/pull/2129) Fix iOS build on new arch 0.81 with static linkage
- Embedded Payment Element rendering invalid payment option images on Android

## 0.53.0 - 2025-09-15

**Features**
- Added `isLoaded` flag to `useEmbeddedPaymentElement` hook that indicates when the embedded payment element has finished loading and is ready to display (height > 1). Useful for showing loading states and smooth UI transitions.

**Fixes**
- Fixed Android EmbeddedPaymentElement not respecting Link configuration. Now properly honors `LinkDisplay.NEVER` to hide Link payment method when configured.
- Fixed Android EmbeddedPaymentElement layout measurement issues by improving height calculation and switching from `onPlaced` to `onSizeChanged` for better layout synchronization.
- Fixed an issue on Android when adding US bank accounts via the Mobile Payment Element for Stripe Connect accounts.

## 0.52.0 - 2025-09-08

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- [#2079](https://github.com/stripe/stripe-react-native/pull/2079) Added support to differentiate between a user closing FlowController and selecting a payment option

**Fixes**
- [#2092](https://github.com/stripe/stripe-react-native/pull/2092) Fix Android crash in release mode when using the new architecture.

## 0.51.0 - 2025-08-20

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- [#1956](https://github.com/stripe/stripe-react-native/pull/1956) Added support for the Billie payment method
- Added `image` and `mandateHTML` to `EmbeddedPaymentElement.PaymentOptionDisplayData`
- Added `embeddedViewDisplaysMandateText` to `EmbeddedPaymentElementConfiguration`

**Changes**
- Klarna: Made `billingDetails.email` and `billingDetails.address.country` optional when creating Klarna payment methods. See Stripe docs: [Migrate Klarna from Sources – Field mapping reference](https://docs.stripe.com/payments/klarna/migrate) ("Not required when using the Payment Element. It’s collected automatically.").

**Fixes**
- Fixed iOS crash "Stripe SDK confirmPayment must not be null" when calling `confirmPayment` with optional parameters. Updated native bridge to properly handle nullable params argument. [#2048](https://github.com/stripe/stripe-react-native/issues/2048)

## 0.50.3 - 2025-08-07

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Fixed**
- Fixed Android crash when using `RowSelectionBehavior.ImmediateAction` with `FormSheetAction.Confirm` in EmbeddedPaymentElement.

## 0.50.2 - 2025-08-06

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Changes**
- Renamed `RowStyle.FlatWithChevron` to `RowStyle.FlatWithDisclosure` and updated related interfaces (`ChevronConfig` → `DisclosureConfig`).
- Updated `stripe-ios` to 24.19.0
- Updated `stripe-android` to 21.22.+
- Added `successBackgroundColor` and `successTextColor` properties to `PrimaryButtonColorConfig` for customizing the primary button appearance in success states.

**Fixes**
- Fixed missing `onCustomPaymentMethodConfirmHandlerCallback` in old architecture codegen patch. This resolves pod install failures when using React Native 0.74+ with old architecture and custom payment methods.
- Fixes an issue where saved payment methods weren't auto selected when using `EmbeddedPaymentElement` on Android.

## 0.50.1 - 2025-07-22

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Fixes**
- Fixed embedded payment element color support to accept both single color strings and light/dark color objects for `ThemedColor` properties (separatorColor, selectedColor, unselectedColor, checkmark color, chevron color).
- Fixed Android crash when providing partial `billingDetailsCollectionConfiguration` objects. Now gracefully handles missing fields like `attachDefaultsToPaymentMethod` by using safe accessor methods with default values.
- Fixed Android Kotlin compilation errors where nullable `ReadableMap?` was passed to functions expecting non-nullable `ReadableMap`. Added null checks in `EmbeddedPaymentElementViewManager` and `AddToWalletButtonManager`. [#1988](https://github.com/stripe/stripe-react-native/issues/1988)

## 0.50.0 - 2025-07-17

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- Added support for Custom Payment Methods in PaymentSheet and Embedded Payment Element.

**Fixes**
- Removed Sofort from playground pages. Sofort is no longer support by Stripe.
- **Patches**
- Fixed codegen error when using React Native 0.74+ with old architecture by converting EventEmitter properties to callback functions in TurboModule interface. [#1977](https://github.com/stripe/stripe-react-native/issues/1977). See `patches/README.md` for more info.

## 0.49.0 - 2025-07-02

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- Added rowSelectionBehavior to `EmbeddedPaymentElementConfiguration` with `immediateAction` option
- Added `flatWithChevron` to `AppearanceParams.embeddedPaymentElement.rowConfig.style`
- Added `PaymentMethodOptions` to `PaymentMode` to enable setting payment method level setup future usage value
- Added `None` to `FutureUsage`

## 0.48.0 - 2025-06-11

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Feature**
- Added `height` to `PrimaryButtonConfig.shapes`.
- Added `formInsetValues` to `AppearanceParams`.

## 0.47.1 - 2025-05-29

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Fixes**
- Fixed EmbeddedPaymentElement unable to present view controllers after navigating back and forth between screens.
- Fixed EmbeddedPaymentElement not sizing correctly on Android when the user has saved payment methods.

## 0.47.0 - 2025-05-21

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- Added `customerEphemeralKeySecret` and `customerSessionClientSecret` to EmbeddedPaymentElement

## 0.46.0 - 2025-05-08

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**
- Added support for the Embedded Payment Element. Learn more by visiting the [docs](https://docs.stripe.com/payments/mobile/embedded).

## 0.45.0 - 2025-04-29

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

** Features **
- Support for the New Architecture in React Native v0.68 or later.
- Ability to update saved cards when using CustomerSessions (private preview)

**Fixes**
- Updated `stripe-ios` to 24.12.\*
- Updated `stripe-android` to 21.12.\*

## 0.44.0 - 2025-04-15

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**

- Added `LinkParams` to allow control over Link in PaymentSheet.

**Fixes**

- Updated `stripe-ios` to 24.11.\*
- Updated `stripe-android` to 21.10.\*
- Fixed an issue where launching a Financial Connections flow would fail on Android.

## 0.43.0 - 2025-03-11

⚠️ Warning: This version contains a bug affecting Connect platforms on Android where users may encounter errors when adding US bank accounts via the Mobile Payment Element. For Connect platform integrations, please upgrade to version v0.53.0 or newer.

**Features**

- Financial Connections now supports dark mode, and will automatically adapt to the device's theme. [Learn more](https://docs.stripe.com/financial-connections/other-data-powered-products?platform=react-native#connections-customize-react-native) about configuring appearance settings.
- Added card brand filtering to PaymentSheet and CustomerSheet to specify allowed or blocked card brands. [1857](https://github.com/stripe/stripe-react-native/pull/1857)

**Fixes**

- Updated `stripe-ios` to 24.7.\*
- Updated `stripe-android` to 21.6.\*
- Supports React Native 0.78
- Compatible with new architecture when bridgeless mode is disabled

## 0.42.0 - 2025-02-25

**Features**

- Added ability to pass an `onEvent` listener to Financial Connections methods via a `params` argument. This includes the following methods, both when used directly or via `useStripe` or `useFinancialConnectionsSheet`:
  - `collectBankAccountForPayment`
  - `collectBankAccountForSetup`
  - `collectBankAccountToken`
  - `collectFinancialConnectionsAccounts`
- Added ability to pass `metadata` to `PaymentMethod.ConfirmParams` and `PaymentMethod.CreateParams`

## 0.41.0 - 2024-12-19

**Fixes**

- Updated `stripe-ios` to 24.2.\*

## 0.40.0 - 2024-11-19

**Breaking changes**

- Removed support for FPX payments via the bank picker UI. If you'd like to accept FPX payments, we recommend using [Mobile Payment Element](https://docs.stripe.com/payments/accept-a-payment?platform=react-native). Also see the [FPX Payment guide](https://docs.stripe.com/payments/fpx/accept-a-payment?web-or-mobile=mobile) for more info on how to integrate FPX specifically.

**Features**

- `CustomerSheet` is now generally available!
  - If you were using `CustomerSheetBeta`, change that to `CustomerSheet`.
  - If you were using `CustomerSheetBeta.CustomerSheet`, change that to `CustomerSheet.Component`
- Enabled vertical mode

## 0.39.0 - 2024-10-15

**Features**

- Adds support for CustomerSession in private beta [1744](https://github.com/stripe/stripe-react-native/pull/1744)
- Added `onBehalfOf` prop to CardField

**Fixes**

- Updated `stripe-ios` to 23.30.\*
- Updated `stripe-android` to 20.52.\*

## 0.38.6 - 2024-09-04

**Fixes**

- Fixed build errors on Android when using React Native 0.75.x

## 0.38.4 - 2024-08-02

**Fixes**

- Fixed an issue on Android where `allowsRemovalOfLastSavedPaymentMethod` would default to `false` if not provided.

## 0.38.3 - 2024-07-22

**Fixes**

- Fixed an issue on Android where `CustomerSheet` could get stuck in an error state after forwarding an error to the `intentCreationCallback`.

## 0.38.2 - 2024-07-19

**Fixes**

- Updated `stripe-ios` to 23.28.\*
- Updated `stripe-android` to 20.48.\*

## 0.38.1 - 2024-06-28

**Fixes**

- Fixed `preferredNetworks` prop on CardForm on iOS not always being applied
- Updated `stripe-android` to 20.47.3

## 0.38.0 - 2024-05-24

**Features**

- Adds support for `paymentMethodOrder` in PaymentSheet, which provides client side sorting of payment methods.
- Updated `stripe-android` to 20.44.\*

## 0.37.3 - 2024-04-19

**Fixes**

- Fixed an issue with generating App Privacy reports.
- Updated `stripe-ios` to 23.27.\*
- Updated `stripe-android` to 20.41.\*

## 0.37.2 - 2024-04-02

**Fixes**

- Updated `stripe-ios` to 23.26.\*
- Updated `stripe-android` to 20.40.\*

## 0.37.1 - 2024-03-15

**Fixes**

- Updated `stripe-ios` to 23.25.\*
- Updated `stripe-android` to 20.39.\*

## 0.37.0 - 2024-02-16

**Breaking changes**

- Your `compileSdkVersion` (in `android/build.gradle`) now must be at least 34. Changing your `compileSdkVersion` does not change runtime behavior.

**Fixes**

- Fixed an issue on Android where the SDK was unable to follow URL redirects in some cases.
- Fixed an issue on Android where Google Pay & Link were not saved as default payment methods in PaymentSheet.

## 0.36.0 - 2024-02-02

**Features**

- Use `preferredNetworks` on `CardField`, `CardForm`, `CustomerSheet`, and `PaymentSheet` to set the list of preferred networks that should be used to process payments made with a co-branded card.
- Set the Google Pay button type that is used in PaymentSheet with the `googlePay.buttonType` parameter.

**Fixes**

- Fixed an issue on Android where `CardField`'s `placeholderColor` wasn't being applied to the card brand icon.

## 0.35.1 - 2024-01-16 (📌 Expo SDK 50)

**Fixes**

- Fixed a build error on Android when using React Native 0.73.0 and higher [#1579](https://github.com/stripe/stripe-react-native/pull/1579)
- Fixed the test mock for `useStripe` [#1559](https://github.com/stripe/stripe-react-native/pull/1559)
- Fixed a build error on Android that would only occur when using the `nx` build tool [#1586](https://github.com/stripe/stripe-react-native/pull/1586)

## 0.35.0 - 2023-11-02

**Features**

- Added support for RevolutPay bindings

## 0.34.0 - 2023-10-25

**Features**

- Added new `presentationStyle` options for CustomerSheet and AddressSheet. [#1515](https://github.com/stripe/stripe-react-native/pull/1515)
- Support `PlatformPayButton`'s `appearance` and `borderRadius` props on Android. [#1534](https://github.com/stripe/stripe-react-native/pull/1534)
- PaymentSheet now supports Swish for PaymentIntents in private beta [#1542](https://github.com/stripe/stripe-react-native/pull/1542)
- PaymentSheet now supports saved payment method support for SEPA family payment methods [#1542](https://github.com/stripe/stripe-react-native/pull/1542)

**Fixes**

- Fixed an issue on Android where apps could crash when launching Google Pay
- Fixed an issue on Android where `street` in `shippingContact` for PlatformPay methods would include `null` in the string
- Fixed an issue on Android where `phoneNumber` in `ShippingContact` for PlatformPay methods would be `null`
- Removed XML asset files, library size reduced. [#1534](https://github.com/stripe/stripe-react-native/pull/1534)

## 0.33.0 - 2023-09-22

**Features**

- Added the `amount` and `label` params to `initPaymentSheet`'s `googlePay` field configuration. Use this to diplay the amount for setup intents.
- Added the `amount` and `label` params `createPlatformPayPaymentMethod`, `confirmPlatformPayPayment`, and `confirmPlatformPaySetupIntent`.
- PaymentSheet now supports the following payment methods on both iOS and Android (previously some of the following were iOS only) for SetupIntents and PaymentIntents with setup for future usage:
  - Alipay
  - BECS Direct Debit
  - Cash App Pay
  - iDEAL
  - SEPA
  - Sofort
  - Bancontact
  - BLIK
  - Boleto
  - Revolut Pay
  - OXXO (PaymentIntents only)
  - Konbini (PaymentIntents only)
- PaymentSheet now supports the following payment methods on iOS only for SetupIntents and PaymentIntents with setup for future usage:
  - PayNow
  - PromptPay

**Fixes**

- Fixed an issue on iOS where the value for the `paymentMethod` field on the returned `paymentIntent` object from `confirmPlatformPayPayment` and the returned `setupIntent` object from `confirmPlatformPaySetupIntent` would be null.

## 0.32.0 - 2023-09-15

**Features**

- `createPlatformPayPaymentMethod` and `createPlatformPayToken` now also include an optional `shippingContact` field in their results. [#1500](https://github.com/stripe/stripe-react-native/pull/1500)
- Added the `removeSavedPaymentMethodMessage` field to `initPaymentSheet` to display a custom message when a saved payment method is removed. iOS Only. [#1498](https://github.com/stripe/stripe-react-native/pull/1498)

**Fixes**

- Fixed an issue on iOS where recollecting the CVC wouldn't work correctly. [#1501](https://github.com/stripe/stripe-react-native/pull/1501)

## 0.31.1 - 2023-09-08

**Features**

- **[BETA]** Added [CustomerSheet](https://stripe.com/docs/elements/customer-sheet?platform=react-native) API, a prebuilt UI component that lets your customers manage their saved payment methods. [#1491](https://github.com/stripe/stripe-react-native/pull/1491)
- [PaymentSheet] Added support for AmazonPay (private beta), BLIK (iOS only), GrabPay, and FPX with PaymentIntents. [#1491](https://github.com/stripe/stripe-react-native/pull/1491)

**Fixes**

- Fixed font scaling on Android PaymentSheet not respecting floating-point number values. [#1469](https://github.com/stripe/stripe-react-native/pull/1469)

## 0.30.0 - 2023-08-04

**Features**

- Added the `handleNextActionForSetup` method. This can be used exactly like `handleNextAction`, except with [SetupIntents](https://stripe.com/docs/api/setup_intents). [#1440](https://github.com/stripe/stripe-react-native/pull/1440)
- `canAddCardToWallet` now returns the `fpanLastFour` and `dpanLastFour` in the `GooglePayCardToken` type. The `cardLastFour` field (which is now superseded by `fpanLastFour`) is deprecated.

**Fixes**

- Fixed an error on Android where `AddressSheet` would throw an error if submitted with the keyboard open. [#1462](https://github.com/stripe/stripe-react-native/pull/1462)
- Fixed an issue where `state` was not included in the returned PaymentIntent's `shippingDetails` on iOS. [#1465](https://github.com/stripe/stripe-react-native/pull/1465)
- Fixed an error where `usePaymentSheet` could cause infinite reloads. [#1439](https://github.com/stripe/stripe-react-native/pull/1439)'

## 0.29.0 - 2023-07-13

**Breaking changes**

- The Apple Pay and Google Pay APIs, which are deprecated and were replaced with the [Platform Pay API](./MIGRATING.md#migrating-from-versions--0290) last year, have been removed. [#1424](https://github.com/stripe/stripe-react-native/pull/1424)

**Features**

- You can now collect payment details before creating a `PaymentIntent` or `SetupIntent`. See [our docs](https://stripe.com/docs/payments/accept-a-payment-deferred?platform=react-native) for more info. This integration also allows you to [confirm the Intent on the server](https://stripe.com/docs/payments/finalize-payments-on-the-server?platform=react-native). [#1424](https://github.com/stripe/stripe-react-native/pull/1424)

**Fixes**

- Fixes `handleURLCallback` to only take action on iOS, no-op on Android. [#1423](https://github.com/stripe/stripe-react-native/pull/1423)

## 0.28.0 - 2023-06-16 (📌 Expo SDK 49)

**Features**

- Added a `disabled` prop to `CardField` and `CardForm` which applies a disabled state such that user input is not accepted. [#1403](https://github.com/stripe/stripe-react-native/pull/1403)

**Fixes**

- Fixed an instance on Android where `collectBankAccountToken` or `collectFinancialConnectionsAccounts` could result in a fatal error. [#1401](https://github.com/stripe/stripe-react-native/pull/1401)
- Resolve with better error objects on iOS in `confirmPaymentSheetPayment`, `createTokenForCVCUpdate`, `createPaymentMethod`, `retrievePaymentIntent`, and `retrieveSetupIntent` [#1399](https://github.com/stripe/stripe-react-native/pull/1399)

## 0.27.2 - 2023-05-15

**Fixes**

- Updated `stripe-android` from 20.24.0 to 20.25.+ [#1384](https://github.com/stripe/stripe-react-native/pull/1384)
- Updated `stripe-ios` from 23.7.+ to 23.8.+ [#1384](https://github.com/stripe/stripe-react-native/pull/1384)

## 0.27.1 - 2023-05-03

> Note: [Xcode 13 is no longer supported by Apple](https://developer.apple.com/news/upcoming-requirements/). Please upgrade to Xcode 14.1 or later.

**Fixes**

- Fixed the type of `created` on `Token.Result` on Android (was a number, should be a string). [#1369](https://github.com/stripe/stripe-react-native/pull/1369)
- Fixed `AddToWalletButton` not properly resolving the `androidAssetSource` in release mode. [#1373](https://github.com/stripe/stripe-react-native/pull/1373)
- Fixed `isPlatformPaySupported` not respecting `existingPaymentMethodRequired` or `testEnv` on Android. [#1374](https://github.com/stripe/stripe-react-native/pull/1374)

## 0.27.0 - 2023-04-21

**Features**

- Added `billingDetailsCollectionConfiguration` to `initPaymentSheet` parameters. Use this to configure the collection of email, phone, name, or address in the Payment Sheet. [See the docs here](https://stripe.com/docs/payments/accept-a-payment?platform=react-native&ui=payment-sheet#collect-billing-details) [#1361](https://github.com/stripe/stripe-react-native/pull/1361)

**Fixes**

- Updated Google Pay button asset to match Google's most recent branding guidelines. [#1343](https://github.com/stripe/stripe-react-native/pull/1343)
- Fixed type for `ApplePay.ShippingContact.phoneNumber`. [#1349](https://github.com/stripe/stripe-react-native/pull/1349)
- Fixed `CardResult` type to include `threeDSecureUsage`. [#1347](https://github.com/stripe/stripe-react-native/pull/1347)

## 0.26.0 - 2023-03-16

**Features**

- Added support for PayPal and CashApp to PaymentSheet, `confirmPayment`, and `confirmSetupIntent`. [#1331](https://github.com/stripe/stripe-react-native/pull/1331)

**Fixes**

- Compatible with v0.1.4 of `@stripe/stripe-identity-react-native`. [8fa8a7a](https://github.com/stripe/stripe-react-native/commit/8fa8a7a0595a31d7422af6bbe26d696ba5e211f7)

## 0.25.0 - 2023-02-27

**Features**

- Added the `supportsTapToPay` option to `canAddCardToWallet`. [#1308](https://github.com/stripe/stripe-react-native/pull/1308)

**Fixes**

- Fixed an issue on iOS where `canAddCardToWallet` would always return a `details.status` of `UNSUPPORTED_DEVICE` on iPads. [#1305](https://github.com/stripe/stripe-react-native/pull/1305)
- Fixed an issue on iOS where `canAddCardToWallet` would always return a `{canAddCard: false}` if the card in question had been provsioned on the current device, but **had not yet been provisioned** on a paired Watch. [#1305](https://github.com/stripe/stripe-react-native/pull/1305)
- Fixed an issue on iOS where the **deprecated** `onDidSetShippingMethod` & `onDidSetShippingContact` events wouldn't be triggered if you were using the `useApplePay` hook _without_ using the `ApplePayButton` component. [#1298](https://github.com/stripe/stripe-react-native/pull/1298)
- Fixed an issue on Android where `canAddCardToWallet` could result in a null pointer exception on devices without NFC compatibility. [#1308](https://github.com/stripe/stripe-react-native/pull/1308)

## 0.24.0 - 2023-02-17

**Breaking changes**

- [#1248](https://github.com/stripe/stripe-react-native/pull/1248) Renamed the `paymentSummaryItems` field in `initPaymentSheet()`'s `applePay` params to `cartItems`. So your change will look like this:

```diff
 initPaymentSheet({
   ...
   applePay: {
-    paymentSummaryItems: [
+    cartItems: [
   }
  ...
 })
```

**Features**

- Added the `setOrderTracking` property to the `PlatformPayButton` component and the `initPaymentSheet` method. Use this callback for setting the order details to give users the ability to track and manage their purchases in Wallet. To learn more about order tracking, see [Apple’s Wallet Orders documentation](https://developer.apple.com/documentation/walletorders). [#1248](https://github.com/stripe/stripe-react-native/pull/1248)
- Added the `buttonType` field to `initPaymentSheet()`'s `applePay` params. Use this to set the text displayed by the call to action button in the Apple Pay sheet.[#1248](https://github.com/stripe/stripe-react-native/pull/1248)
- Added the `request` field to `initPaymentSheet()`'s, `confirmPlatformPayPayment()`'s, and `confirmPlatformPaySetupIntent`'s `applePay` params. Use this to support different types of payment requests, like `RecurringPaymentRequest`, `AutomaticReloadPaymentRequest`, and `MultiMerchantRequest`.[#1248](https://github.com/stripe/stripe-react-native/pull/1248)
- Added an `options` argument to `presentPaymentSheet` which includes a `timeout` property. [#1287](https://github.com/stripe/stripe-react-native/pull/1287)

## 0.23.3 - 2023-02-07 (📌 Expo SDK 48)

**Fixes**

- Fixes a build failure on Android when using `stripe-android` v20.19.2. [#1289](https://github.com/stripe/stripe-react-native/pull/1289)

## 0.23.2 - 2023-02-06

**Fixes**

- Fixed a bug on Android where `canAddCardToWallet` wouldn't correctly return the `details.token` object. [#1282](https://github.com/stripe/stripe-react-native/pull/1282)

## 0.23.1 - 2023-01-25

> **Note**: This version pulls in a new version of `stripe-android` that now requires v1.8.0 of the Kotlin Gradle plugin. [Refer to this issue for a limited workaround](https://github.com/stripe/stripe-react-native/issues/1294#issuecomment-1426150258).

**Fixes**

- Fixed an issue with `confirmPlatformPaySetupIntent` on iOS. [#1266](https://github.com/stripe/stripe-react-native/pull/1266)
- Fixed types so that Klarna accepts the `shippingDetails` property. [#1272](https://github.com/stripe/stripe-react-native/pull/1272)
- Both [`PaymentIntent.Result`](https://stripe.dev/stripe-react-native/api-reference/interfaces/PaymentIntent.Result.html) and [`SetupIntent.Result`](https://stripe.dev/stripe-react-native/api-reference/interfaces/SetupIntent.Result.html) types now include a `paymentMethod` field. This replaces the `paymentMethodId` field, which will be removed in a later release. [#1272](https://github.com/stripe/stripe-react-native/pull/1272)

## 0.23.0 - 2023-01-09

**Breaking changes**

- `createPlatformPayPaymentMethod` no longer returns a `token` object. [#1236](https://github.com/stripe/stripe-react-native/issues/1236)
  - If your integration depends on Stripe's Tokens API, please use `createPlatformPayToken`, which accepts identical arguments.

**Fixes**

- Fixed an issue with `createPlatformPayPaymentMethod` on iOS where a "Canceled" error could be returned in production. [#1236](https://github.com/stripe/stripe-react-native/issues/1236)
- Fixed an issue where the `PlatformPayButton` with `type={PlatformPay.ButtonType.GooglePayMark}` would be unclickable. [#1236](https://github.com/stripe/stripe-react-native/issues/1236)
- Fixed an issue on Android where `CardField` would render without the necessary padding. [48debb2](https://github.com/stripe/stripe-react-native/commit/48debb27de4b02d8309b4e42737be066cdf33835)
- Fixed an issue on iOS where providing a `null` value to certain method parameters would result in a crash. [#1252](https://github.com/stripe/stripe-react-native/pull/1252)

## 0.22.1 - 2022-12-07

**Fixes**

- Fixed the `ShippingMethod` type to contain the `isPending` field instead of a `type` field (which previously was never correct). This reflects the inputs accepted. [#1227](https://github.com/stripe/stripe-react-native/pull/1227)
- Fixed the `ShippingMethod` type to contain the `startDate` and `endDate` keys, if applicable. [#1227](https://github.com/stripe/stripe-react-native/pull/1227)
- Fixed instances of the "duplicate registered views" error. [#1233](https://github.com/stripe/stripe-react-native/pull/1233)
- Fixed extra margin that was being added to `<CardForm />` on Android. [#1234](https://github.com/stripe/stripe-react-native/pull/1234)

## 0.22.0 - 2022-12-02

**Breaking changes**

**Features**

- Added the `hasPairedAppleWatch` option to `canAddCardToWallet`. [#1219](https://github.com/stripe/stripe-react-native/pull/1219)
- Added new functions and a new component to streamline integrating with Apple and Google Pay and add more feature support. See the [Migrating to Platform Pay guide](./MIGRATING.md#migrating-from-versions--0290) for more details. The old Apple and Google Pay APIs are marked as `deprecated` and will be removed in a future release, but are still supported in this version.

**Fixes**

- Fixed an issue where builds would error with the message `'const' enums are not supported.` [see commit](https://github.com/stripe/stripe-react-native/commit/f882bfa588aa6d23a980b4b43d2cca660ca1dd2a)
- Fixed an issue where the `canAddCardToWallet` method would sometimes wrongly return `false` with a `details.status` of `MISSING_CONFIGURATION` in production builds. [#1215](https://github.com/stripe/stripe-react-native/pull/1215)
- Fixed an issue on Android where, for certain countries, the postal code would not be enabled but would still be required. [#1213](https://github.com/stripe/stripe-react-native/pull/1213)
- Fixed an issue on iOS where `canAddCardToWallet` would return `false` if the card had already been provisioned on a paired device like an Apple Watch, but had not yet been provisioned on the current device, and would also return `false` if the card had been provisioned on the current device, but not on a paired Apple Watch. [#1219](https://github.com/stripe/stripe-react-native/pull/1219)

## 0.21.0 - 2022-11-15

**Breaking changes**

**Features**

- Added the `<AddressSheet />` component, which enables you to collect local and international shipping or billing addresses from your customers _with_ address autocomplete. [#1169](https://github.com/stripe/stripe-react-native/pull/1169)
  - [Find the docs here](https://stripe.com/docs/elements/address-element?platform=react-native)
- Added the `defaultShippingDetails` field to the `params` argument in `initPaymentSheet(params)`. This will allow you to collect shipping details (either in your own UI or using the new `<AddressSheet />` component) for payments in the Payment Sheet. [#1169](https://github.com/stripe/stripe-react-native/pull/1169)

**Fixes**

- Fixed a build error on Android when using Kotlin version 1.7.10. [#1195](https://github.com/stripe/stripe-react-native/pull/1195)

## 0.20.0 - 2022-11-03

**Breaking changes**

- This library now supports iOS 13 and up, due to `stripe-ios` increasing the deployment target. If you would like to build for iOS 12, please continue to use `@stripe/stripe-react-native@0.19.0`. [#1190](https://github.com/stripe/stripe-react-native/pull/1190)

**Features**

- Added [Link](https://stripe.com/docs/payments/link) support in Payment Sheet. [#1176](https://github.com/stripe/stripe-react-native/pull/1176)
- Added the `resetPaymentSheetCustomer` method to clear persisted authentication state in the PaymentSheet. [#1176](https://github.com/stripe/stripe-react-native/pull/1176)
- Added `preferredNetwork` and `availableNetworks` fields to the `CardResult` payment method. [#1176](https://github.com/stripe/stripe-react-native/pull/1176)
- Added support for custom fonts to `CardForm` and `CardView` on Android. [#1150](https://github.com/stripe/stripe-react-native/pull/1150)
- Added support for customizing the call to action button label in Payment Sheet by providing the `primaryButtonLabel` property to `initPaymentSheet()`. [#1190](https://github.com/stripe/stripe-react-native/pull/1190)

**Fixes**

- Fixed an issue on iOS where `confirmSetupIntent` would throw an error if the `Card` payment method was provided with the `paymentMethodId` parameter. [#1151](https://github.com/stripe/stripe-react-native/pull/1151)
- Upgraded `stripe-android` to 20.15.+. [#1176](https://github.com/stripe/stripe-react-native/pull/1176)
- Upgraded `stripe-ios` to 23.1.+. [#1190](https://github.com/stripe/stripe-react-native/pull/1190)
- Fixed `FinancialConnections.Subcategory` and `FinancialConnections.Permission` types to be camel-case instead of snake case. [#1176](https://github.com/stripe/stripe-react-native/pull/1176)
- Fixed an issue with Financial Connections on iOS where the app wouldn't properly redirect back after authentication. [#1178](https://github.com/stripe/stripe-react-native/pull/1178)
- Fixed `borderWidth` and `borderRadius` for `<CardField />` and `CardForm />` was inconsistent across iOS and Android. [#1182](https://github.com/stripe/stripe-react-native/pull/1182)

## 0.19.0 - 2022-09-16 (📌 Expo SDK 47)

**Breaking changes**

- To comply with Google's [new branding guidelines for the Google Pay button](https://developers.google.com/pay/api/android/guides/brand-guidelines), the `<GooglePayButton />` component's `type` prop now only accepts `standard` or `pay` (`pay_shadow`, `pay_dark`, `standard_shadow`, and `standard_dark` were all removed). It defaults to `standard`. [#1135](https://github.com/stripe/stripe-react-native/pull/1135)
- Your `compileSdkVersion` (in `android/build.gradle`) now must be at least 33. Changing your `compileSdkVersion` does not change runtime behavior.

**Features**

- Add `returnURL` as an optional parameter to `handleNextAction`. Use this so the Stripe SDK can redirect back to your app after authentication. [#1104](https://github.com/stripe/stripe-react-native/pull/1104)

**Fixes**

- Fixed an issue where the error resolved on iOS wasn't the root error. [#1105](https://github.com/stripe/stripe-react-native/pull/1105)
- Fix Expo Config Plugin support on SDK 46. [#1111](https://github.com/stripe/stripe-react-native/pull/1111)
- Updated `stripe-ios` from 22.7.+ to 22.8.+. Updated `stripe-android` from 20.9.+ to 20.12.+. This updates the Google Pay button to match the new brand guidelines. [#1135](https://github.com/stripe/stripe-react-native/pull/1135)

## 0.18.1 - 2022-08-19

**Breaking changes**

**Features**

**Fixes**

- Fixed an issue where some promises on Android would never resolve when using React Native 0.65.x or under. [#1089](https://github.com/stripe/stripe-react-native/pull/1089).

## 0.18.0 - 2022-08-17

**Breaking changes**

- Your `compileSdkVersion` (in `android/build.gradle`) now must be at least `32`. Changing your `compileSdkVersion` does not change runtime behavior.

**Features**

- `confirmPayment` can now be called with _just_ a client secret (e.g. `await confirmPayment("payment-intent-id")`), in other words the payment method can be excluded. If the payment method is excluded, it is assumed by the SDK that you have attached the payment method on the server-side during payment intent creation. [#1084](https://github.com/stripe/stripe-react-native/pull/1084)
- Payment Sheet now supports Link on iOS. [#1086](https://github.com/stripe/stripe-react-native/pull/1086).

**Fixes**

- Fixed a bug on Android where `collectBankAccountForPayment`, `collectBankAccountForSetup`, `collectBankAccountToken`, and `collectFinancialConnectionsAccounts` wouldn't work with Stripe Connect accounts. [#1086](https://github.com/stripe/stripe-react-native/pull/1086).
- Upgraded `stripe-ios` to 22.7.+ and `stripe-android` to 20.9.+.

## 0.17.0 - 2022-08-11

**Breaking changes**

**Features**

- Added the [`collectBankAccountToken`](https://stripe.com/docs/financial-connections/connect-payouts?platform=react-native) & [`collectFinancialConnectionsAccounts`](https://stripe.com/docs/financial-connections/other-data-powered-products?platform=react-native) functions.

**Fixes**

- Fixed an issue where `collectBankAccountForPayment` and `collectBankAccountForSetup` would fail on Android when using React Native 0.65.x or under. [#1059](https://github.com/stripe/stripe-react-native/pull/1059)
- Fixed an issue where Android apps could crash with the error `IllegalStateException: Cannot remove Fragment attached to a different FragmentManager`. [#1054](https://github.com/stripe/stripe-react-native/pull/1054)
- Bumped Gradle from 4.2.2 to 7.1.1. [#1058](https://github.com/stripe/stripe-react-native/pull/1058)

## 0.16.0 - 2022-07-22

**Breaking changes**

- The `<GooglePayButton />` component no longer overrides the `type` to use the dark mode version when the device is in Dark Mode. If you set the `type` value, it will always be respected. If you don't set the `type` value, it will match the system's theme (`standard_shadow` when in Light Mode, and `standard_dark` when in Dark Mode). [#1051](https://github.com/stripe/stripe-react-native/pull/1051)

**Features**

- Added support for `pay_dark` and `standard_dark` to the `<GooglePayButton />` component's `type` prop. This allows you to display the [dark Google Pay button](https://developers.google.com/pay/api/android/guides/brand-guidelines). [#1051](https://github.com/stripe/stripe-react-native/pull/1051)
- Added support for `borderColor`, `borderRadius`, and `cursorColor` to `CardForm`'s `cardStyle` prop on iOS (already exists on Android). [#1048](https://github.com/stripe/stripe-react-native/pull/1048)

**Fixes**

- Reduced the size of the `@stripe/stripe-react-native` by preventing unnecessary files from being published. [#1043](https://github.com/stripe/stripe-react-native/pull/1043)

## 0.15.0 - 2022-07-14

**Breaking changes**

- [#1020](https://github.com/stripe/stripe-react-native/pull/1020) Changed some of fields for the `params` object that is supplied to `initPaymentSheet(params)`:
  - **Changed the `applePay` field**. Previously this field accepted a boolean, now it accepts an object of type `ApplePayParams`, which includes the `merchantCountryCode` field, and a new `paymentSummaryItems` field (see "Features" below).
  - **Changed the `googlePay` field**. Previously this field accepted a boolean, now it accepts an object of type `GooglePayParams`, which includes the `merchantCountryCode`, `currencyCode`, and `testEnv` fields.
  - Since the `merchantCountryCode` field now lives under the `applePay` and `googlePay` objects, it has been removed from the base `params` object.
  - Similarly, since the `currencyCode` and `testEnv` fields now live under the `googlePay` object, they have been removed from the base `params` object .
- [#1020](https://github.com/stripe/stripe-react-native/pull/1020) In `ApplePay.CartSummaryItem`:
  - Renamed `type` to `isPending`- (if you had `type: 'pending'`, replace it with `isPending: true`. if `type: 'final'`, either remove it or set `isPending: false`).
    - The same change was made to `ApplePay.ShippingMethod`: renamed `type` to `isPending`.
  - Added a **new** `paymentType` field. This field is **required**, and in all pre-existing cases where you created a `CartSummaryItem`, should be set to `paymentType: 'Immediate'` (support for types `Deferred` and `Recurring` wasn't available until this release).

**Features**

- Added support for iOS 15 `paymentSummaryItems`: `PKDeferredPaymentSummaryItem` and `PKRecurringPaymentSummaryItem`.
- You can now specify Apple Pay line items to be displayed when paying with Apple Pay in PaymentSheet by providing `applePay.paymentSummaryItems` to the `initPaymentSheet` method. [#1020](https://github.com/stripe/stripe-react-native/pull/1020)
- Added support for Affirm (previously, Affirm was only available in the Payment Sheet). [1036](https://github.com/stripe/stripe-react-native/pull/1036)

**Fixes**

- Fixed behavior of `CardField` and `CardForm` on Android to match that on iOS; postal code input no longer accepts characters that are never present in postal codes (anything besides 0-9, a-z, A-Z, hyphens, and whitespace). [#1027](https://github.com/stripe/stripe-react-native/pull/1027).
- Fixed an issue on older version of React Native where calling `collectBankAccountForSetup` or `collectBankAccountForPayment` and getting a `Canceled` result could cause a crash. [#1037](https://github.com/stripe/stripe-react-native/pull/1037)
- Fixed an issue where some Android builds would fail on the `lintVitalRelease` step. [#1038](https://github.com/stripe/stripe-react-native/pull/1038)

## 0.14.0 - 2022-06-30

**Breaking changes**

**Features**

- Added the `canAddCardToWallet` method. [#986](https://github.com/stripe/stripe-react-native/pull/986).

**Fixes**

- Fix build errors on Xcode 14 beta 1 by upgrading `stripe-ios` to `~>22.5.1`. [#1011](https://github.com/stripe/stripe-react-native/pull/1011)
- Fixed an issue on Android where the `brand` field in `CardField`'s `onCardChange` callback wouldn't be set unless the card details were fully complete. [#1012](https://github.com/stripe/stripe-react-native/pull/1012)
- Fixed an issue where Payment Sheet would cause crashes on Android if `merchantDisplayName` wasn't provided. [#1015](https://github.com/stripe/stripe-react-native/pull/1015)
- Fixed a bug on Android where a crash could occur if the PaymentSheet was canceled and opened again. [#1014](https://github.com/stripe/stripe-react-native/pull/1014)
- Fixed an instance on iOS where `CardField`'s expiry date would remain marked as valid, even when it's invalid. [#1018](https://github.com/stripe/stripe-react-native/issues/1018)

## 0.13.1 - 2022-06-16 (📌 Expo SDK 46)

**Breaking changes**

**Features**

**Fixes**

- Never show postal code input in `CardField` if `postalCodeEnabled=false` (regardless of `countryCode`). [#996](https://github.com/stripe/stripe-react-native/pull/996)

## 0.13.0 - 2022-06-15

**Breaking changes**

**Features**

- Added a `defaultValues` prop to the `CardForm` component. Currently only accepts `countryCode`, and is Android-only. [#974](https://github.com/stripe/stripe-react-native/pull/974)
- Added the `countryCode` prop to the `CardField` component. [#989](https://github.com/stripe/stripe-react-native/pull/989)
- Added option to create a PII token (represents the details of personally identifiable information) to the `createToken` method. [#976](https://github.com/stripe/stripe-react-native/pull/976)

**Fixes**

- Resolve with an Error (of type `Canceled`) if no payment option is selected in the Payment Sheet custom flow (i.e., the `x` button is clicked to close the Payment Sheet). [#975](https://github.com/stripe/stripe-react-native/pull/975)
- Fixed an issue on Android where the `complete` field in the `onCardChange` callback would incorrectly be set to `true` even if the postal code wasn't filled out. [#989](https://github.com/stripe/stripe-react-native/pull/989)
- Make `SetupIntent.lastSetupError` and `PaymentIntent.lastPaymentError` object shape consistent on iOS and Android.[#990](https://github.com/stripe/stripe-react-native/pull/990)

## 0.12.0 - 2022-06-02

**Breaking changes**

- Renamed `appearance.shapes.shadow.borderRadius` to `appearance.shapes.shadow.blurRadius`, and `appearance.primaryButton.shapes.shadow.borderRadius` to `appearance.primaryButton.shapes.shadow.blurRadius`. [#962](https://github.com/stripe/stripe-react-native/pull/962)

**Features**

**Fixes**

- Fixed cases where Android apps would crash with the error: `Unable to instantiate fragment com.reactnativestripesdk.PaymentLauncherFragment`. [#965](https://github.com/stripe/stripe-react-native/pull/965)
- Fixed `appearance.shapes.shadow.offset` and `appearance.primaryButton.shapes.shadow.offset` not applying the y-coordinate in the correct direction. [#962](https://github.com/stripe/stripe-react-native/pull/962)
- Fixed a bug where `handleNextAction` wouldn't resolve on Android when using 3DS2. [#966](https://github.com/stripe/stripe-react-native/pull/966)
- Fixed a bug where the wrong CVC icon was show in the `CardForm` component on Android. [#966](https://github.com/stripe/stripe-react-native/pull/966)
- The card brand tint color is now correctly set in the `CardField` component on Android via the `cardStyle.textColor` prop. [#851](https://github.com/stripe/stripe-react-native/pull/851)

## 0.11.0 - 2022-05-24

**Breaking changes**

- Removed support for `primaryButtonColor` field on `initPaymentSheet()`. Please use the new `appearance.primaryButton.colors.background` field instead. [#940](https://github.com/stripe/stripe-react-native/pull/940)

**Features**

- You can now customize the appearance of your Payment Sheet via the `appearance` field on `initPaymentSheet()`. [#940](https://github.com/stripe/stripe-react-native/pull/940)
- Added Affirm and AU BECS Direct Debit support to Payment Sheet. [#940](https://github.com/stripe/stripe-react-native/pull/940)

**Fixes**

- Improved error messages on Android for failed `confirmPayment` and `confirmSetupIntent` calls, and any Google Pay related methods. [#957](https://github.com/stripe/stripe-react-native/pull/957)
- Made Android card validation state consistent with iOS in the `CardField` `onCardChange` callback. [#958](https://github.com/stripe/stripe-react-native/pull/958)

## 0.10.0 - 2022-05-19

**Breaking changes**

**Features**

- Card scanning is available in payment sheet on Android. [#944](https://github.com/stripe/stripe-react-native/pull/944)
  - To enable this, you will need to add `implementation 'com.stripe:stripecardscan:20.3.+'` to your `dependencies {}` block in `android/app/build.gradle`.
- `us_bank_account` payment method is now available in the payment sheet on Android. [#944](https://github.com/stripe/stripe-react-native/pull/944)

**Fixes**

## 0.9.0 - 2022-05-10

- [#913](https://github.com/stripe/stripe-react-native/pull/913) BREAKING CHANGE: Changed props for the `<AddToWalletButton />` component. Instead of passing `cardHolderName`, `cardLastFour`, `cardDescription`, and `cardBrand` directly as props, you will instead pass a `cardDetails` prop, which is an object containing the following fields:
  - `primaryAccountIdentifier`: The `wallet.primary_account_identifier` value from the issued card.
  - `name`: The card holder name (previously `cardHolderName`).
  - `description`: A user-facing description of the card (previously `cardDescription`).
  - `lastFour`: Last 4 digits of the card, optional (previously `cardLastFour`).
  - `brand`: The card brand, optional (previously `cardBrand`).
- [#925](https://github.com/stripe/stripe-react-native/pull/925) Feat: `us_bank_account` payment method is now available in the payment sheet on iOS. (& Updated `stripe-ios` from 22.2.0 to 22.3.0)
- [#929](https://github.com/stripe/stripe-react-native/pull/929) Feat: added PayPal support (not currently supported for SetupIntents)
- [#928](https://github.com/stripe/stripe-react-native/pull/928) feat: expose 'cvc' when `dangerouslyGetCardDetails` is set to true
- [#931](https://github.com/stripe/stripe-react-native/pull/931) feat: add token & paymentMethodId handling to confirmPayment for Cards
- [#932](https://github.com/stripe/stripe-react-native/pull/932) fix: manually forward activity results to paymentLauncherFragment
- [#933](https://github.com/stripe/stripe-react-native/pull/933) fix: address "Can not perform this action after onSaveInstanceState" crashes on Android
- [#914](https://github.com/stripe/stripe-react-native/pull/914) fix: add `fingerprint` to Card result object on Android (already present on iOS)
- [#912](https://github.com/stripe/stripe-react-native/pull/912) fix: allow for providing zip code straight from `CardField` component on Android

## 0.8.0 - 2022-04-27

- **Breaking: This version requires you use `react-native@0.64.0` or above**
- [#902](https://github.com/stripe/stripe-react-native/pull/902) fix: create custom babel plugin for package.json imports in src/
- [#889](https://github.com/stripe/stripe-react-native/pull/889) Feat: add support for push provisioning (adding cards to native wallets)
- [#890](https://github.com/stripe/stripe-react-native/pull/890) BREAKING CHANGE: Changed parameters for: `createPaymentMethod`, `confirmPayment`, `confirmSetupIntent`, `collectBankAccountForPayment`, and `collectBankAccountForSetup`. Please read [this migration guide](./MIGRATING.md#migrating-from-versions--080) for details.
  - Renamed `type` field to `paymentMethodType` on `PaymentMethod.Result`, `PaymentIntent.Result`, and `SetupIntent.Result` (result of `createPaymentMethod`, `retrieveSetupIntent`, `confirmSetupIntent`, `confirmPayment`, `collectBankAccountForPayment`, `collectBankAccountForSetup`, `verifyMicrodepositsForPayment`, and `verifyMicrodepositsForSetup`).
- [#849](https://github.com/stripe/stripe-react-native/pull/849) BREAKING CHANGE: Renamed `placeholder` prop on `<CardField />` and `<CardForm />` to `placeholders`.
- [#849](https://github.com/stripe/stripe-react-native/pull/849) Feat: Added customized styling options to `<CardForm />` on Android.

## 0.7.0 - 2022-04-19

- [#894](https://github.com/stripe/stripe-react-native/pull/894) Fix: `<CardField />` `onBlur` callback will now be called appropriately on Android
- [#846](https://github.com/stripe/stripe-react-native/pull/846) Fix: Avoid crashes when `currentActivity` is null
- [#879](https://github.com/stripe/stripe-react-native/pull/879) Feat: Add support for ACHv2 payments on Android (already existed on iOS).
- [#879](https://github.com/stripe/stripe-react-native/pull/879) Chore: Upgraded `stripe-android` from v19.3.+ to v20.1.+
- [#837](https://github.com/stripe/stripe-react-native/pull/837) BREAKING CHANGE: Mostly fixes and changes to types, but some method's now accept slightly different parameters:
  - Removed `setUrlSchemeOnAndroid` in favor of `setReturnUrlSchemeOnAndroid`. `setReturnUrlSchemeOnAndroid` functions exactly the same, this is just a rename.
  - Removed `handleCardAction` in favor of `handleNextAction`. `handleNextAction` functions exactly the same, this is just a rename.
  - `createPaymentMethod`'s `billingDetails` and `shippingDetails` parameters no longer accept the `addressPostalCode`, `addressCity`, `addressCountry`, `addressLine1`, `addressLine2`, or `addressState` keys. Instead, they accept an `address` object containing: `city`, `country`, `line1`, `line2`, `postalCode`, `state`.
  - `confirmPayment`'s `billingDetails` and `shippingDetails` parameters no longer accept the `addressPostalCode`, `addressCity`, `addressCountry`, `addressLine1`, `addressLine2`, or `addressState` keys. Instead, they accept an `address` object containing: `city`, `country`, `line1`, `line2`, `postalCode`, `state`.
  - `BillingDetails` no longer includes `addressPostalCode`, `addressCity`, `addressCountry`, `addressLine1`, `addressLine2`, or `addressState` keys. Instead, it includes an `address` object containing: `city`, `country`, `line1`, `line2`, `postalCode`, `state` keys.
  - `ShippingDetails` no longer includes `addressPostalCode`, `addressCity`, `addressCountry`, `addressLine1`, `addressLine2`, or `addressState` keys. Instead, it includes an `address` object containing: `city`, `country`, `line1`, `line2`, `postalCode`, `state` keys.
  - `PaymentIntents` was renamed `PaymentIntent`. (If you were using `PaymentIntents.Status`, now you must change it to `PaymentIntent.Status`)
  - `SetupIntents` was renamed `SetupIntent`. (If you were using `SetupIntents.Status`, now you must change it to `SetupIntent.Status`)
  - (Typescript) `Card.Token` is now `Token.Result`
  - (Typescript) `Card.Brand` is now `Token.CardBrand`
  - (Typescript) `Card.TokenType` is now `Token.Type`
  - (Typescript) `Card.BankAccount` is now `Token.BankAccount`
  - (Typescript) `Card.Params` is now `Token.Params`
  - (Typescript) `CardFormView.Names` is now `CardFormView.FieldName`
  - (Typescript) `CardFieldInput.Names` is now `CardFieldInput.FieldName`
  - (Typescript) `ApplePayButtonComponent.Styles` is now `ApplePayButtonComponent.Style`
  - (Typescript) `ApplePayButtonComponent.Types` is now `ApplePayButtonComponent.Type`
  - (Typescript) `PaymentMethod` is now `PaymentMethod.Result`
  - (Typescript) `PaymentIntent` is now `PaymentIntent.Result`
  - (Typescript) `SetupIntent` is now `SetupIntent.Result`
  - (Typescript) Exports that were under the `Card` namespace are now under `Token`
  - (Typescript) `CreateTokenParams` is now `Token.CreateParams`
  - (Typescript) `BankAcccountHolderType` is now `Token.BankAcccountHolderType`
  - (Typescript) `ThreeDSecureConfigurationParams` is now `ThreeDSecure.ConfigurationParams`
  - (Typescript) `PaymentMethodCreateParams.Params` is now `PaymentMethod.CreateParams`
  - (Typescript) `PaymentMethodCreateParams.Options` is now `PaymentMethod.ConfirmOptions`
  - (Typescript) `CreateTokenParams` is now `Token.CreateParams`
  - (Typescript) `ConfirmSetupIntent.Params` is now `SetupIntent.ConfirmParams`
  - (Typescript) `ConfirmSetupIntent.Options` is now `SetupIntent.ConfirmOptions`
  - (Typescript) `confirmPayment` now accepts the `PaymentIntent.ConfirmParams` (same type, just renamed).
  - (Typescript) `BillingDetails` type is now exported directly, instead of under the `PaymentMethodCreateParams` object.
  - (Typescript) `presentGooglePay` now accepts `GooglePay.PresentParams`
  - (Typescript) `GooglePay.PresentGooglePayParams` is now `GooglePay.PresentParams`
  - (Typescript) `GooglePay.PresentGooglePayType` is now `GooglePay.PresentType`
  - (Typescript) `GooglePay.IsGooglePaySupportedParams` is now `GooglePay.IsSupportedParams`
  - (Typescript) Removed `GooglePay.SetupIntentParams`

## 0.6.1 - 2022-04-01 (📌 Expo SDK 45)

- Fix: correctly overwrite `package.json` import via babel. [#924](https://github.com/stripe/stripe-react-native/pull/924)
- Fix: upgrade expo config plugins. [#936](https://github.com/stripe/stripe-react-native/pull/936)

## 0.6.0 - 2022-04-01

- [#861](https://github.com/stripe/stripe-react-native/pull/861) BREAKING: This library now supports iOS 12 and up, due to `stripe-ios` increasing the deployment target. If you would like to build for iOS 11, please continue to use `@stripe/stripe-react-native@0.5.0`.
  - To upgrade your iOS deployment target to 12.0, you can either do so in Xcode under your `Build Settings`, or by modifying `IPHONEOS_DEPLOYMENT_TARGET` in your `project.pbxproj` directly. You will also need to update your Podfile to target `:ios, '12.0'`.
- [#861](https://github.com/stripe/stripe-react-native/pull/861) Feat: Add support for ACHv2 payments **on iOS only**.
- [#861](https://github.com/stripe/stripe-react-native/pull/861) Chore: Upgrade `stripe-ios` to 22.0.0.

## 0.5.0 - 2022-03-29

- [#863](https://github.com/stripe/stripe-react-native/pull/863) Feat: add card ID and bankAccount ID to token response
- [#862](https://github.com/stripe/stripe-react-native/pull/862) Feat: Add support for setting a card's `currency` when creating a Token
- [#854](https://github.com/stripe/stripe-react-native/pull/854) Chore: Upgrade `stripe-ios` to 21.13.0. Upgrade `stripe-android` to 19.3.0.
- [#845](https://github.com/stripe/stripe-react-native/pull/845) Feat: Added support for `placeholderColor`, `textErrorColor `, `borderColor`, `borderRadius`, and `borderWidth` for `AuBECSDebitForm` on iOS

## 0.4.0 - 2022-03-10

- [#821](https://github.com/stripe/stripe-react-native/pull/821) Feat: Add support for Klarna
- [#630](https://github.com/stripe/stripe-react-native/pull/630) Fix: card field focus jumps back to the card number field on Android
- [#824](https://github.com/stripe/stripe-react-native/pull/824) Fix: Google Pay error code when canceled should be 'Canceled'
- [#832](https://github.com/stripe/stripe-react-native/pull/832)
  - Deprecated `setUrlSchemeOnAndroid` in favor of `setReturnUrlSchemeOnAndroid`. `setReturnUrlSchemeOnAndroid` functions exactly the same, this is just a rename. `setUrlSchemeOnAndroid` will be removed in a future release.
  - Deprecated `handleCardAction` in favor of `handleNextAction`. `handleNextAction` functions exactly the same, this is just a rename. `handleCardAction` will be removed in a future release.
  - fix: Set `returnUrl` on Android in `confirmPayment` and `confirmSetupIntent`.
  - fix: Don't request focus on initialization of `CardForm` by default.

## 0.3.0 - 2022-02-17

- [#810](https://github.com/stripe/stripe-react-native/pull/810) Feat: add `isGooglePaySupported` method
- [#809](https://github.com/stripe/stripe-react-native/pull/809) Fix: do not crash if no routing number provided when creating a bank account token on Android
- [#814](https://github.com/stripe/stripe-react-native/pull/814) Fix: cleanup `paymentSheetFlowController` ref before initializing new payment sheet
- [#806](https://github.com/stripe/stripe-react-native/pull/806) Fix: properly assign `cursorColor` style on Android `CardField` (requires Android 10 or higher).
- [#817](https://github.com/stripe/stripe-react-native/pull/817) Chore: Upgrade `stripe-ios` to v21.12.0 and `stripe-android` to v19.2.+

## 0.2.4 - 2022-02-10

- [#788](https://github.com/stripe/stripe-react-native/pull/788) fix: assign `paymentSheetFragment` directly, instead of through intents which would sometimes result in a `NullPointerException`.
- [#591](https://github.com/stripe/stripe-react-native/pull/591) feat: add option to create a token directly from a bank account.
- [#801](https://github.com/stripe/stripe-react-native/pull/801) Upgraded `stripe-ios` to v21.11.1. Upgraded `stripe-android` to v19.1.+. Added Android 12 support to example.
- [#774](https://github.com/stripe/stripe-react-native/pull/774) feat: Add `currencyCode` support to `initPaymentSheet` for Google Pay & Setup Intents
- [#726](https://github.com/stripe/stripe-react-native/pull/726) Update build.gradle to be more flexible in version of `stripe-android` ([#726](https://github.com/stripe/stripe-react-native/issues/726))
- [#675](https://github.com/stripe/stripe-react-native/pull/675) Bug fixes for server example ([#675](https://github.com/stripe/stripe-react-native/issues/675))
- [#629](https://github.com/stripe/stripe-react-native/pull/629) feat: Add validation state to CardField ([#423](https://github.com/stripe/stripe-react-native/issues/423)) ([#629](https://github.com/stripe/stripe-react-native/issues/629))
- [#702](https://github.com/stripe/stripe-react-native/pull/702) docs: Update GooglePay.md ([#702](https://github.com/stripe/stripe-react-native/issues/702))
- [#690](https://github.com/stripe/stripe-react-native/pull/690) docs: Correct default for existingPaymentMethodRequired ([#690](https://github.com/stripe/stripe-react-native/issues/690))
- [#660](https://github.com/stripe/stripe-react-native/pull/660) docs: Fixed readme js object typo ([#660](https://github.com/stripe/stripe-react-native/issues/660))
- [#657](https://github.com/stripe/stripe-react-native/pull/657) chore: updated the dependencies for the example app ([#657](https://github.com/stripe/stripe-react-native/issues/657))
- [#658](https://github.com/stripe/stripe-react-native/pull/658) fix: TS issue with 0.2.3 StripeProvider cannot be used as a JSX component ([#658](https://github.com/stripe/stripe-react-native/issues/658))
- [#635](https://github.com/stripe/stripe-react-native/pull/635) fix: billing address postal code ([#635](https://github.com/stripe/stripe-react-native/issues/635))

## 0.2.3 - 2021-10-18 (📌 Expo SDK 44)

- [#565](https://github.com/stripe/stripe-react-native/pull/565) chore: Add jest mock file ([#565](https://github.com/stripe/stripe-react-native/issues/565))
- [#587](https://github.com/stripe/stripe-react-native/pull/587) chore: Update Podfile.lock stripe-react-native version ([#587](https://github.com/stripe/stripe-react-native/issues/587))
- [#568](https://github.com/stripe/stripe-react-native/pull/568) fix: check support for specific TextInputState methods ([#568](https://github.com/stripe/stripe-react-native/issues/568))
- [#631](https://github.com/stripe/stripe-react-native/pull/631) chore: Update tips migration guide ([#631](https://github.com/stripe/stripe-react-native/issues/631))
- [#601](https://github.com/stripe/stripe-react-native/pull/601) feat: Add button color, return URL, allowsDelayedPaymentMethods, and billing details to PaymentSheet ([#601](https://github.com/stripe/stripe-react-native/issues/601))

## 0.2.2 - 2021-09-15 (📌 Expo SDK 43)

- [#588](https://github.com/stripe/stripe-react-native/pull/588) fix: use the LocalBroadcastManager ([#588](https://github.com/stripe/stripe-react-native/issues/588))

## 0.2.1 - 2021-09-02

- [#548](https://github.com/stripe/stripe-react-native/pull/548) chore: split apple pay address by new line ([#531](https://github.com/stripe/stripe-react-native/issues/531))
- [#546](https://github.com/stripe/stripe-react-native/pull/546) fix: resolve initGooglePay with error if it's not available ([#533](https://github.com/stripe/stripe-react-native/issues/533))
- [#525](https://github.com/stripe/stripe-react-native/pull/525) feat: add `openApplePaySetup` method ([#400](https://github.com/stripe/stripe-react-native/issues/400))
- [#521](https://github.com/stripe/stripe-react-native/pull/521) fix: support cardFormView for createToken method
- [#514](https://github.com/stripe/stripe-react-native/pull/514) feat: simpify `presentPaymentSheet`
- [#513](https://github.com/stripe/stripe-react-native/pull/513) fix: set `null` as initial value for `isApplePaySupported` ([#496](https://github.com/stripe/stripe-react-native/issues/496))
- [#506](https://github.com/stripe/stripe-react-native/pull/506) feat: enhance payment sheet dx ([#505](https://github.com/stripe/stripe-react-native/issues/505))

## 0.2.0 - 2021-08-03

- [#415](https://github.com/stripe/stripe-react-native/pull/415) feat: add multiline card form element ([#83](https://github.com/stripe/stripe-react-native/issues/83))
- [#441](https://github.com/stripe/stripe-react-native/pull/441) feat(android): add standalone Google Pay ([#9](https://github.com/stripe/stripe-react-native/issues/9))
- [#422](https://github.com/stripe/stripe-react-native/pull/422) feat: add WeChat Pay ([#52](https://github.com/stripe/stripe-react-native/issues/52))
- [#453](https://github.com/stripe/stripe-react-native/pull/453) chore: add JCB support for Apple Pay ([#43](https://github.com/stripe/stripe-react-native/issues/430))
- [#451](https://github.com/stripe/stripe-react-native/pull/451) fix: send postal code with card details ([#420](https://github.com/stripe/stripe-react-native/issues/420))
- [#436](https://github.com/stripe/stripe-react-native/pull/436) fix: cardfield crashes app ([#391](https://github.com/stripe/stripe-react-native/issues/391))
- [#419](https://github.com/stripe/stripe-react-native/pull/419) fix(android): error handling for createToken ([#405](https://github.com/stripe/stripe-react-native/issues/405))

## 0.1.5 - 2021-07-14

- [#394](https://github.com/stripe/stripe-react-native/pull/394) **[BREAKING CHANGE]** fix: createToken response discrepancy ([#344](https://github.com/stripe/stripe-react-native/issues/344))
- [#354](https://github.com/stripe/stripe-react-native/pull/354) **[BREAKING CHANGE]** chore: rename top-level export `confirmPaymentMethod` to `confirmPayment` ([#318](https://github.com/stripe/stripe-react-native/issues/318))
- [#416](https://github.com/stripe/stripe-react-native/pull/416) fix(android): googlePay setting on initPaymentSheet
- [#392](https://github.com/stripe/stripe-react-native/pull/392) fix: `created` timestamp discrepancy ([#368](https://github.com/stripe/stripe-react-native/issues/368))
- [#395](https://github.com/stripe/stripe-react-native/pull/395) fix: resolve `initPaymentSheet` only when ready ([#315](https://github.com/stripe/stripe-react-native/issues/315))
- [#390](https://github.com/stripe/stripe-react-native/pull/390) fix: add missing setupFutureUsage param ([#367](https://github.com/stripe/stripe-react-native/issues/367))
- [#389](https://github.com/stripe/stripe-react-native/pull/389) fix: set url scheme when using paymentMethodId ([#378](https://github.com/stripe/stripe-react-native/issues/378))
- [#337](https://github.com/stripe/stripe-react-native/pull/337) feat: expose CardField methods (focus, blur, clear)
- [#366](https://github.com/stripe/stripe-react-native/pull/366) fix: open payment sheet from modal ([#315](https://github.com/stripe/stripe-react-native/issues/315); [#290](https://github.com/stripe/stripe-react-native/issues/290))

## 0.1.4 - 2021-06-04 (📌 Expo SDK 42)

## 0.1.3 - 2021-06-04

- [#309](https://github.com/stripe/stripe-react-native/pull/309) feat: add `retrieveSetupIntent` method ([#294](https://github.com/stripe/stripe-react-native/issues/294))
- [#306](https://github.com/stripe/stripe-react-native/pull/306) feat: add `dangerouslyGetFullCardDetails` prop to `CardField` component ([#280](https://github.com/stripe/stripe-react-native/issues/280))
- [#298](https://github.com/stripe/stripe-react-native/pull/298) feat: support SetupIntents in payment sheet ([#293](https://github.com/stripe/stripe-react-native/issues/293))
- [#296](https://github.com/stripe/stripe-react-native/pull/296) chore: support `testID` prop in all UI components ([#268](https://github.com/stripe/stripe-react-native/issues/268))
- [#295](https://github.com/stripe/stripe-react-native/pull/295) feat(ios): return the `paymentMethod` object when `presentApplePay` resolves ([#271](https://github.com/stripe/stripe-react-native/issues/271))
- [#273](https://github.com/stripe/stripe-react-native/pull/273) feat: enrich the response error objects with additional information ([#206](https://github.com/stripe/stripe-react-native/issues/206))
- [#276](https://github.com/stripe/stripe-react-native/pull/276) fix(android): payment sheet not opening when `stripeAccountId` set ([#267](https://github.com/stripe/stripe-react-native/issues/267))
- [#266](https://github.com/stripe/stripe-react-native/pull/266) feat(ios): add `borderRadius` prop to the `ApplePayButton` component ([#258](https://github.com/stripe/stripe-react-native/issues/258))
- [#260](https://github.com/stripe/stripe-react-native/pull/260) feat: add the `StripeContainer` component that allows for dismissal of the keyboard when wrapped around the `CardField` compnent ([#222](https://github.com/stripe/stripe-react-native/issues/222))
- [#255](https://github.com/stripe/stripe-react-native/pull/255) fix(android): crash on `onActivityResult` when Stripe isn't initalized

## 0.1.2 - 2021-05-21

- [#247](https://github.com/stripe/stripe-react-native/pull/247) feat: add `fontFamily` prop to `CardField` component ([#103](https://github.com/stripe/stripe-react-native/issues/103))
- [#245](https://github.com/stripe/stripe-react-native/pull/245) fix: clear card params when `CardField` input is invalidated ([#237](https://github.com/stripe/stripe-react-native/issues/237))
- [#228](https://github.com/stripe/stripe-react-native/pull/228) feat: add ability to show error in Apple Pay sheet within `onShippingContactSelected` handler ([#148](https://github.com/stripe/stripe-react-native/issues/148))
- [#221](https://github.com/stripe/stripe-react-native/pull/221) feat: add legacy `createToken` method for older integrations ([#187](https://github.com/stripe/stripe-react-native/issues/187))
- [#234](https://github.com/stripe/stripe-react-native/pull/234) fix: add missing 3D Secure button props ([#201](https://github.com/stripe/stripe-react-native/issues/201))
- [#226](https://github.com/stripe/stripe-react-native/pull/226) feat: add `autofocus` prop to `CardField` component ([#199](https://github.com/stripe/stripe-react-native/issues/199))

## 0.1.1 - 2021-05-14 (📌 Expo SDK 41)

- [#224](https://github.com/stripe/stripe-react-native/pull/224) chore: upgrade to [`stripe-android` version `16.8.2`](https://github.com/stripe/stripe-android/blob/master/CHANGELOG.md#1682---2021-05-14) ([#212](https://github.com/stripe/stripe-react-native/issues/212))
- [#213](https://github.com/stripe/stripe-react-native/pull/213) fix: expose config-plugin and add blank swift file
- [#217](https://github.com/stripe/stripe-react-native/pull/217) feat: E2E testing CI configuration
- [#216](https://github.com/stripe/stripe-react-native/pull/216) fix: unify cancel handling ([#205](https://github.com/stripe/stripe-react-native/issues/205))
- [#215](https://github.com/stripe/stripe-react-native/pull/215) fix: createPaymentMethod promise reject ([#209](https://github.com/stripe/stripe-react-native/issues/209))
- [#208](https://github.com/stripe/stripe-react-native/pull/208) fix: add `.npmignore` disallow list ([#204](https://github.com/stripe/stripe-react-native/issues/204))
- [#207](https://github.com/stripe/stripe-react-native/pull/207) fix: handle different pjson output ([#200](https://github.com/stripe/stripe-react-native/issues/200))
- [#197](https://github.com/stripe/stripe-react-native/pull/197) fix: update library name in expo plugin

## 0.1.0 - 2021-05-10

- Initial release

Special thanks to: [Arek Kubaczkowski](https://github.com/arekkubaczkowski), [Charlie Cruzan](https://github.com/cruzach), and [Jakub Kłobus](https://github.com/souhe).
