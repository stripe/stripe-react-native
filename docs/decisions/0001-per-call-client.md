# Per-call client

Status: Accepted. Date: 2026-12-06.

This is the client-routing record.

Pinned SDKs: stripe-ios 27.0.0 and stripe-android 24.0.0. A later pin re-checks every row below and updates any row that changes, in the same change.

## General rule

The rule is the same on both platforms. Each API on each platform is `call-client`, `hard-fail`, or `no-client`.

Every public API that takes a client runs on that client.

- `call-client`: the pinned SDK for that API on that platform can take a client (a public API, or an SPI Stripe has opened to React Native). The bridge passes the call's client.
- `hard-fail`: that API on that platform cannot take a client and would read the shared process key. The bridge compares the call client's publishable key and `stripeAccountId` (nil equals empty) with the installed process client, read from native state, and fails with `code: 'Failed'` and `stripeErrorCode: 'client_mismatch'`. A JavaScript check may be added. It never replaces the native check.
- `no-client`: the API takes no client and has no client parameter, so no call client can differ.

An explicit `client` argument wins over `useStripeClient()`. Silent use of the wrong account is forbidden. A missing row is a hole, not a platform default.

A row's Implementation is `this PR` or `payments package`. The package implements the row's Rule. The Rule is already chosen. Where today's code still uses the process key or `STPAPIClient.shared`, "What the code does today" records that. The violation ends when the named implementation wires the row's Rule.

A change that alters a row, or code a row describes, updates this file and `docs/migration-1.0.md` in the same change.

## Embedded client

The Embedded client is a typed `client` prop on each Embedded view. iOS reads the client passed to `StripeSdk.createEmbeddedPaymentElement`. Android reads that view instance's prop.

Android keeps one client per view. A non-null prop sets that view's `apiConfiguration`, including a client equal to the process client. A null prop builds on the process client, and one view's null does not replace another view's client. A view does not configure until its `client` prop has been applied once. An explicit null counts as applied. A configuration that arrives first waits for it.

iOS keeps a single embedded instance on `StripeSdkImpl`. A second `StripeSdk.createEmbeddedPaymentElement` replaces that instance, and its client with it.

## Explicit client

An explicit `client` wins. An API that takes a `client` argument passes `resolveClientArgs(client)` with each native call. A provider's client never replaces that argument. Only a hook API that takes no `client` argument uses the nearest provider: it passes `resolveClientArgs(useStripeClient())`, or `null` when there is no provider.

## Long-lived objects

A sheet, element, controller, or coordinator built with a client keeps that client after a later `installStripeClient`. This holds even when the client equals the process client at init. On iOS, a call that passes a client gets its own `STPAPIClient` (`CallAPIClients.client(for:)`), because install changes `STPAPIClient.shared` in place. On Android, a `call-client` row sets `apiConfiguration` whenever the call passes a client. The `hard-fail` rows for `StripeSdk.initCustomerSheet` and `StripeSdk.createCheckout` compare that client again before every follow-on call that reaches Stripe. `component:PaymentMethodMessagingElementView` compares it again at the next configure. `StripeSdk.confirmPlatformPay` compares it again immediately before `GooglePayLauncher` is created. The Onramp session rows compare the client recorded when the latest `OnrampSdk.configureOnramp` completed. An object built without a client follows the process client.

