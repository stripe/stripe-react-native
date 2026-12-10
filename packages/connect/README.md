# @stripe/react-native-connect

Connect embedded components for platform apps. Account onboarding, payments, payouts, and payment details render in a WebView through Connect.js, scoped to a connected account with an Account Session client secret.

This package depends on `@stripe/react-native-core` and uses that package's platform floor. It does not depend on `@stripe/react-native-payments`, and it does not ship a Connect native SDK. `react-native-webview` 13.13.1 or later is a required peer dependency. Every export is in preview and may be removed.

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

This package has its own Expo config plugin, and it makes no changes to the app config. iOS receives the `stripe-connect://` return through `ASWebAuthenticationSession`, so the app does not register that URL scheme. On Android the package manifest declares the activity that handles `stripe-connect://`, and the build merges it into the app manifest. The plugin does not change the iOS deployment target chosen by the Expo SDK.

`StripeConnectProvider` replaces `loadConnectAndInitialize`, `ConnectComponentsProvider`, and `StripeConnectInstance.update()`. There is no `createConnectInstance`. Pass a `StripeClient`, or render the provider inside `StripeClientProvider`. `getClientSecret` replaces `fetchClientSecret`. It returns a fresh Account Session client secret whenever Connect.js asks for one, including a session refresh. Appearance, locale, and fonts are props. Appearance and locale updates propagate to components that are already mounted.

`AccountOnboarding` replaces `ConnectAccountOnboarding`. `open` controls the full-screen modal. `Payments` replaces `ConnectPayments`. `Payouts` replaces `ConnectPayouts`. `PaymentDetails` replaces `ConnectPaymentDetails`. `NavigationBar` is the title and close bar for a modal you present yourself. `AccountOnboarding` uses it on the modal. `style` on `CommonComponentProps` does not apply to that modal.

```tsx
import { createStripeClient, StripeClientProvider } from '@stripe/react-native-core';
import {
  AccountOnboarding,
  StripeConnectProvider,
} from '@stripe/react-native-connect';

const client = createStripeClient({ publishableKey: 'pk_...' });

function App() {
  return (
    <StripeClientProvider client={client}>
      <StripeConnectProvider
        getClientSecret={async () => {
          const response = await fetch('/account_session', { method: 'POST' });
          const { client_secret } = await response.json();
          return client_secret;
        }}
        appearance={{ variables: { colorPrimary: '#635BFF' } }}
      >
        <AccountOnboarding
          title="Complete your account setup"
          open
          onExit={() => {}}
        />
      </StripeConnectProvider>
    </StripeClientProvider>
  );
}
```
