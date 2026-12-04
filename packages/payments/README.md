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

Payment Sheet, Flow Controller, Embedded Payment Element, Platform Pay, Customer Sheet, Address Sheet, and Checkout still ship from `@stripe/stripe-react-native`.
