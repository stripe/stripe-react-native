/* eslint-disable no-undef */
/**
 * Jest setup file to mock native modules.
 *
 * CI linux-js runs `yarn test`. moduleNameMapper sends
 * `@stripe/react-native-core` to `packages/core/src`, so that job does not
 * need a bob build. Node and publish still resolve `lib/commonjs`.
 */

// Mock Connect TurboModule
jest.mock('../src/nativeStripeConnect', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({
      applicationId: 'com.example.app',
    })),
    openAuthenticatedWebView: jest.fn(),
    downloadAndShareFile: jest.fn(),
    pollAndClearPendingStripeConnectUrls: jest.fn(async () => []),
  },
}));

// Mock OnrampSdk TurboModule
jest.mock('../src/specs/NativeOnrampSdkModule', () => ({
  __esModule: true,
  default: {
    initialise: jest.fn(),
    configureOnramp: jest.fn(),
    hasLinkAccount: jest.fn(),
    registerLinkUser: jest.fn(),
    registerWalletAddress: jest.fn(),
    deleteWalletAddress: jest.fn(),
    getWalletOwnershipChallenge: jest.fn(),
    submitWalletOwnershipSignature: jest.fn(),
    attachKycInfo: jest.fn(),
    fulfillKycRequirements: jest.fn(),
    presentTermsAndConditionsIfNeeded: jest.fn(),
    presentTermsOfServiceIfNeeded: jest.fn(),
    presentKycInfoVerification: jest.fn(),
    updatePhoneNumber: jest.fn(),
    authenticateUserWithToken: jest.fn(),
    verifyIdentity: jest.fn(),
    collectPaymentMethod: jest.fn(),
    provideCheckoutClientSecret: jest.fn(),
    onCheckoutClientSecretRequested: null,
    createCryptoPaymentToken: jest.fn(),
    performCheckout: jest.fn(),
    onrampAuthorize: jest.fn(),
    getCryptoTokenDisplayData: jest.fn(),
    logout: jest.fn(),
  },
}));
