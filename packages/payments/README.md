# @stripe/react-native-payments

Payment calls and native payment views for Stripe React Native. `@stripe/stripe-react-native` depends on this package. Apps that import from this package must add it, and `@stripe/react-native-core`, to their own dependencies.

This package is marked private and is not published on the public npm registry.

The platform floor comes from `@stripe/react-native-core`:

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

Create a client with `createStripeClient` from `@stripe/react-native-core`. Mount a root `StripeClientProvider`, or call `installStripeClient`, before APIs that use the installed client. Headless functions and `create…` calls throw `StripeError`. Controller `present` and `confirm` resolve `{ status: 'failed', error }`. Checkout's `paymentElement.present()` throws `StripeError`.

## Expo plugin

The Expo config plugin accepts `merchantIdentifier` and `enableGooglePay`.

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

`merchantIdentifier` is a string or an array of strings. It is added to the iOS `com.apple.developer.in-app-payments` entitlement. `enableGooglePay: true` sets Android metadata `com.google.android.gms.wallet.api.enabled` to `true`. `enableGooglePay: false`, or omitting it, removes that metadata. Run `npx expo prebuild` after adding the plugin.

## Payment Sheet

`createPaymentSheet(client, options)` loads a sheet on the client you pass. Creating a sheet does not install that client. Pass exactly one of `paymentIntentClientSecret`, `setupIntentClientSecret`, and `intent`. `intent` requires `onConfirm`. Set `confirmWith` to `'paymentMethod'` or `'confirmationToken'`; the default is `'paymentMethod'`. `present` resolves `{ status: 'completed' }`, `{ status: 'canceled' }`, or `{ status: 'failed', error }`. `update` is only for a sheet created with `intent`. `applePay.setOrderTracking` takes no argument and returns `{ orderTypeIdentifier, orderIdentifier, webServiceUrl, authenticationToken }`. `resetPaymentSheetCustomer()` takes no client.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createPaymentSheet } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const sheet = await createPaymentSheet(client, {
  paymentIntentClientSecret: 'pi_..._secret_...',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const result = await sheet.present();
await sheet.destroy();
```

`usePaymentSheet({ client?, enabled?, getConfiguration })` owns that controller. After a completed payment, call `reload` before presenting again. If another screen loaded a newer sheet, `present` fails with `The Payment Sheet load was canceled. Load the sheet again.`; call `reload`.

## Flow Controller

`createFlowController(client, options)` uses the same options as Payment Sheet. `present` shows the payment options. `confirm` charges the selected option.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import { createFlowController } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });

const controller = await createFlowController(client, {
  setupIntentClientSecret: 'seti_..._secret_...',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
});

const selected = await controller.present();
if (selected.status === 'selected') {
  await controller.confirm();
}
await controller.destroy();
```

`useFlowController` adds `selected`, `confirming`, `confirm`, and `paymentOption`. Closing the options without choosing resolves `canceled` and keeps the earlier `paymentOption`.

## Embedded Payment Element

`createEmbeddedPaymentElement(client, options)` requires `intent` with `onConfirm`. Render `EmbeddedPaymentElementView` with the controller, or with the result of `useEmbeddedPaymentElement`. On Android the element loads when that view mounts.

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

`confirm` resolves `completed`, `canceled`, or `failed`. If another screen takes this element's place, confirm fails with `This Embedded Payment Element is no longer loaded. Load it again.`; call `reload()`.

## Checkout

Checkout is Preview. Import it from `@stripe/react-native-payments/checkout`. `createCheckout(client, options)` needs `clientSecret` and `returnURL`. On iOS the call runs on the client passed in. On Android, install that client first. Several Checkout controllers may live at once.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { createCheckout } from '@stripe/react-native-payments/checkout';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

const checkout = await createCheckout(client, {
  clientSecret: 'cs_test_...',
  returnURL: 'myapp://stripe-redirect',
  paymentElement: {},
});

await checkout.paymentElement?.present();
const result = await checkout.confirm();
await checkout.destroy();
```

`useCheckout({ client?, enabled?, getConfiguration })` owns that controller. Render `CheckoutPaymentElementView` with `paymentElement`. `confirm` resolves `succeeded` (with `paymentStatus`), `canceled`, or `failed`.

## Customer Sheet

`createCustomerSheet(client, options)` and `useCustomerSheet` manage saved payment methods. Pass `customerId` with `customerEphemeralKeySecret`, or `intentConfiguration` with `clientSecretProvider`. On iOS the sheet runs on the client passed in. On Android, install that client first and keep it installed while you use the sheet.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { createCustomerSheet } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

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

`present` and `retrievePaymentOptionSelection` resolve `selected`, `canceled`, or `failed`. `retrievePaymentOptionSelection()` with nothing saved returns `{ status: 'canceled' }`.

## Platform Pay

`createPlatformPay(client, options)` requires `intent` with `onConfirm`. There is no `confirmWith` and no `update()`. Shipping callbacks live on `applePay`. Coupon callbacks live on `createPlatformPayPaymentMethod`. `PlatformPayButton` takes `platformPay` with `present` from `usePlatformPay`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  PaymentSheet,
  PlatformPay,
  createPlatformPay,
} from '@stripe/react-native-payments';

const client = createStripeClient({
  publishableKey: 'pk_...',
  iosMerchantIdentifier: 'merchant.com.example',
});

const platformPay = await createPlatformPay(client, {
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: PaymentSheet.CaptureMethod.Automatic,
    },
    onConfirm: async () => ({ clientSecret: 'pi_..._secret_...' }),
  },
  applePay: {
    merchantCountryCode: 'US',
    currencyCode: 'USD',
    cartItems: [
      {
        paymentType: PlatformPay.PaymentType.Immediate,
        label: 'Example Ltd.',
        amount: '10.99',
      },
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

`createPlatformPayPaymentMethod(client, params)` presents the wallet and returns `{ paymentMethod, shippingContact? }` without confirming an intent. A cancel throws `CanceledError`.

## Link

Link Controller is Preview. Import `createLinkController`, `useLinkController`, and `LinkAppearance` from `@stripe/react-native-payments`. Create and present run on the client passed in. `confirmSetupIntent` needs that client to be the installed one. One controller is live.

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

`present` resolves `completed`, `canceled`, or `failed`. `confirmSetupIntent` confirms with the payment method from the last completed `present()`.

## Payment Method Messaging

Payment Method Messaging is Preview. `createPaymentMethodMessaging(client, options)` and `usePaymentMethodMessaging` create a controller. Mount `PaymentMethodMessagingElement` with that controller, or with the hook result. Native loads messaging only while the element is mounted. On iOS the element runs on the client passed in. On Android, install that client first. `usePaymentMethodMessaging` has no `configurationKey`. Call `reload` after the amount or currency changes.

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
      country: 'US',
      paymentMethodTypes: ['klarna', 'affirm', 'afterpay_clearpay'],
    }),
  });

  return <PaymentMethodMessagingElement element={messaging} />;
}
```

## Address Sheet

`AddressSheet` takes optional `client`. Without it, the sheet uses the client from `StripeClientProvider`. Without either, it uses the installed client. On iOS the sheet runs on that client. On Android it uses that client's publishable key and ignores `stripeAccountId`. Set `visible` back to `false` in both `onSubmit` and `onError`.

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
      onError={() => {
        setVisible(false);
      }}
    />
  );
}
```

## Card entry

`CardField`, `CardForm`, and `AuBECSDebitForm` take no `client` prop. Install a client before you mount `CardField` or `CardForm`: on Android the app crashes if no client was ever installed. Card details stay in the native view unless `dangerouslyGetFullCardDetails` is set. After the field is complete, call `createPaymentMethod` or `confirmPayment` with `paymentMethodType: 'Card'`. `AuBECSDebitForm` makes no network request.

```tsx
import { CardField } from '@stripe/react-native-payments';

