# @stripe/react-native-payments

Headless payment calls for Stripe React Native. There is no separate wallets package.

This package depends on `@stripe/react-native-core` and uses that package's platform floor. It does not define a second floor.

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

This package re-exports `IOS_DEPLOYMENT_TARGET`, `ANDROID_MIN_SDK`, and `rejectDisabledNewArchitecture` from `@stripe/react-native-core`.

```tsx
import {
  ANDROID_MIN_SDK,
  IOS_DEPLOYMENT_TARGET,
  rejectDisabledNewArchitecture,
} from '@stripe/react-native-payments';
```

`rejectDisabledNewArchitecture(false)` throws. The message names `newArchEnabled=true` and `RCT_NEW_ARCH_ENABLED=1`. `rejectDisabledNewArchitecture(true)` returns without throwing.

Headless calls take a `StripeClient` and throw `StripeError`. They return the PaymentIntent, SetupIntent, PaymentMethod, or CVC token id.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { confirmPayment, createPaymentMethod } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const paymentMethod = await createPaymentMethod(client, {
  paymentMethodType: 'Card',
});

const paymentIntent = await confirmPayment(client, clientSecret, {
  paymentMethodType: 'Card',
});
```

`confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, and `createTokenForCVCUpdate` use the same client argument. `createTokenForCVCUpdate` resolves to the token id. `retrievePaymentIntent` and `retrieveSetupIntent` are functions only. The other calls have a matching hook. The hook uses `StripeClientProvider`, or `{ client }` when you pass one, and returns `status` (`idle`, `loading`, or `error`) and `error`.

`createToken` is not part of this package. Use `createPaymentMethod`.