Follow-on calls take no client parameter and have no row of their own. Each runs on the object that its init or create call built, so that call's row applies. They are `StripeSdk.presentPaymentSheet`, `StripeSdk.confirmPaymentSheetPayment`, `StripeSdk.intentCreationCallback`, `StripeSdk.confirmationTokenCreationCallback`, `StripeSdk.customPaymentMethodResultCallback`, `StripeSdk.confirmEmbeddedPaymentElement`, `StripeSdk.updateEmbeddedPaymentElement`, `StripeSdk.clearEmbeddedPaymentOption`, `StripeSdk.presentCustomerSheet`, `StripeSdk.retrieveCustomerSheetPaymentOptionSelection`, `StripeSdk.customerAdapterFetchPaymentMethodsCallback`, `StripeSdk.customerAdapterAttachPaymentMethodCallback`, `StripeSdk.customerAdapterDetachPaymentMethodCallback`, `StripeSdk.customerAdapterSetSelectedPaymentOptionCallback`, `StripeSdk.customerAdapterFetchSelectedPaymentOptionCallback`, `StripeSdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback`, `StripeSdk.clientSecretProviderSetupIntentClientSecretCallback`, `StripeSdk.clientSecretProviderCustomerSessionClientSecretCallback`, `StripeSdk.platformPayIntentCreationCallback`, and the Checkout controller methods `StripeSdk.updateCheckoutEmail`, `StripeSdk.updateCheckoutShippingAddress`, `StripeSdk.applyCheckoutPromotionCode`, `StripeSdk.removeCheckoutPromotionCode`, `StripeSdk.clearCheckoutPaymentOption`, `StripeSdk.presentCheckoutPaymentElement`, `StripeSdk.presentCheckoutShippingAddressElement`, `StripeSdk.confirmCheckout`, `StripeSdk.runCheckoutServerUpdate`, `StripeSdk.completeCheckoutServerUpdate`, and `StripeSdk.destroyCheckout`.

## Legacy call sites

A JavaScript guard applies only when the legacy call site sends `client: null` and the call runs under a provider. The guard fires when the nearest provider's client is not the process client: a nested provider whose client differs, a sibling root provider that is not the most recently mounted root, or any provider after a later `installStripeClient` call installed a different client. Under any provider before any client is installed, the guard does not fire and native reports not initialised. A call site that sends the context client has no JavaScript guard. Native applies that API's row. A guarded call returns or reports the `client_mismatch` error. It never returns a success value.

A `no-client` API is never guarded, because no call client can differ. Under a nested provider, `useStripe().canAddCardToWallet`, `resetPaymentSheetCustomer`, `openPlatformPaySetup`, and `updatePlatformPaySheet` call native.

| Legacy call site | Sends `client: null` | JS guard |
| --- | --- | --- |
| `useConfirmPayment`, `useConfirmSetupIntent`, `usePaymentSheet`, `usePlatformPay`, `useFinancialConnectionsSheet`, `useStripe`, `useLinkController` | Yes | Yes |
| `CustomerSheet` | Yes | Yes |
| `useCheckoutElements` | Yes | Yes |
| `useEmbeddedPaymentElement` (after the per-view prop) | No | No |
| `PaymentMethodMessagingElement` | No | No |
| `AddToWalletButton` | No | No |
| Imperative functions in `functions.ts`, and `createCheckoutElements` | Yes | Silent path |

`functions.ts` and `createCheckoutElements` have no provider, so they cannot guard. They are the silent path. `useEmbeddedPaymentElement` and `AddToWalletButton` send the context client and have no JavaScript guard. `useCheckoutElements` reports the guard's error in its `error` state, and its `reload` rejects with it.

## Enumeration

`docs/migration-1.0.md` is the only enumeration of these rows. `README.md`, `packages/core/README.md`, and `CHANGELOG.md` link to that guide and do not list a second set of per-platform surfaces. `packages/bridge-contracts/PARITY-GAPS.md` names every API whose iOS and Android rows differ, `StripeSdk.confirmPlatformPayDeferred` (an `ios` row only), and `component:AddressSheetView` (both `call-client`; Android `AddressLauncher.present` drops `stripeAccountId`).

## Process-client install

`OnrampSdk.initialise` installs the process client. On iOS it sets `STPAPIClient.shared.publishableKey`. On Android it stores `publishableKey` on the module. It is not a routing row.

The holder outlives a JS reload. `invalidate` clears the process client only when that runtime still owns the install. A newer runtime's install makes the previous runtime's `invalidate` a no-op. A new runtime clears only when no live owner holds the install, so a second live host's client is kept. On Android, clearing does not reset `generation`. Android's not-installed state is the cleared flag, not `generation` == 0. A runtime that has been invalidated cannot install again; its late initialise leaves the holder unchanged and resolves the not-initialized error.

## Surface table

