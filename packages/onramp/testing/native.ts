import { TurboModuleRegistry } from 'react-native';

export const native = {
  initialise: jest.fn(),
  configureOnramp: jest.fn(),
  isSamsungPaySupported: jest.fn(),
  hasLinkAccount: jest.fn(),
  registerLinkUser: jest.fn(),
  registerWalletAddress: jest.fn(),
  deleteWalletAddress: jest.fn(),
  getWalletOwnershipChallenge: jest.fn(),
  submitWalletOwnershipSignature: jest.fn(),
  attachKycInfo: jest.fn(),
  retrieveMissingIdentifiers: jest.fn(),
  submitIdentifiers: jest.fn(),
  presentUserAttestation: jest.fn(),
  fulfillKycRequirements: jest.fn(),
  presentTermsAndConditionsIfNeeded: jest.fn(),
  presentTermsOfServiceIfNeeded: jest.fn(),
  presentKycInfoVerification: jest.fn(),
  updatePhoneNumber: jest.fn(),
  authenticateUserWithToken: jest.fn(),
  verifyIdentity: jest.fn(),
  collectPaymentMethod: jest.fn(),
  provideCheckoutClientSecret: jest.fn(),
  createCryptoPaymentToken: jest.fn(),
  performCheckout: jest.fn(),
  onrampAuthorize: jest.fn(),
  getCryptoTokenDisplayData: jest.fn(),
  logout: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

export const authError = {
  error: {
    code: 'Failed',
    message: 'Session expired',
    stripeErrorCode: 'consumer_session_expired',
  },
};

const get = TurboModuleRegistry.get.bind(TurboModuleRegistry);

export function resetNative(available = true): void {
  Object.values(native).forEach((method) => method.mockReset());
  native.configureOnramp.mockResolvedValue({});
  native.hasLinkAccount.mockResolvedValue({ hasLinkAccount: true });
  native.registerLinkUser.mockResolvedValue({ customerId: 'crc_1' });
  native.registerWalletAddress.mockResolvedValue({});
  native.isSamsungPaySupported.mockResolvedValue(true);
  native.deleteWalletAddress.mockResolvedValue({});
  native.getWalletOwnershipChallenge.mockResolvedValue({
    challenge: {
      challengeId: 'woc_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      message: 'Sign this',
      expiresAt: '2026-12-11T16:00:00Z',
    },
  });
  native.submitWalletOwnershipSignature.mockResolvedValue({
    consumerWallet: {
      id: 'ccw_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      verifiedOwnership: true,
    },
  });
  native.fulfillKycRequirements.mockResolvedValue({ status: 'Submitted' });
  native.presentTermsAndConditionsIfNeeded.mockResolvedValue({
    status: 'Accepted',
  });
  native.presentTermsOfServiceIfNeeded.mockResolvedValue({
    status: 'NotRequired',
  });
  native.getCryptoTokenDisplayData.mockResolvedValue({
    displayData: { icon: 'data:', label: 'Link', type: 'Card' },
  });
  native.attachKycInfo.mockResolvedValue({});
  native.retrieveMissingIdentifiers.mockResolvedValue({
    identifiers: [{ type: 'tin', regulation: 'eu_carf' }],
    alternatives: [],
    carfTinRequired: true,
  });
  native.submitIdentifiers.mockResolvedValue({
    completed: true,
    identifiers: [],
    alternatives: [],
    carfTinRequired: false,
    invalidIdentifiers: [],
  });
  native.presentUserAttestation.mockResolvedValue({ status: 'Confirmed' });
  native.presentKycInfoVerification.mockResolvedValue({ status: 'Confirmed' });
  native.updatePhoneNumber.mockResolvedValue({});
  native.authenticateUserWithToken.mockResolvedValue({});
  native.verifyIdentity.mockResolvedValue({});
  native.collectPaymentMethod.mockResolvedValue({
    displayData: { icon: 'data:', label: 'Visa', type: 'Card' },
  });
  native.createCryptoPaymentToken.mockResolvedValue({
    cryptoPaymentToken: 'cpt_1',
  });
  native.performCheckout.mockResolvedValue({});
  native.onrampAuthorize.mockResolvedValue({
    status: 'Consented',
    customerId: 'crc_1',
  });
  native.logout.mockResolvedValue({});
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(((name: string) => {
    if (name === 'OnrampSdk') {
      return available ? native : null;
    }
    return get(name);
  }) as typeof TurboModuleRegistry.get);
}

export async function flush(): Promise<void> {
  for (let step = 0; step < 10; step += 1) {
    await Promise.resolve();
  }
}