Payment Sheet and Flow Controller take a `StripeClient` and throw `StripeError`. They do not return `{ error }`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  createFlowController,
  createPaymentSheet,
  usePaymentSheet,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createPaymentSheet(client, {
  paymentIntentClientSecret: 'pi_..._secret_...',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await sheet.present();
await sheet.destroy();

const controller = await createFlowController(client, {
  setupIntentClientSecret: 'seti_..._secret_...',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

await controller.present();
await controller.confirm();
```

`usePaymentSheet` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. `useFlowController` adds `selected` and `confirming`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and present, update, and confirm reject immediately while disabled. `resetPaymentSheetCustomer(client)` clears the native customer session for that client. Payment Sheet stays intent-driven. Do not pass a Checkout handle.

Init rejects an empty `merchantDisplayName` with `merchantDisplayName cannot be empty or null.` It rejects a PaymentIntent client secret in the wrong format with `` `secret` format does not match expected client secret formatting. `` It rejects an intent configuration that sets both `confirmHandler` and `confirmationTokenConfirmHandler`. Those failures throw `FailedError`. The codes stay `Failed`.

`update()` resolves `'succeeded'`, `'canceled'` when a newer update supersedes it, or `'failed'` on an operational init failure. A client-secret update throws `FailedError`, and a destroyed controller throws `FailedError` from `update`.

Embedded Payment Element takes a `StripeClient` and throws `StripeError`. It requires `intent`. It does not take a Checkout handle.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  EmbeddedPaymentElementView,
  createEmbeddedPaymentElement,
  useEmbeddedPaymentElement,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const element = await createEmbeddedPaymentElement(client, {
  intent: {
    mode: { amount: 1099, currencyCode: 'USD' },
    onConfirm: async () => ({ clientSecret: 'pi_..._secret_...' }),
  },
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await element.confirm();
await element.update({ mode: { amount: 2099, currencyCode: 'USD' } });
await element.destroy();
```

`useEmbeddedPaymentElement` reports `status` of `idle`, `loading`, `ready`, `confirming`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and confirm, update, clear, and reload reject immediately while disabled. Render `EmbeddedPaymentElementView` with the hook result, or with the controller from `createEmbeddedPaymentElement`.

```tsx
const element = useEmbeddedPaymentElement({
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

`createEmbeddedPaymentElement` rejects an empty `merchantDisplayName` with `merchantDisplayName cannot be empty or null.` It rejects a missing `intent`. It rejects an intent configuration that sets both `confirmHandler` and `confirmationTokenConfirmHandler`. Those failures throw `FailedError`. The codes stay `Failed`. `useEmbeddedPaymentElement` stores that error and sets `status` to `error`.

`confirm` resolves an `EmbeddedPaymentElementResult`: `completed`, `canceled`, or `failed`. `update()` resolves `'succeeded'`, `'canceled'` when a newer update supersedes it, or `'failed'` on an operational failure. A destroyed controller throws `FailedError` from `update`, `confirm`, and `clear`.

`customPaymentMethodResultCallback` resolves code `Failed` and `Internal error: no custom payment method callback` on iOS and Android when nothing is waiting.

Platform Pay takes a `StripeClient` and throws `StripeError`. It does not return `{ error }`. `createPlatformPayToken` is not on this package.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  PlatformPayButton,
  createPlatformPay,
  createPlatformPayPaymentMethod,
  usePlatformPay,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const platformPay = await createPlatformPay(client, {
  intent: {
    mode: { amount: 1099, currencyCode: 'USD' },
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
    merchantName: 'Example Ltd.',
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
});

const supported = await platformPay.isSupported();
const result = await platformPay.present();
await platformPay.destroy();
```

`usePlatformPay` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`, and `supported`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and present, update, dismiss, openSetup, and reload reject immediately while disabled.

`createPlatformPay` accepts one of `intent`, `paymentIntentClientSecret`, or `setupIntentClientSecret`. An intent uses `onConfirm` or `confirmHandler`. After the wallet authorizes, that callback receives the PaymentMethod and returns the client secret. The client secret confirms that PaymentMethod. A PaymentIntent client secret or a SetupIntent client secret confirms in the wallet sheet. Pass `testEnv` and `existingPaymentMethodRequired` on `googlePay` when creating the controller, then call `isSupported()` with no arguments.

`present` resolves a `PlatformPayResult`: `completed`, `canceled`, or `failed`. iOS present requires `applePay`. Android present requires `googlePay`. `update()` accepts only cart items and shipping methods. `update`, `dismiss`, and `openSetup` change the open Apple Pay sheet on iOS. On Android they do nothing. A destroyed controller throws `FailedError` with `This Platform Pay has been destroyed.`

`PlatformPayButton` takes a `platformPay` prop with `present` from `usePlatformPay`, optional `type` (`PlatformPayButtonType`) and `appearance` (`PlatformPayButtonAppearance`), and reports `onComplete` on press.

`createPlatformPayPaymentMethod(client, params)` returns `{ paymentMethod, shippingContact? }`. It throws `StripeError`. A shopper cancel throws `CanceledError`. `useCreatePlatformPayPaymentMethod` reports `status` of `idle`, `loading`, or `error`.

Customer Sheet takes a `StripeClient` and throws `StripeError`. It does not return `{ error }`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  createCustomerSheet,
  useCustomerSheet,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createCustomerSheet(client, {
  customerId: 'cus_...',
  customerEphemeralKeySecret: 'ek_...',
  setupIntentClientSecret: 'seti_..._secret_...',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await sheet.present();
await sheet.destroy();
```

Pass `intentConfiguration` and `clientSecretProvider` for a Customer Session. Do not pass those together with `customerId` and `customerEphemeralKeySecret`.

`useCustomerSheet` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and present, retrieve, and reload reject immediately while disabled. `reload()` runs `getConfiguration` again and replaces the native sheet.

`present` and `retrievePaymentOptionSelection` resolve a `CustomerSheetResult`: `selected`, `canceled`, or `failed`. `failed` carries a `StripeError`. `present` accepts `timeout`, and on iOS `iosPresentationStyle` and `iosAnimationStyle`. There is no `CustomerSheet.initialize`, no `CustomerSheet.Component`, and no Customer Sheet `resetCustomer`. `resetPaymentSheetCustomer(client)` remains the client-wide Payment Sheet call.

`allowsRemovalOfLastSavedPaymentMethod` is in preview and may be removed.

`customerAdapterFetchPaymentMethodsCallback` resolves code `Failed` and `Internal error: no customer adapter fetch payment methods callback` on iOS and Android when nothing is waiting.

Address Sheet takes a `StripeClient` and throws `StripeError`. It does not return `{ error }`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  createAddressSheet,
  useAddressSheet,
} from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createAddressSheet(client, {
  sheetTitle: 'Shipping address',
  primaryButtonTitle: 'Use this address',
  defaultValues: { name: 'Jane Doe', address: { country: 'US' } },
  additionalFields: { phoneNumber: 'optional' },
  allowedCountries: ['US', 'GB'],
});

const result = await sheet.present();
await sheet.destroy();
```

`useAddressSheet` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and present and reload reject immediately while disabled. `reload()` runs `getConfiguration` again and replaces the native sheet. The hook destroys the native sheet on unmount and on reload.

`present` resolves an `AddressSheetResult`: `completed`, `canceled`, or `failed`. `completed` carries the collected address. `failed` carries a `StripeError`. Cancel is `canceled`, not an error. `present` resolves when the sheet is dismissed. There is no Address Sheet component and no `visible` prop.

`createAddressSheet` validates and stores the configuration without a native call; a configuration error (for example a bad `appearance`) surfaces on `present()` as `{ status: 'failed' }` rather than a throw from `createAddressSheet`. `present` accepts `defaultValues`, and on iOS `iosPresentationStyle` and `iosAnimationStyle`. Those iOS options are ignored on Android. `defaultValues` passed to `present` overrides the prefill for that presentation. Each call uses the controller's own `StripeClient`: on Android that is the publishable key only (no `stripeAccountId`); on iOS the call's `publishableKey`/`stripeAccountId` set `configuration.apiClient`, falling back to `STPAPIClient.shared` only when the process has no client installed.

Checkout is in preview and may be removed. Import it from `@stripe/react-native-payments/checkout`. `createCheckout`, `useCheckout`, `CheckoutPaymentElement`, `CheckoutPaymentElementView`, and `CheckoutCurrencySelectorElementView` are in preview and may be removed.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  CheckoutPaymentElementView,
  createCheckout,
  useCheckout,
} from '@stripe/react-native-payments/checkout';

const client = createStripeClient({ publishableKey: 'pk_...' });

const checkout = await createCheckout(client, {
  clientSecret: 'cs_test_...',
  returnURL: 'myapp://stripe-redirect',
  paymentElement: {},
  currencySelectorElement: {},
});

await checkout.paymentElement.present();
const result = await checkout.confirm();
await checkout.destroy();
```

`useCheckout` reports `status` of `idle`, `loading`, `ready`, `updating`, `confirming`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs on mount when `enabled` is not `false`, and again on `reload()`. `enabled: false` is idle during render, and the controller methods reject immediately while disabled. Status is `confirming` while `confirm()` runs.

`checkout.paymentElement` is the only `CheckoutPaymentElement`. It is the same instance for the life of the controller. Render it with `CheckoutPaymentElementView` and the `element` prop. `paymentElement.present()` shows it as a sheet.

`confirm` resolves a `CheckoutResult`: `succeeded` (with `paymentStatus` of `paid`, `unpaid`, or `noPaymentRequired`), `canceled`, or `failed`. `failed` carries a `StripeError`. These calls throw `StripeError`. They do not return `{ error }`.

Configure the currency selector with `currencySelectorElement` on create. Read `checkout.currencySelectorElement` and render `CheckoutCurrencySelectorElementView`. There is no client `adaptivePricing` flag. The currency selector is in preview and may be removed.

`runServerUpdate` keeps the native Checkout timeout. On Android that timeout is 20 seconds.

There is no `updateBillingAddress`. Shipping Address Element is not part of this checkout. Do not pass a checkout handle to `createPaymentSheet` or `createEmbeddedPaymentElement`.

Link Controller is in preview and may be removed. Import it from `@stripe/react-native-payments/link`. `createLinkController`, `useLinkController`, and `LinkAppearance` are in preview and may be removed.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  createLinkController,
  useLinkController,
} from '@stripe/react-native-payments/link';

const client = createStripeClient({ publishableKey: 'pk_...' });

const link = await createLinkController(client, {
  merchantDisplayName: 'Example Ltd.',
  email: 'jenny@example.com',
});

const presented = await link.present();
const confirmed = await link.confirmSetupIntent('seti_..._secret_...');
await link.destroy();
```

`useLinkController` reports `status` of `idle`, `loading`, `ready`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs on mount. The hook creates the controller when it mounts and destroys that controller when it unmounts.

`present` resolves `{ status: 'completed', paymentMethod, paymentMethodPreview? }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `confirmSetupIntent` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `failed` carries a `StripeError`. `confirmSetupIntent` confirms with the payment method from the last completed `present()`. These create calls throw `StripeError`. They do not return `{ error }`.

A missing `merchantDisplayName` throws `FailedError` with `merchantDisplayName is required.` One controller is live. Creating another destroys the previous. `present` and `confirmSetupIntent` on a destroyed controller resolve `{ status: 'failed', error }`.

`initLinkController`, `presentLinkController`, `confirmLinkControllerSetupIntent`, and the `loading` flag are not part of this package.

Card entry views are `CardField`, `CardForm`, and `AuBECSDebitForm`. They collect card or BECS details for `createPaymentMethod` and `confirmPayment`. They have no `create`, `present`, or `getConfiguration`. `StripeContainer` is not part of this package.

```tsx
import { useRef } from 'react';
import { Button, ScrollView } from 'react-native';
import { CardField, CardForm } from '@stripe/react-native-payments';
import type { CardFieldInput, CardFormView } from '@stripe/react-native-payments';

const cardField = useRef<CardFieldInput.Methods>(null);
const cardForm = useRef<CardFormView.Methods>(null);

<ScrollView keyboardShouldPersistTaps="handled">
  <CardField
    ref={cardField}
    postalCodeEnabled={false}
    onCardChange={(card) => {
      setCardComplete(card.complete);
    }}
    style={{ height: 50 }}
  />
  <CardForm
    ref={cardForm}
    androidPlaceholders={{ number: 'Card number' }}
    androidDefaultValues={{ countryCode: 'US' }}
    onFormComplete={(card) => {
      setFormComplete(card.complete);
    }}
    style={{ height: 260 }}
  />
  <Button title="Dismiss" onPress={() => cardField.current?.blur()} />
</ScrollView>
```

`CardField` ref methods are `focus`, `blur`, and `clear`. `CardForm` ref methods are `focus`, `blur`, and `clear` on iOS and Android. On Android, `clear()` sets the country back to `androidDefaultValues.countryCode` when that default is set. iOS has no country field on `CardForm`, and `clear()` rebuilds the native form. `androidPlaceholders` and `androidDefaultValues` apply on Android. iOS ignores them. `placeholders` and `defaultValues` are not props. `CardForm` has no `postalCodeEnabled`. `AuBECSDebitForm` has no ref methods. `dangerouslyGetFullCardDetails` defaults to false. `onCardChange`, `onFormComplete`, and `onComplete` keep their names.

`AuBECSDebitForm` takes `companyName` and `onComplete`.

Payment method messaging is `createPaymentMethodMessaging`, `usePaymentMethodMessaging`, and `PaymentMethodMessagingElement`. These exports are in preview and may be removed. The view takes `element` and `appearance`. It does not take `configuration` or `onStateChange`. The height follows the native content. `PaymentMethodMessagingElementView` configures on iOS with the client you pass. On Android, `PaymentMethodMessagingElementView` fails with `stripeErrorCode: 'client_mismatch'` when its client differs from the process client, including after `PaymentConfiguration` drift. `createPaymentMethodMessaging` does not call `installStripeClient`. Pass `{ client }`, or mount `StripeClientProvider`.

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

<PaymentMethodMessagingElement
  element={messaging}
  appearance={{
    style: PaymentMethodMessagingElementStyle.Automatic,
    textColor: '#111111',
  }}
/>
```

`usePaymentMethodMessaging` reports `status` of `idle`, `loading`, `loaded`, `no_content`, or `error`. `idle` means `enabled` is false. `error` is set when `status` is `error`. `reload()` runs `getConfiguration` again. The hook destroys the native handle on unmount and on reload. Pass `{ client }`, or mount `StripeClientProvider`.

Options are `amount`, `currency`, and optional `locale`, `country`, and `paymentMethodTypes`. A non-integer `amount` fails configuration. Unknown `paymentMethodTypes` entries are dropped, and that drop is logged in development. The default style is `automatic`.

iOS and Android both require `amount` and `currency`, reject a non-integer, NaN, or infinite `amount` with `amount must be an integer`, and drop unknown `paymentMethodTypes` in development. iOS also rejects an `amount` outside the signed 64-bit integer range with that message. Android reads `amount` as a double and stores a long, and it does not reject a finite integral value above that range.

## Native module

This package publishes `stripe-react-native-payments.podspec`, the Android library under `android/`, and the iOS sources under `ios/`. `npm install @stripe/react-native-payments` followed by `pod install` links that native module. The TurboModule name is `StripePayments`.

The Expo config plugin accepts `merchantIdentifier` and `enableGooglePay`. It does not change the iOS deployment target chosen by the Expo SDK.

```json
{
  "plugins": [
    [
      "@stripe/react-native-payments",
      {
        "merchantIdentifier": "merchant.com.example",
        "enableGooglePay": true
      }
    ]
  ]
}
```

`merchantIdentifier` is a string or an array of strings. `enableGooglePay: true` sets `com.google.android.gms.wallet.api.enabled` to `true`. `false` removes that metadata. Run `npx expo prebuild` after adding the plugin.