| API | Platform | Rule | Implementation | What the code does today | Native reason |
| --- | --- | --- | --- | --- | --- |
| `StripeSdk.createRadarSession` | ios | call-client | this PR | The call's own `STPAPIClient` when its client differs from the process client, and `STPAPIClient.shared` when it matches (`packages/core/ios/StripeSdkModule.swift:164`) | — |
| `StripeSdk.createRadarSession` | android | call-client | this PR | `Stripe(ctx, pk, acct)` for a client that differs from the process client, and the process `Stripe` when it matches | — |
| `StripeSdk.createPaymentMethod` | ios | call-client | this PR | Per-call `STPAPIClient` | — |
| `StripeSdk.createPaymentMethod` | android | call-client | this PR | A cached `Stripe` for a client that differs from the process client, and the process `Stripe` when it matches (`installedCall`, `StripeSdkModule.kt:130`) | — |
| `StripeSdk.createToken` | ios | call-client | this PR | Per-call `STPAPIClient` | — |
| `StripeSdk.createToken` | android | call-client | this PR | A cached `Stripe` for a differing client and the process `Stripe` otherwise, both taken from one `StripeClientHolder.installed()` snapshot (`tokenStripeAndAccount`, `StripeSdkModule.kt:118`; snapshot at `StripeSdkModule.kt:417`) | — |
| `StripeSdk.createTokenForCVCUpdate` | ios | call-client | this PR | `CallAPIClients.client(for: client).createToken(forCVCUpdate:)` (`StripeSdkImpl.swift:435`) | Instance method on `STPAPIClient` |
| `StripeSdk.createTokenForCVCUpdate` | android | call-client | this PR | A cached `Stripe` for a client that differs from the process client, and the process `Stripe` when it matches (`StripeSdkModule.kt:573`) | — |
| `StripeSdk.retrievePaymentIntent` / `retrieveSetupIntent` | ios | call-client | this PR | Per-call `STPAPIClient` | — |
| `StripeSdk.retrievePaymentIntent` / `retrieveSetupIntent` | android | call-client | this PR | A cached `Stripe` for a differing client and the process `Stripe` otherwise, both taken from one `StripeClientHolder.installed()` snapshot (`StripeSdkModule.kt:735`, `StripeSdkModule.kt:762`) | — |
| `StripeSdk.verifyMicrodeposits` | ios | call-client | this PR | Per-call `STPAPIClient` | — |
| `StripeSdk.verifyMicrodeposits` | android | call-client | this PR | A cached `Stripe` for a client that differs from the process client, and the process `Stripe` when it matches (`installedCall`, `StripeSdkModule.kt:130`) | — |
| `StripeSdk.confirmPayment` | ios | hard-fail | this PR | `rejectNonProcessClient` (`StripeSdkImpl.swift:1108`) | `STPPaymentHandler(apiClient:)` is `_spi(InternalOnlyAPI)` in stripe-ios 27.0.0, which this package does not import. Removed when stripe-ios exposes it under `_spi(ReactNativeSDK)`. |
| `StripeSdk.confirmPayment` | android | call-client | this PR | Per-call `PaymentLauncher` | — |
| `StripeSdk.confirmSetupIntent` | ios | hard-fail | this PR | `StripeSdkImpl.swift:488` | `STPPaymentHandler(apiClient:)` is `_spi(InternalOnlyAPI)` in stripe-ios 27.0.0, which this package does not import. Removed when stripe-ios exposes it under `_spi(ReactNativeSDK)`. |
| `StripeSdk.confirmSetupIntent` | android | call-client | this PR | Per-call `PaymentLauncher` | — |
| `StripeSdk.handleNextAction` | ios | hard-fail | this PR | `StripeSdkImpl.swift:931` | `STPPaymentHandler(apiClient:)` is `_spi(InternalOnlyAPI)` in stripe-ios 27.0.0, which this package does not import. Removed when stripe-ios exposes it under `_spi(ReactNativeSDK)`. |
| `StripeSdk.handleNextAction` | android | call-client | this PR | Per-call `PaymentLauncher` | — |
| `StripeSdk.handleNextActionForSetup` | ios | hard-fail | this PR | `StripeSdkImpl.swift:960` | `STPPaymentHandler(apiClient:)` is `_spi(InternalOnlyAPI)` in stripe-ios 27.0.0, which this package does not import. Removed when stripe-ios exposes it under `_spi(ReactNativeSDK)`. |
| `StripeSdk.handleNextActionForSetup` | android | call-client | this PR | Per-call `PaymentLauncher` | — |
| `StripeSdk.collectBankAccount` | ios | hard-fail | this PR | `StripeSdkImpl.swift:990` | Collector attaches on `STPAPIClient.shared`. Removed when the pin includes stripe-ios#7758 |
| `StripeSdk.collectBankAccount` | android | call-client | this PR | Call's key passed to the collector | — |
| `StripeSdk.collectBankAccountToken` / `collectFinancialConnectionsAccounts` | ios | call-client | this PR | The call's own `STPAPIClient` whenever the call passes one (`FinancialConnections.swift:89`). A connected account gets a fresh client on that key | — |
| `StripeSdk.collectBankAccountToken` / `collectFinancialConnectionsAccounts` | android | call-client | this PR | Call's key and account | — |
| `StripeSdk.initPaymentSheet` (Payment Sheet and FlowController) | ios | call-client | this PR | `Configuration.apiClient` set to the call's own client whenever the call passes one. Card BIN lookup uses `STPAPIClient.shared` and creates no object | — |
| `StripeSdk.initPaymentSheet` (Payment Sheet and FlowController) | android | call-client | this PR | `apiConfiguration` whenever the call passes a client | Preview API |
| `StripeSdk.createEmbeddedPaymentElement` + `component:EmbeddedPaymentElementView` | ios | call-client | this PR | `Configuration.apiClient` set to the create call's own client. One embedded instance: a second create replaces it and its client. Same card BIN lookup limit as Payment Sheet | — |
| `StripeSdk.createEmbeddedPaymentElement` + `component:EmbeddedPaymentElementView` | android | call-client | this PR | Each view's non-null `client` prop sets `apiConfiguration`. A null prop leaves it unset and does not replace another view's client. Configure waits until the prop is applied | Preview API |
| `StripeSdk.initCustomerSheet` (Customer Session) | ios | call-client | this PR | The call's own client as `apiClient` on configuration | — |
| `StripeSdk.initCustomerSheet` (Customer Session) | android | hard-fail | this PR | `CustomerSheetManager.kt:146`, and again before every follow-on call that reaches Stripe for a sheet created with a client | `CustomerSheet.create` takes no client configuration |
| `StripeSdk.initCustomerSheet` (ephemeral key, adapter) | ios | call-client | this PR | The call's own client as `apiClient` on configuration and adapter | — |
| `StripeSdk.initCustomerSheet` (ephemeral key, adapter) | android | hard-fail | this PR | `CustomerSheetManager.kt:146`, and again before every follow-on call that reaches Stripe for a sheet created with a client | `CustomerSheet.create` and `CustomerAdapter.create` take no client |
| `StripeSdk.createCheckout` (and its `component:CheckoutPaymentElement`, currency selector, shipping address, Express Checkout elements) | ios | call-client | this PR | `CheckoutElementsController.Configuration.apiClient` (`StripeSdkImpl+Checkout.swift:54`). No Checkout and Link HTTP-stub test yet | — |
| `StripeSdk.createCheckout` (and its `component:CheckoutPaymentElement`, currency selector, shipping address, Express Checkout elements) | android | hard-fail | this PR | Checkout guard at create, and again before every follow-on call that reaches Stripe for a controller created with a client | `CheckoutElementsController` takes no client configuration |
| `component:PaymentMethodMessagingElementView` | ios | call-client | this PR | `Configuration.apiClient` set to the element's own client | — |
| `component:PaymentMethodMessagingElementView` | android | hard-fail | this PR | `PaymentMethodMessagingElementView.kt:253` on every configure, including a client that matched when the prop was set, and on `PaymentConfiguration` drift. Configure waits until the `client` prop is applied | Element takes no key or client |
| `StripeSdk.createPlatformPayPaymentMethod` | ios | call-client | this PR | `STPApplePayContext.apiClient` | — |
| `StripeSdk.createPlatformPayPaymentMethod` | android | call-client | this PR | A cached `Stripe` and the call's key and account for a differing client, and the process `Stripe`, key, and account otherwise, all taken from one `StripeClientHolder.installed()` snapshot (`StripeSdkModule.kt:1040`) | — |
| `StripeSdk.confirmPlatformPay` (client secret) | ios | call-client | this PR | `STPApplePayContext.apiClient` set to the call's own client whenever the call passes one. stripe-ios 27.0.0 uses `self.apiClient` for create, retrieve, and confirm | — |
| `StripeSdk.confirmPlatformPay` (client secret) | android | hard-fail | this PR | Guard at the call, and again immediately before `GooglePayLauncher` is created (`GooglePayLauncherManager.kt:54`). The post-sheet retrieve uses the Stripe and account from the entry snapshot | `GooglePayLauncher` reads `PaymentConfiguration` |
| `StripeSdk.confirmPlatformPayDeferred` | ios | call-client | this PR | `STPApplePayContext.apiClient`. A `requires_action` result after `onConfirm` cannot be completed on a differing client, because `StripeSdk.handleNextAction` on ios is `hard-fail` | — |
| `component:AddressSheetView` | ios | call-client | payments package | `AddressSheetView.client` sets `AddressViewController.Configuration.apiClient` (publishable key and `stripeAccountId`). A null prop keeps `STPAPIClient.shared` | stripe-ios 27.0.0 `AddressViewController.Configuration.apiClient` is public |
| `component:AddressSheetView` | android | call-client | payments package | `AddressSheetView.client` passes the publishable key to `AddressLauncher.present`. A null prop keeps the process publishable key | stripe-android 24.0.0 `AddressLauncher.present(publishableKey:)` takes a publishable key and does not take `stripeAccountId`. This API on Android drops `stripeAccountId` |
| `component:AddToWalletButton` | ios | call-client | this PR | `STPPushProvisioningContext.apiClient` set to the button's own client whenever it passes one (`AddToWalletButtonView.swift:109-113`) | — |
| `component:AddToWalletButton` | android | call-client | this PR | `setClient` is a no-op (`AddToWalletButtonManager.kt:78-84`). No publishable key is read | stripe-android-issuing-push-provisioning 1.3.0 has no publishable-key API. The ephemeral key scopes the call |
| `StripeSdk.canAddCardToWallet` | ios | no-client | this PR | `PKAddPaymentPassViewController.canAddPaymentPass()`. No `STPAPIClient` | — |
| `StripeSdk.canAddCardToWallet` | android | no-client | this PR | `TapAndPayProxy.checkEligibility`. No publishable key | — |
| `StripeSdk.isCardInWallet` | ios | no-client | this PR | `PKPassLibrary` pass lookup. No `STPAPIClient` | — |
| `StripeSdk.isCardInWallet` | android | no-client | this PR | `TapAndPayProxy.findExistingToken`. No `PaymentConfiguration` | — |
| `StripeSdk.resetPaymentSheetCustomer`, `StripeSdk.clearCheckoutLocalCustomerData` | ios | no-client | this PR | `PaymentSheet.resetCustomer()` and `CheckoutElementsController.clearLocalCustomerData()` clear the saved customer for every client | — |
| `StripeSdk.resetPaymentSheetCustomer`, `StripeSdk.clearCheckoutLocalCustomerData` | android | no-client | this PR | `PaymentSheet.resetCustomer(context)` and `CheckoutElementsController.clearLocalCustomerData(context)` clear the saved customer for every client | — |
| `StripeSdk.isPlatformPaySupported` | ios | no-client | this PR | `StripeAPI.deviceSupportsApplePay()`. No `STPAPIClient` | — |
| `StripeSdk.isPlatformPaySupported` | android | no-client | this PR | Google Pay readiness check through `GooglePayPaymentMethodLauncher`. Sends no Stripe request | — |
| `StripeSdk.dismissPlatformPay`, `StripeSdk.updatePlatformPaySheet`, `StripeSdk.openApplePaySetup`, `StripeSdk.configureOrderTracking` | ios | no-client | this PR | Apple Pay sheet and PassKit calls. No `STPAPIClient` | — |
| `StripeSdk.dismissPlatformPay`, `StripeSdk.updatePlatformPaySheet`, `StripeSdk.openApplePaySetup`, `StripeSdk.configureOrderTracking` | android | no-client | this PR | No-op | — |
| `StripeSdk.handleURLCallback`, `StripeSdk.setFinancialConnectionsForceNativeFlow` | ios | no-client | this PR | `StripeAPI.handleURLCallback` hands the URL to the flow in progress. The Financial Connections flag is a `UserDefaults` value | — |
| `StripeSdk.handleURLCallback`, `StripeSdk.setFinancialConnectionsForceNativeFlow` | android | no-client | this PR | No-op | — |
| `StripeSdk.openAuthenticatedWebView`, `StripeSdk.downloadAndShareFile`, `StripeSdk.storeStripeConnectDeepLink`, `StripeSdk.pollAndClearPendingStripeConnectUrls`, `StripeSdk.authWebViewDeepLinkHandled`, `component:ConnectAccountOnboardingView` | ios | no-client | this PR | Connect web view, file share, and deep-link calls through `ASWebAuthenticationSession` and `URLSession.shared`. No `STPAPIClient`. The Connect components take their own publishable key in JS. `collectBankAccountToken` from a Connect component passes `{ publishableKey }` from the Connect init params and no `stripeAccountId`. On iOS the call passes the nearest provider's `urlScheme` when a provider is present, and the installed client's `urlScheme` when it is not | — |
| `StripeSdk.openAuthenticatedWebView`, `StripeSdk.downloadAndShareFile`, `StripeSdk.storeStripeConnectDeepLink`, `StripeSdk.pollAndClearPendingStripeConnectUrls`, `StripeSdk.authWebViewDeepLinkHandled`, `component:ConnectAccountOnboardingView` | android | no-client | this PR | Connect web view, file share, and deep-link calls. No `PaymentConfiguration`. `component:ConnectAccountOnboardingView` has no Android native view. The Connect components take their own publishable key in JS. `collectBankAccountToken` from a Connect component passes `{ publishableKey }` from the Connect init params and no `stripeAccountId`. On iOS the call passes the nearest provider's `urlScheme` when a provider is present, and the installed client's `urlScheme` when it is not | — |
| `component:ApplePayButton`, `component:NavigationBar`, `component:StripeContainer` | ios | no-client | this PR | Native button, navigation bar, and container views. No `STPAPIClient` | — |
| `component:GooglePayButton` | ios | no-client | this PR | Renders an empty view. No `STPAPIClient` | — |
| `component:ApplePayButton`, `component:NavigationBar`, `component:StripeContainer` | android | no-client | this PR | Native button, navigation bar, and container views. No `PaymentConfiguration`. `component:ApplePayButton` has no Android native view | — |
| `component:GooglePayButton` | android | no-client | this PR | Takes no client. Reads the process key and account from `PaymentConfiguration` for the tokenization spec. Sends no Stripe request | — |
| `StripeSdk.initLinkController` and LinkController calls | ios | call-client | this PR | Per-call client on LinkController configure | — |
| `StripeSdk.initLinkController` and LinkController calls | android | call-client | this PR | Call's key | — |
| `OnrampSdk.configureOnramp` | ios | hard-fail | this PR | `packages/onramp/ios/OnrampSdkImpl.swift` `configureOnramp` fails when the call client differs from the installed process client, before it creates the coordinator | `authenticateUserWithToken` reads `STPAPIClient.shared`, so a coordinator on another client cannot finish Link auth. Removed when stripe-ios passes the coordinator's client into that lookup |
| `OnrampSdk.configureOnramp` | android | hard-fail | this PR | Fails when the call client differs, when the process client has a `stripeAccountId`, and re-checks after configure | `OnrampInteractor.configure` calls `PaymentConfiguration.init`. Removed when it stops, or Onramp configure takes a client. |
| `StripeOnrampProvider` | ios | hard-fail | this PR | Fails with `client_mismatch` when the provider client, including a nested `StripeClientProvider` client, differs from the installed process client, because `configureOnramp` fails. Does not install that client | iOS `configureOnramp` hard-fail |
| `StripeOnrampProvider` | android | hard-fail | this PR | Fails with `client_mismatch` when the provider client, including a nested `StripeClientProvider` client, differs from the installed process client, because `configureOnramp` fails. Does not install that client | Android `configureOnramp` hard-fail |
| `OnrampSdk.authenticateUserWithToken` | ios | hard-fail | this PR | `authenticateUserWithToken` in `packages/onramp/ios/OnrampSdkImpl.swift` calls `rejectNonProcessClient` on the client stored at configure | Link auth token lookup on `STPAPIClient.shared`. Removed when stripe-ios passes the coordinator's client into that lookup |
| `OnrampSdk.authenticateUserWithToken` | android | hard-fail | this PR | Compares the client recorded when the latest `configureOnramp` completed to the installed process client before `authenticateUserWithToken`. Configuring again, `logout`, and invalidate clear it, and a call with no recorded client reports Onramp as not configured | stripe-android 24.1.0 `authenticateUserWithToken(String)` takes no client |
| `OnrampSdk.hasLinkAccount`, `registerLinkUser`, `registerWalletAddress`, `deleteWalletAddress`, `getWalletOwnershipChallenge`, `submitWalletOwnershipSignature`, `attachKycInfo`, `retrieveMissingIdentifiers`, `submitIdentifiers`, `presentUserAttestation`, `fulfillKycRequirements`, `presentTermsAndConditionsIfNeeded`, `presentTermsOfServiceIfNeeded`, `updatePhoneNumber`, `verifyIdentity`, `presentKycInfoVerification`, `collectPaymentMethod`, `createCryptoPaymentToken`, `performCheckout`, `onrampAuthorize`, `logout` | ios | call-client | this PR | Each calls the coordinator created with `CallAPIClients.client(for: client)` in `configureOnramp` (`packages/onramp/ios/OnrampSdkImpl.swift`). stripe-ios 27.0.0 runs the call on that `apiClient` or the `LinkController` built from it. The coordinator holds the call's own client, including one equal to the process client, so a later `installStripeClient` does not move these calls | — |
| `OnrampSdk.hasLinkAccount`, `registerLinkUser`, `registerWalletAddress`, `deleteWalletAddress`, `getWalletOwnershipChallenge`, `submitWalletOwnershipSignature`, `attachKycInfo`, `retrieveMissingIdentifiers`, `submitIdentifiers`, `presentUserAttestation`, `fulfillKycRequirements`, `presentTermsAndConditionsIfNeeded`, `presentTermsOfServiceIfNeeded`, `updatePhoneNumber`, `verifyIdentity`, `presentKycInfoVerification`, `collectPaymentMethod`, `createCryptoPaymentToken`, `performCheckout`, `onrampAuthorize`, `logout` | android | hard-fail | this PR | Each compares the client recorded when the latest `configureOnramp` completed to the installed process client before the coordinator or presenter. Configuring again, `logout`, and invalidate clear it, and a call with no recorded client reports Onramp as not configured | stripe-android 24.1.0 session and presenter methods take no client. `OnrampInteractor.configure` calls `PaymentConfiguration.init` |
| `OnrampSdk.provideCheckoutClientSecret`, `OnrampSdk.getCryptoTokenDisplayData`, `OnrampSdk.isSamsungPaySupported` | ios | no-client | this PR | No `STPAPIClient` read | — |
| `OnrampSdk.provideCheckoutClientSecret`, `OnrampSdk.getCryptoTokenDisplayData`, `OnrampSdk.isSamsungPaySupported` | android | no-client | this PR | No `PaymentConfiguration` read | — |
| `component:CardField`, `component:CardForm`, `component:AuBECSDebitForm` | ios | no-client | this PR | Takes no client. BIN lookup uses the process client. Maintenance mode | — |
| `component:CardField`, `component:CardForm`, `component:AuBECSDebitForm` | android | no-client | this PR | Takes no client. BIN lookup uses the process client. Maintenance mode | — |

`StripeSdk.confirmPlatformPayDeferred` is an iOS method. Its row is `call-client`, implementation `this PR`. Android has no row and no product entry point. `StripeSdkModule.confirmPlatformPayDeferred` (`StripeSdkModule.kt:859-873`) resolves `Failed`, "confirmPlatformPayDeferred is only available on iOS." The payments package's `intent` + `onConfirm` path does not add that method on Android. It creates the payment method with `StripeSdk.createPlatformPayPaymentMethod` (android `call-client`) and confirms a PaymentIntent with `StripeSdk.confirmPayment` or a SetupIntent with `StripeSdk.confirmSetupIntent` (android `call-client`). A next action uses `StripeSdk.handleNextAction` or `StripeSdk.handleNextActionForSetup` (android `call-client`).
