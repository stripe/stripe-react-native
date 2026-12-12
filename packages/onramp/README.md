# @stripe/react-native-onramp

> **Preview.** Every export of this package is in preview and may change in a minor release. The native Crypto Onramp SDKs are not generally available yet: iOS exposes them through `_spi(CryptoOnrampAlpha)` and Android marks them `@ExperimentalCryptoOnramp`. The label comes off when both native SDKs drop those markings.

[Stripe Crypto Onramp](https://docs.stripe.com/crypto/onramp) for React Native: Link authentication, KYC and compliance identifiers, wallet registration, payment method collection, crypto payment tokens, and onramp session checkout.

This package depends on `@stripe/react-native-core` and `@stripe/react-native-payments`, and uses the platform floor core owns: iOS 15.0, Android `minSdkVersion` 24, and the React Native new architecture. `LinkAppearance`, `ApplePayBaseParams`, and `ApplePayPaymentMethodParams` come from `@stripe/react-native-payments`. The `OnrampSdk` native module lives in `@stripe/react-native-onramp` (`stripe-react-native-onramp`, which links StripeCryptoOnramp).

Failures throw `StripeError` from `@stripe/react-native-core`. Functions do not return `{ error }`.

## Linking

Install the package and rebuild the app. It autolinks like any other React Native package: autolinking registers `StripeOnrampPackage`, and codegen emits `rnstripeonramp`. `pod 'stripe-react-native/Onramp'` and `StripeSdk_includeOnramp` are gone: the pod line fails `pod install`, and the Gradle flag is ignored.

StripeCryptoOnramp captures identity documents with the camera, so iOS needs `NSCameraUsageDescription`. Without it, iOS terminates the app when the camera opens. Expo: add `@stripe/react-native-onramp` to `plugins`. The plugin sets the key only if the app has not, and takes `cameraPermission` to set the string. It does not change linking. Bare apps: add the key to `Info.plist`. Android needs nothing.

```json
{
  "expo": {
    "plugins": [
      [
        "@stripe/react-native-onramp",
        { "cameraPermission": "We use the camera to verify your identity." }
      ]
    ]
  }
}
```

## Session

`createOnramp(client, options)` configures the native coordinator and resolves an `OnrampSession`. Pass the session to every other function. Only one session is active at a time: creating a session destroys the previous one, and calls on a destroyed session throw. A `performCheckout` running on a session that ends, through `createOnramp`, `destroy()`, provider unmount, or `logOut`, rejects with 'This Onramp session has been destroyed.' unless native already finished with the checkout client secret. `destroy()` and provider unmount end the JS session only. The native coordinator stays until the next `createOnramp` or `logOut`. On Android, a JS reload also ends it. On iOS, it stays across a JS reload until the app restarts; the reload only fails a checkout that is waiting for its client secret.

```tsx
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import {
  attachKycInfo,
  createOnramp,
  withLinkAuthRetry,
} from '@stripe/react-native-onramp';

const client = createStripeClient({ publishableKey: 'pk_...' });
await installStripeClient(client);

const onramp = await createOnramp(client, {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' },
  getAuthIntentId: async () => {
    const res = await fetch('/link-auth-intent', { method: 'POST' });
    const { authIntentId } = await res.json();
    return authIntentId;
  },
});

await withLinkAuthRetry(onramp, () =>
  attachKycInfo(onramp, { firstName: 'Jane', lastName: 'Doe' })
);
await onramp.destroy();
```

`appearance` is a `LinkAppearance` from `@stripe/react-native-payments`. `linkCardBrandAcceptance` and `googlePayCardBrandAcceptance` filter card brands client-side; omit either one and native accepts every supported brand. `googlePay` configures Google Pay on Android. `samsungPay` configures Samsung Pay on Android; the app must include Samsung Pay SDK 2.22.00 itself.

`createOnramp` does not call `installStripeClient`. `configureOnramp` only accepts the installed process client on iOS and Android, so install that client first. The same client has to be the one you pass, or `createOnramp` fails with `stripeErrorCode: 'client_mismatch'`. On Android, configure also fails with `client_mismatch` when the installed client has a `stripeAccountId`.

In React, mount `StripeOnrampProvider` inside a root `StripeClientProvider`, or pass that provider's client. The provider creates the session from `getConfiguration` (options, or a function that resolves them) and destroys it on unmount. `getAuthIntentId` on the provider takes precedence over the one in the configuration. `StripeOnrampProvider` fails with the same `client_mismatch` error from `createOnramp` when its `client` prop, or a nested `StripeClientProvider` client, differs from the installed process client. Because `createOnramp` destroys the previous session before it configures, the provider ends any active Onramp session first, including one created elsewhere and a checkout in progress, and then fails. The provider does not install its client. After the root `StripeClientProvider` switches to another client, a provider that follows it can configure before the new client is installed and stay in `error` with `client_mismatch`. When that happens, call `reload()` from `useOnramp`.

`logOut` destroys the session after the native logout. On iOS and Android, Onramp is no longer configured: `useOnramp` is not `ready`, `can*` is false, and a later call throws. Call `createOnramp` again to continue. On Android, `logOut` after another client was installed fails with `client_mismatch`, does not log out natively, and still destroys the session.

`useOnramp()` reads the provider session. `status` is `loading`, `ready`, `error`, or `destroyed`. It starts at `loading`. `destroy()` moves it to `destroyed` from any status: while loading it cancels the creation, and calls waiting on the session reject. `reload()` moves it back to `loading`. A call waiting on the session when the `client` changes or `reload()` runs waits for the new session instead of rejecting. Unmounting the provider rejects waiting calls and settles any pending `reload()`. When `status` is `ready`, pass the result to any function as the session.

```tsx
import { StripeClientProvider } from '@stripe/react-native-core';
import {
  StripeOnrampProvider,
  useAttachKycInfo,
  useAuthorizeLink,
  useCheckout,
  useCollectPaymentMethod,
  useHasLinkAccount,
  useOnramp,
} from '@stripe/react-native-onramp';

function App() {
  return (
    <StripeClientProvider client={client}>
      <StripeOnrampProvider
        getConfiguration={{
          merchantDisplayName: 'Example, Inc.',
          appearance: { style: 'AUTOMATIC' },
        }}
        getAuthIntentId={mintLinkAuthIntent}
      >
        <BuyCrypto />
      </StripeOnrampProvider>
    </StripeClientProvider>
  );
}

function BuyCrypto() {
  const onramp = useOnramp();
  const link = useHasLinkAccount({ email: 'jane@example.com' });
  const auth = useAuthorizeLink();
  const kyc = useAttachKycInfo({ getKycInfo: async () => kycInfo });
  const payment = useCollectPaymentMethod({ paymentMethod: 'Card' });
  const checkout = useCheckout({
    getSessionId: async () =>
      createSessionOnServer(await payment.createCryptoPaymentToken()),
    getCheckoutClientSecret: (sessionId) => fetchCheckoutSecret(sessionId),
  });
  // Gate buttons with auth.canAuthorize, kyc.canSubmit, payment.canCollect,
  // and checkout.canPresent.
}
```

## Hooks

Every hook reads the provider session, or `{ onramp }` when you pass a session or a `useOnramp` result.

| Kind | Hooks | `status` |
| --- | --- | --- |
| Probe | `useHasLinkAccount`, `useRetrieveMissingIdentifiers`, `useIsSamsungPaySupported`, `useCryptoTokenDisplayData` | `idle`, `loading`, `ready`, `error` |
| Action | every other `use*` hook | `idle`, `pending`, `completed`, `error` |

Probe hooks load once the session is ready. `ready` means the result field is set. `useHasLinkAccount` looks the email up again whenever `email` changes, so pass a settled value (for example after the field loses focus), not every keystroke. `useHasLinkAccount`, `useIsSamsungPaySupported`, and `useCryptoTokenDisplayData` with `enabled: false` stay `idle` and their `reload` rejects. `useRetrieveMissingIdentifiers({ enabled: false })` does not load on its own, and `load()` still works. `useCryptoTokenDisplayData` loads again when the token's details change.

Action hooks run when you call them. A call made while the provider session is loading waits for it. `completed` means the last call settled, including `denied` and `updateAddress` resolutions. Gate buttons on the `can*` flag (session ready, `enabled` not `false`, nothing pending), not on `status`. A call while `enabled` is `false` or another call is pending rejects. A failed call sets `status` to `error` and `error`, then rethrows.

Getter options (`getKycInfo`, `getPhoneNumber`, `getWallet`, `getWalletId`, `getSignature`, and the rest) run when the action runs.

## Link auth retry

Many calls need an authenticated Link user and throw an auth error when the session expired. `isAuthError(error)` detects it. `refreshLinkAuth(onramp)` mints a new auth intent with the session's `getAuthIntentId` and calls `authorize`. `withLinkAuthRetry(onramp, fn)` runs `fn`, and on an auth error refreshes once and runs `fn` once more. A `denied` refresh, or a session without `getAuthIntentId`, rethrows the auth error.

These hooks take `retry` (default `true`) and use `withLinkAuthRetry`: `useUpdatePhoneNumber`, `useAttachKycInfo`, `usePresentKycInfoVerification`, `usePresentUserAttestation`, `useVerifyIdentity`, `useRetrieveMissingIdentifiers`, `useSubmitIdentifiers`, `useFulfillKycRequirements`, `usePresentTermsAndConditionsIfNeeded`, `usePresentTermsOfServiceIfNeeded`, `useRegisterWalletAddress`, `useDeleteWalletAddress`, `useGetWalletOwnershipChallenge`, and `useSubmitWalletOwnershipSignature`. A retry can present the Link authorize UI in the middle of the action. Pass `retry: false` when the app owns the auth step. `useCollectPaymentMethod` and `useCheckout` do not retry: a retry would present the payment UI again, and checkout is not idempotent. On an auth error from either, call `refreshLinkAuth` and run it again.

## Functions

| Function | Hook | Resolves |
| --- | --- | --- |
| `hasLinkAccount(onramp, email)` | `useHasLinkAccount` | `boolean` |
| `authorize(onramp, linkAuthIntentId)` | `useAuthorizeLink` | `{ status: 'consented', customerId }` or `{ status: 'denied' }` |
| `refreshLinkAuth(onramp)` | | same as `authorize` |
| `withLinkAuthRetry(onramp, fn)` | | `fn`'s result |
| `authenticateUserWithToken(onramp, clientSecret)` | `useAuthenticateUserWithToken` | `void` |
| `registerLinkUser(onramp, info)` | `useRegisterLinkUser` | crypto customer id |
| `updatePhoneNumber(onramp, phone)` | `useUpdatePhoneNumber` | `void` |
| `logOut(onramp)` | `useLogOut` | `void` |
| `attachKycInfo(onramp, kycInfo)` | `useAttachKycInfo` | `void` |
| `presentKycInfoVerification(onramp)` | `usePresentKycInfoVerification` | `{ status: 'confirmed' }` or `{ status: 'updateAddress', updateAddress }` |
| `presentUserAttestation(onramp)` | `usePresentUserAttestation` | `void` |
| `verifyIdentity(onramp)` | `useVerifyIdentity` | `void` |
| `retrieveMissingIdentifiers(onramp)` | `useRetrieveMissingIdentifiers` | `ComplianceIdentifierRequirements` |
| `submitIdentifiers(onramp, identifiers)` | `useSubmitIdentifiers` | `SubmitIdentifiersSuccess` |
| `fulfillKycRequirements(onramp)` | `useFulfillKycRequirements` | `{ status }`: `submitted`, `pendingVerification`, or `notRequired` |
| `presentTermsAndConditionsIfNeeded(onramp)` | `usePresentTermsAndConditionsIfNeeded` | `{ status }`: `accepted` or `notRequired` |
| `presentTermsOfServiceIfNeeded(onramp)` | `usePresentTermsOfServiceIfNeeded` | `{ status }`: `accepted` or `notRequired` |
| `registerWalletAddress(onramp, { walletAddress, network })` | `useRegisterWalletAddress` | `void` |
| `deleteWalletAddress(onramp, walletId)` | `useDeleteWalletAddress` | `void` |
| `getWalletOwnershipChallenge(onramp, { walletAddress, network })` | `useGetWalletOwnershipChallenge` | `WalletOwnershipChallenge` |
| `submitWalletOwnershipSignature(onramp, { challengeId, signature })` | `useSubmitWalletOwnershipSignature` | `CryptoConsumerWallet` |
| `isSamsungPaySupported(onramp)` | `useIsSamsungPaySupported` | `boolean` |
| `collectPaymentMethod(onramp, paymentMethod, platformPayParams?)` | `useCollectPaymentMethod` | `{ displayData, kycInfo?, createCryptoPaymentToken }` |
| `getCryptoTokenDisplayData(onramp, token)` | `useCryptoTokenDisplayData` | `PaymentMethodDisplayData` |
| `performCheckout(onramp, sessionId, getCheckoutClientSecret)` | `useCheckout` | `void` |
| `isAuthError(error)` | | `boolean` |

Cancel and failure throw. `denied`, `updateAddress`, and `notRequired` are resolutions, not errors. `updateAddress(address)` presents verification again and can resolve `updateAddress` again. In `usePresentKycInfoVerification`, `result.updateAddress` updates the hook's status too.

`collectPaymentMethod` takes `Card`, `BankAccount`, `CardAndBankAccount`, `PlatformPay`, or `SamsungPay`. `platformPayParams` is required for `PlatformPay` and `SamsungPay` only: for `PlatformPay`, `applePay` on iOS (`ApplePayBaseParams & ApplePayPaymentMethodParams`) and `googlePay` on Android; for `SamsungPay`, `samsungPay` on Android. `isSamsungPaySupported` resolves `true` only on Android with `samsungPay` in the session options, and always `false` on iOS. `createCryptoPaymentToken()` mints a token for the session's current payment method selection, so a later successful collect replaces the payment method it uses. A canceled or failed collect keeps the previous selection. On the hook it rejects until `collect` has completed, and again after log out or a session change.

`performCheckout` calls `getCheckoutClientSecret(sessionId)` when the native SDK asks for the checkout client secret. If it throws, checkout rejects with that error.
