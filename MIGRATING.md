# Migration Guide

## Platform floor

Android `minSdkVersion` 24, iOS 15.0, and the React Native new architecture are required. This SDK depends on `stripe-android` 24.3.0. Android `compileSdkVersion` must be 37 or higher. [Migrating to 1.0](docs/migration-1.0.md) restates those floors and the settings to update.

Update your app's `android/build.gradle`:

```groovy
android {
    compileSdkVersion 37

    defaultConfig {
        minSdkVersion 24
    }
}
```

## Migrating from versions < 0.86.0
SDK v0.86.0 introduces breaking changes organized into two categories:

### React Native 0.87 minimum

React Native 0.87 or later is required. Upgrade your app's React Native version before updating this SDK, or continue using an older SDK release if you cannot upgrade yet. For Expo apps, this means using Expo SDK 58 or later.

### `IntentConfiguration.mode` requires an explicit `type` and `captureMethod`

`IntentConfiguration.mode` is now decided by its `type` value: 
- `'payment'` selects `PaymentMode`.
- `'setup'` selects `SetupMode`. 

Previously, `PaymentMode` was used when `amount` was present and `SetupMode` otherwise.

`PaymentMode.captureMethod` is also now required. `captureMethod` should match the value your server uses when creating the PaymentIntent: `Automatic`, `AutomaticAsync`, or `Manual` (see [documentation](https://docs.stripe.com/api/payment_intents/object?api-version=2024-06-20#payment_intent_object-capture_method)).

```diff
 intentConfiguration: {
   mode: {
+    type: 'payment',
+    captureMethod: CaptureMethod.Automatic,
     amount: 1099,
     currencyCode: 'USD',
   },
   confirmHandler,
 }
```

For a SetupIntent, add `type: 'setup'`:

```diff
 mode: {
+  type: 'setup',
   setupFutureUsage: 'OffSession',
 }
```

### `AddressSheet` no longer accepts `googlePlacesApiKey`

`AddressSheet.googlePlacesApiKey` has been removed. Address autocomplete will continue to work without needing to provide your own Google Places API key; there is no replacement parameter.

```diff
 <AddressSheet
   visible={visible}
-  googlePlacesApiKey="YOUR_KEY"
   onSubmit={onSubmit}
   onError={onError}
 />
```

### Support for `allowedPaymentMethodTypes` & `excludedPaymentMethodTypes` in `IntentConfiguration`
`IntentConfiguration` now supports `allowedPaymentMethodTypes` and `excludedPaymentMethodTypes`. Set the payment method type properties on `IntentConfiguration` to match the parameters your server uses to create the PaymentIntent or SetupIntent: `paymentMethodTypes` for `payment_method_types`, `allowedPaymentMethodTypes` for `allowed_payment_method_types`, and `excludedPaymentMethodTypes` for `excluded_payment_method_types`.

## Migrating from versions < 0.78.0
SDK v0.78.0 introduces breaking changes organized into two categories:

### React Native 0.75 minimum

React Native 0.75 or later is required. Upgrade your app's React Native version before updating this SDK, or continue using an older SDK release if you cannot upgrade yet.

### iOS Swift Package Manager dependency resolution and dynamic linking

The Stripe React Native SDK resolves its [Stripe iOS SDK](https://github.com/stripe/stripe-ios) dependency through Swift Package Manager. The Stripe iOS SDK no longer supports CocoaPods resolution. This requires building your app with dynamic linking. For non-Expo apps, add to your Podfile:

```ruby
use_frameworks! :linkage => :dynamic
```

For Expo apps, set `"useFrameworks": "dynamic"` via the [expo-build-properties](https://docs.expo.dev/versions/latest/sdk/build-properties/) plugin.
If you are using precompiled modules with Expo, you must use Expo 58.0.19 or later, otherwise Expo will revert your build to static linking.

Remove `$StripeDisableSPM = true` from your Podfile or `disableSPM` from your Expo app config if you previously opted out of SPM resolution. These options now cause an error.

See [Stripe iOS SDK resolution](https://github.com/stripe/stripe-react-native#ios-dependency-resolution) in the README for details and troubleshooting.

### Android SDK 36 requirement (stripe-android 23.x)

SDK v0.78.0 depended on `stripe-android 23.x`, which required:

- `compileSdkVersion` 36
- `targetSdkVersion` 36
- `minSdkVersion` 23

Update your app's `android/build.gradle` for that release:

```groovy
android {
    compileSdkVersion 36

    defaultConfig {
        minSdkVersion 23
        targetSdkVersion 36
    }
}
```

If you cannot upgrade to Android SDK 36, pin to an older `@stripe/stripe-react-native` version that uses `stripe-android` 22.x or earlier.

This is an Android-specific build requirement and does not affect iOS. Current releases require the [platform floor](#platform-floor) above.

## Migrating from versions < 0.29.0

The legacy Apple Pay and Google Pay APIs (`useApplePay`, `useGooglePay`, `presentApplePay`, `confirmApplePayPayment`, `initGooglePay`, `presentGooglePay`, `createGooglePayPaymentMethod`, `<ApplePayButton />`, `<GooglePayButton />`) were removed in v0.29.0.

Use the Platform Pay API instead:

### `isApplePaySupported` / `isGooglePaySupported`

Replaced by `isPlatformPaySupported`:

```diff
- isGooglePaySupported(myParams);
+ isPlatformPaySupported({googlePay: myParams});
```

### `presentApplePay`, `confirmApplePayPayment`, `initGooglePay`, `presentGooglePay`, `createGooglePayPaymentMethod`

Replaced by:

- `confirmPlatformPaySetupIntent` — to confirm a setup intent
- `confirmPlatformPayPayment` — to confirm a payment intent
- `createPlatformPayPaymentMethod` — to create a payment method
- `createPlatformPayToken` — if migrating from Tipsi Stripe and using the legacy Tokens API

### `updateApplePaySummaryItems`

Replaced by `updatePlatformPaySheet`, which accepts an object with the `applePay` key containing `summaryItems`, `shippingMethods`, and `errors`.

### `useGooglePay` / `useApplePay`

Replaced by the `usePlatformPay` hook. Callbacks previously passed to `useApplePay` are now set via props on `<PlatformPayButton />`.

### `<GooglePayButton />` / `<ApplePayButton />`

Replaced by `<PlatformPayButton />`.

## Migrating from versions < 0.8.0

v0.8.0 changed parameters for `createPaymentMethod`, `confirmPayment`, `confirmSetupIntent`, `collectBankAccountForPayment`, and `collectBankAccountForSetup`.

### 1. Renamed `type` to `paymentMethodType`

Affects the first argument to `createPaymentMethod`, and the second argument to `confirmPayment`, `confirmSetupIntent`, `collectBankAccountForPayment`, and `collectBankAccountForSetup`.

### 2. Moved payment method data under `paymentMethodData`

All payment-method-specific fields now go under a nested `paymentMethodData` key:

```diff
- {
-   type: 'Card',
-   token: myToken,
-   billingDetails: myBillingDetails,
- }
+ {
+   paymentMethodType: 'Card',
+   paymentMethodData: {
+     token: myToken,
+     billingDetails: myBillingDetails,
+   },
+ }
```

This pattern applies to all payment method types (Ideal, SepaDebit, Bancontact, Klarna, etc.).

### 3. Moved `setupFutureUsage` to the `options` argument

`setupFutureUsage` is now passed as the third argument to `confirmPayment` and `confirmSetupIntent`, instead of the second.

### 4. Renamed `type` to `paymentMethodType` on result types

Affects `PaymentMethod.Result`, `PaymentIntent.Result`, and `SetupIntent.Result`.
