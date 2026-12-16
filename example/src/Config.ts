// Demo backend - no configuration needed. src/api/backend.ts has the requests
// the example makes to it.
export const API_URL =
  'https://stripe-mobile-example-ci-backends.vercelapp.stripe.dev';

// Demo backend for the Crypto Onramp example.
export const ONRAMP_API_URL =
  'https://crypto-onramp-backend.vercelapp.stripe.dev';

export const FINANCIAL_CONNECTIONS_API_URL =
  'https://link-mobile-sdk-demo-backends.vercelapp.stripe.dev/ios-financial-connections-playground';

/*
🛠️ To test pre-collected consent in CollectBankAccountScreen:

The financial_connections_pre_collected_consent preview isn't enabled on the
Financial Connections backend's (FINANCIAL_CONNECTIONS_API_URL) default
merchant. Fill in the account-specific test keys below (do not commit real
values) to have that backend use them via its `custom_keys` merchant path
instead.
*/
export const FINANCIAL_CONNECTIONS_CUSTOM_PK = '';
export const FINANCIAL_CONNECTIONS_CUSTOM_SK = '';

// To test Samsung Pay in the Crypto Onramp example, register the Android app
// with Samsung Pay and replace this value with the assigned in-app service ID.
// Samsung Pay SDK 2.22.00 must also be installed in example/android/libs.
export const SAMSUNG_PAY_SERVICE_ID = 'a38b24ecbba94a3c8bfbfe';

/*
🛠️ To use Custom Backend:

The demo backend is a small Python app with no dependencies. Stripe employees
can find its source in ci/test-backends of the oss-android-sdk repository; its
README lists the routes and says how to run it locally.

1. Run or deploy your own copy, or a server of your own that answers the
   /playground and /connect requests in src/api/backend.ts
2. Update API_URL above to its URL, without a trailing slash (for a local
   server, http://localhost:4567 on the iOS simulator or http://10.0.2.2:4567
   on the Android emulator)
*/
