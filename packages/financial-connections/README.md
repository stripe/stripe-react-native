# @stripe/react-native-financial-connections

Bank account linking and ACH collection for Stripe React Native.

This package depends on `@stripe/react-native-core` and uses that package's platform floor. It does not depend on `@stripe/react-native-payments`, and it does not confirm or retrieve PaymentIntents or SetupIntents. Every export is in preview and may be removed.

Payment Sheet collects a US bank account with the native Financial Connections flow only when the full SDK is linked. `@stripe/stripe-react-native` does not link that SDK, so an app that installs only the umbrella package gets the Lite flow. Installing `@stripe/react-native-financial-connections` is what keeps the native bank-linking flow.

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

This package ships a placeholder Expo config plugin. It returns the app config unchanged, so listing it in `plugins` is optional. It does not change the iOS deployment target chosen by the Expo SDK.

Headless calls take a `StripeClient` and throw `StripeError`. They do not return `{ error }`.

```tsx
import { createStripeClient } from '@stripe/react-native-core';
import {
  collectBankAccountForPayment,
  collectFinancialConnectionsAccounts,
} from '@stripe/react-native-financial-connections';

const client = createStripeClient({ publishableKey: 'pk_...' });

const { session } = await collectFinancialConnectionsAccounts(client, clientSecret);

const paymentIntent = await collectBankAccountForPayment(client, clientSecret, {
  paymentMethodType: 'USBankAccount',
  paymentMethodData: { billingDetails: { name: 'Jane Doe' } },
});
```

`collectFinancialConnectionsAccounts` resolves `{ session }`. `collectBankAccountToken` resolves `{ session, token }`; `token` is `null` when the iOS SDK completes the session without a bank account token. `collectBankAccountForPayment` and `verifyMicrodepositsForPayment` resolve the PaymentIntent. `collectBankAccountForSetup` and `verifyMicrodepositsForSetup` resolve the SetupIntent.

`useFinancialConnectionsAccountsSheet`, `useFinancialConnectionsTokenSheet`, `useCollectBankAccountForPayment`, and `useCollectBankAccountForSetup` report `status` of `idle`, `loading`, `ready`, `presenting`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `present()` resolves the session, token, or intent and throws `StripeError` on cancel or failure. A completed `present()` consumes the configuration: `status` becomes `idle` and `present()` throws until you call `reload()` to load a new configuration. After a cancel or failure, `status` returns to `ready` and the same configuration can be presented again.

`setFinancialConnectionsForceNativeFlow` is an iOS-only example/test helper. On Android it resolves without doing anything.

`useFinancialConnectionsSheet` is not part of this package.
