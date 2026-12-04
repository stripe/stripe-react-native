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

`usePaymentSheet` reports `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. `useFlowController` adds `selected` and `confirming`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `enabled: false` is idle during render, and present, update, and confirm reject immediately while disabled. `resetPaymentSheetCustomer(client)` clears the native customer session for that client.

Init rejects an empty `merchantDisplayName` with `merchantDisplayName cannot be empty or null.` It rejects a PaymentIntent client secret in the wrong format with `` `secret` format does not match expected client secret formatting. `` It rejects an intent configuration that sets both `confirmHandler` and `confirmationTokenConfirmHandler`. Those failures throw `FailedError`. The codes stay `Failed`.

`update()` resolves `'succeeded'`, `'canceled'` when a newer update supersedes it, or `'failed'` on an operational init failure. A client-secret update throws `FailedError`, and a destroyed controller throws `FailedError` from `update`.

Embedded Payment Element, Platform Pay, Customer Sheet, Address Sheet, and Checkout still ship from `@stripe/stripe-react-native`.
