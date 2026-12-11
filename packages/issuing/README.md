# @stripe/react-native-issuing

Issuing digital wallet push provisioning for Stripe React Native. The package checks whether an issued card can be added to Apple Wallet or Google Wallet and renders the native Add to Wallet button.

This package depends on `@stripe/react-native-core` and uses that package's platform floor. It does not depend on `@stripe/react-native-payments`. Push provisioning uses PassKit on iOS and Google's TapAndPay Provision Button on Android. An app that installs only this package and `@stripe/react-native-core` does not link the payments native module.

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

This package has its own Expo config plugin. It is a placeholder: it returns the config unchanged, so listing it in `plugins` is optional. It does not change the iOS deployment target chosen by the Expo SDK.

On Android this package brings `com.stripe:stripe-android-issuing-push-provisioning` onto the app's classpath, so the app does not add a Gradle line for it and the Expo plugin does not need to. Google's `play-services-tapandpay` is a private SDK that Google grants to card issuers. The app must add it itself; neither this package nor the Expo plugin can supply it. Without it, `canAddCardToWallet` resolves `{ canAddCard: false, details: { status: 'MISSING_CONFIGURATION' } }`.

`canAddCardToWallet` takes a `StripeClient` and throws `StripeError`. It does not return `{ error }`. `isCardInWallet` is not part of this package.

`createAddToWallet` calls `canAddCardToWallet`. A card that cannot be added returns a controller with `status: 'ineligible'`. `details.status` is set only when the platform reports a reason. That case does not throw. A missing ephemeral key, card field, or bridge failure throws.

`useAddToWallet` reports `status` of `idle`, `loading`, `ready`, `ineligible`, or `error`. Pass `{ client }`, or mount `StripeClientProvider`. `getConfiguration` runs when `enabled` is not `false`. `reload` destroys the previous controller and creates another one.

`AddToWalletButton` binds a ready controller or hook result. `onComplete` receives `{ status: 'completed' | 'canceled' | 'failed' }`. `failed` includes `error`. The controller does not refresh its eligibility after a `completed` result. Call `reload()` on the hook result to check the card again, so a card now in the wallet reports `ineligible`.

`iosTheme` is iOS-only: `'light'` or `'dark'`, default `'light'`. It selects the PassKit button for a light or dark surface. `iOSButtonStyle` is not a prop.

Android uses Google's Provision Button. `androidDisplayMode` is `'primary'` or `'condensed'`, default `'primary'`. `androidAssetSource` is not part of this package.

Your server creates the Issuing card ephemeral key with the API version in `API_VERSIONS.ISSUING` from `@stripe/react-native-core`. Pass that object as `ephemeralKey`. `AddToWalletButton` provisions on the controller's client.

```tsx
import { API_VERSIONS, createStripeClient } from '@stripe/react-native-core';
import { AddToWalletButton, useAddToWallet } from '@stripe/react-native-issuing';

const client = createStripeClient({ publishableKey: 'pk_...' });

function CardWalletScreen({ card }: { card: IssuedCard }) {
  const addToWallet = useAddToWallet({
    client,
    getConfiguration: async () => {
      const ephemeralKey = await fetch('/ephemeral-key', {
        method: 'POST',
        body: JSON.stringify({
          issuingCardId: card.id,
          apiVersion: API_VERSIONS.ISSUING,
        }),
      }).then((response) => response.json());

      return {
        ephemeralKey,
        cardDetails: {
          primaryAccountIdentifier: card.wallet?.primary_account_identifier ?? null,
          name: card.cardholder.name,
          description: card.description ?? 'Company card',
          lastFour: card.last4,
          brand: card.brand,
        },
        testEnv: __DEV__,
      };
    },
  });

  if (addToWallet.status === 'error') {
    return <Text>{addToWallet.error?.message}</Text>;
  }

  if (addToWallet.status !== 'ready') {
    return null;
  }

  return (
    <AddToWalletButton
      addToWallet={addToWallet}
      iosTheme="dark"
      androidDisplayMode="primary"
      onComplete={(result) => {
        if (result.status === 'completed') {
          void addToWallet.reload();
        }
      }}
    />
  );
}
```

`@stripe/stripe-react-native` does not re-export `canAddCardToWallet`, `isCardInWallet`, or `AddToWalletButton`. `isCardInWallet` is not part of `@stripe/react-native-issuing`.