function CardEntry() {
  return (
    <CardField
      postalCodeEnabled={false}
      onCardChange={(card) => {
        const complete = card.complete;
      }}
      style={{ height: 50 }}
    />
  );
}
```

## Headless calls

`confirmPayment`, `confirmSetupIntent`, `handleNextAction`, `handleNextActionForSetup`, `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` take a `StripeClient` first. `retrievePaymentIntent`, `retrieveSetupIntent`, `createPaymentMethod`, and `createTokenForCVCUpdate` run on the client passed in. On Android, the confirm and next-action calls also run on the client passed in. On iOS those four calls use the installed client; a different client fails with `stripeErrorCode: 'client_mismatch'`. Matching hooks use `{ client }` or `StripeClientProvider`.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { confirmPayment } from '@stripe/react-native-payments';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

// After CardField or CardForm is complete:
const paymentIntent = await confirmPayment(client, 'pi_..._secret_...', {
  paymentMethodType: 'Card',
});
```

## Multiple clients

Most payments APIs take a `StripeClient` and run on that client. Creating a controller does not install the client. A few calls need that client to be the installed one: on iOS, headless confirm and next-action, and Link `confirmSetupIntent`; on Android, Checkout, Customer Sheet, and Payment Method Messaging. `CardField` and `CardForm` use the installed client. [Which client each API uses](../../docs/migration-1.0.md#which-client-each-api-uses) lists each call.

Only one Payment Sheet, Flow Controller, Customer Sheet, or Embedded Payment Element can be live at a time.

## Preview

These APIs are Preview and may change:

- Checkout: every export from `@stripe/react-native-payments/checkout`
- Link Controller: `createLinkController`, `useLinkController`, and `LinkAppearance`
- Payment Method Messaging: `createPaymentMethodMessaging`, `usePaymentMethodMessaging`, and `PaymentMethodMessagingElement`
- Customer Sheet: `allowsRemovalOfLastSavedPaymentMethod`
- Payment Sheet, Flow Controller, and Embedded Payment Element: `cardFundingFiltering`, `allowsRemovalOfLastSavedPaymentMethod`, and `intent.mode.paymentMethodOptions.setupFutureUsageValues`
