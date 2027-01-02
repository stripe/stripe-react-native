import { DeviceEventEmitter, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  attachKycInfo,
  authenticateUserWithToken,
  authorize,
  collectPaymentMethod,
  createOnramp,
  deleteWalletAddress,
  fulfillKycRequirements,
  getCryptoTokenDisplayData,
  getWalletOwnershipChallenge,
  hasLinkAccount,
  isAuthError,
  isSamsungPaySupported,
  logOut,
  performCheckout,
  presentKycInfoVerification,
  presentTermsAndConditionsIfNeeded,
  presentTermsOfServiceIfNeeded,
  presentUserAttestation,
  refreshLinkAuth,
  registerLinkUser,
  registerWalletAddress,
  retrieveMissingIdentifiers,
  submitIdentifiers,
  submitWalletOwnershipSignature,
  updatePhoneNumber,
  verifyIdentity,
  withLinkAuthRetry,
  CryptoNetwork,
} from '../src';

const get = TurboModuleRegistry.get.bind(TurboModuleRegistry);

const native = {
  configureOnramp: jest.fn(),
  destroyOnramp: jest.fn(),
  hasLinkAccount: jest.fn(),
  onrampAuthorize: jest.fn(),
  authenticateUserWithToken: jest.fn(),
  registerLinkUser: jest.fn(),
  updatePhoneNumber: jest.fn(),
  logout: jest.fn(),
  attachKycInfo: jest.fn(),
  presentKycInfoVerification: jest.fn(),
  presentUserAttestation: jest.fn(),
  verifyIdentity: jest.fn(),
  retrieveMissingIdentifiers: jest.fn(),
  submitIdentifiers: jest.fn(),
  fulfillKycRequirements: jest.fn(),
  presentTermsAndConditionsIfNeeded: jest.fn(),
  presentTermsOfServiceIfNeeded: jest.fn(),
  isSamsungPaySupported: jest.fn(),
  registerWalletAddress: jest.fn(),
  deleteWalletAddress: jest.fn(),
  getWalletOwnershipChallenge: jest.fn(),
  submitWalletOwnershipSignature: jest.fn(),
  collectPaymentMethod: jest.fn(),
  createCryptoPaymentToken: jest.fn(),
  getCryptoTokenDisplayData: jest.fn(),
  performCheckout: jest.fn(),
  provideCheckoutClientSecret: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

let checkoutSecret: string | null | undefined;

function emitCheckoutSecret(onrampSessionId: string): void {
  DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
    onrampSessionId,
  });
}

function client(publishableKey = 'pk_test_onramp'): StripeClient {
  return createStripeClient({ publishableKey });
}

const options = {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' as const },
};

beforeEach(() => {
  Object.values(native).forEach((fn) => fn.mockReset());
  native.configureOnramp.mockResolvedValue({});
  native.destroyOnramp.mockResolvedValue(undefined);
  native.hasLinkAccount.mockResolvedValue({ hasLinkAccount: true });
  native.onrampAuthorize.mockResolvedValue({
    status: 'Consented',
    customerId: 'cus_123',
  });
  native.authenticateUserWithToken.mockResolvedValue({});
  native.registerLinkUser.mockResolvedValue({ customerId: 'cus_new' });
  native.updatePhoneNumber.mockResolvedValue({});
  native.logout.mockResolvedValue({});
  native.attachKycInfo.mockResolvedValue({});
  native.presentKycInfoVerification.mockResolvedValue({ status: 'Confirmed' });
  native.presentUserAttestation.mockResolvedValue({ status: 'Confirmed' });
  native.verifyIdentity.mockResolvedValue({});
  native.retrieveMissingIdentifiers.mockResolvedValue({
    identifiers: [{ type: 'itin', regulation: 'eu_mica' }],
    alternatives: [
      {
        originalMissingIdentifiers: ['itin'],
        alternativeMissingIdentifiers: ['passport'],
      },
    ],
    carfTinRequired: true,
  });
  native.submitIdentifiers.mockResolvedValue({
    completed: false,
    identifiers: [{ type: 'itin', regulation: 'eu_carf' }],
    alternatives: [],
    carfTinRequired: false,
    invalidIdentifiers: ['itin'],
  });
  native.fulfillKycRequirements.mockResolvedValue({ status: 'Submitted' });
  native.presentTermsAndConditionsIfNeeded.mockResolvedValue({
    status: 'Accepted',
  });
  native.presentTermsOfServiceIfNeeded.mockResolvedValue({
    status: 'NotRequired',
  });
  native.isSamsungPaySupported.mockResolvedValue(false);
  native.registerWalletAddress.mockResolvedValue({});
  native.deleteWalletAddress.mockResolvedValue({});
  native.getWalletOwnershipChallenge.mockResolvedValue({
    challenge: {
      challengeId: 'ch_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      message: 'sign-me',
      expiresAt: '2027-01-01T00:00:00Z',
    },
  });
  native.submitWalletOwnershipSignature.mockResolvedValue({
    consumerWallet: {
      id: 'cw_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      verifiedOwnership: true,
    },
  });
  native.collectPaymentMethod.mockResolvedValue({
    displayData: {
      icon: 'data:image/png;base64,abc',
      label: 'Link',
      sublabel: 'Visa Credit •••• 4242',
      type: 'Card',
    },
  });
  native.createCryptoPaymentToken.mockResolvedValue({
    cryptoPaymentToken: 'cpt_1',
  });
  native.getCryptoTokenDisplayData.mockResolvedValue({
    displayData: {
      icon: 'data:image/png;base64,abc',
      label: 'Visa',
      type: 'Card',
    },
  });
  checkoutSecret = undefined;
  native.provideCheckoutClientSecret.mockImplementation(
    (secret: string | null) => {
      checkoutSecret = secret;
    }
  );
  native.performCheckout.mockImplementation(async () => {
    emitCheckoutSecret('cos_1');
    await Promise.resolve();
    await Promise.resolve();
    if (checkoutSecret == null) {
      return {
        error: {
          code: 'Failed',
          message: 'Failed to provide checkout client secret',
        },
      };
    }
    return {};
  });
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(((name: string) => {
    if (name === 'OnrampSdk') {
      return native;
    }
    return get(name);
  }) as typeof TurboModuleRegistry.get);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('createOnramp', () => {
  it('configures native with the call client and does not keep getAuthIntentId', async () => {
    const stripe = client();
    const getAuthIntentId = jest.fn(async () => 'lai_1');
    const session = await createOnramp(stripe, { ...options, getAuthIntentId });
    expect(session.status).toBe('ready');
    expect(native.configureOnramp).toHaveBeenCalledWith(options, {
      publishableKey: 'pk_test_onramp',
    });
    expect(
      native.configureOnramp.mock.calls[0][0].getAuthIntentId
    ).toBeUndefined();
    await session.destroy();
    expect(session.status).toBe('destroyed');
    expect(native.destroyOnramp).toHaveBeenCalled();
  });

  it('throws when the client is missing', async () => {
    await expect(
      createOnramp(null as unknown as StripeClient, options)
    ).rejects.toMatchObject({ message: 'A StripeClient is required.' });
    expect(native.configureOnramp).not.toHaveBeenCalled();
  });

  it('throws native configure errors', async () => {
    native.configureOnramp.mockResolvedValue({
      error: { code: 'Failed', message: 'configure failed' },
    });
    await expect(createOnramp(client(), options)).rejects.toBeInstanceOf(
      FailedError
    );
  });

  it('ends the previous session when a new one is created', async () => {
    const first = await createOnramp(client('pk_one'), options);
    const second = await createOnramp(client('pk_two'), options);
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    await expect(hasLinkAccount(first, 'a@example.com')).rejects.toMatchObject({
      message: 'This Onramp session was destroyed.',
    });
    await expect(hasLinkAccount(second, 'a@example.com')).resolves.toBe(true);
  });

  it('fails a second create while one is being created', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.configureOnramp.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const first = createOnramp(client(), options);
    await expect(createOnramp(client(), options)).rejects.toMatchObject({
      message: 'An Onramp session is already being created.',
    });
    release({});
    await first;
  });
});

describe('session calls', () => {
  it('returns the lookup, consented authorize, customer id, and void calls', async () => {
    const session = await createOnramp(client(), options);
    await expect(hasLinkAccount(session, 'jane@example.com')).resolves.toBe(
      true
    );
    await expect(authorize(session, 'lai_1')).resolves.toEqual({
      status: 'consented',
      customerId: 'cus_123',
    });
    native.onrampAuthorize.mockResolvedValueOnce({ status: 'Denied' });
    await expect(authorize(session, 'lai_2')).resolves.toEqual({
      status: 'denied',
    });
    await expect(
      authenticateUserWithToken(session, 'latcs_1')
    ).resolves.toBeUndefined();
    await expect(
      registerLinkUser(session, {
        email: 'jane@example.com',
        phone: '+12125551234',
        country: 'US',
      })
    ).resolves.toBe('cus_new');
    await expect(
      updatePhoneNumber(session, '+12125551234')
    ).resolves.toBeUndefined();
    await expect(logOut(session)).resolves.toBeUndefined();
  });

  it('throws when native returns an error or an unexpected shape', async () => {
    const session = await createOnramp(client(), options);
    native.hasLinkAccount.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'lookup failed' },
    });
    await expect(
      hasLinkAccount(session, 'jane@example.com')
    ).rejects.toMatchObject({ message: 'lookup failed' });
    native.hasLinkAccount.mockResolvedValueOnce({});
    await expect(
      hasLinkAccount(session, 'jane@example.com')
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.hasLinkAccount.mockRejectedValueOnce(new Error('lookup boom'));
    await expect(
      hasLinkAccount(session, 'jane@example.com')
    ).rejects.toMatchObject({ message: 'lookup boom' });
    native.onrampAuthorize.mockRejectedValueOnce(new Error('authorize boom'));
    await expect(authorize(session, 'lai_1')).rejects.toMatchObject({
      message: 'authorize boom',
    });
    native.onrampAuthorize.mockResolvedValueOnce({ status: 'Consented' });
    await expect(authorize(session, 'lai_1')).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.authenticateUserWithToken.mockRejectedValueOnce(
      new Error('token boom')
    );
    await expect(
      authenticateUserWithToken(session, 'latcs')
    ).rejects.toMatchObject({ message: 'token boom' });
    native.updatePhoneNumber.mockRejectedValueOnce(new Error('phone boom'));
    await expect(updatePhoneNumber(session, '+1')).rejects.toMatchObject({
      message: 'phone boom',
    });
    native.logout.mockRejectedValueOnce(new Error('logout boom'));
    await expect(logOut(session)).rejects.toMatchObject({
      message: 'logout boom',
    });
    native.registerLinkUser.mockResolvedValueOnce({});
    await expect(
      registerLinkUser(session, {
        email: 'jane@example.com',
        phone: '+1',
        country: 'US',
      })
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.registerLinkUser.mockRejectedValueOnce(new Error('register boom'));
    await expect(
      registerLinkUser(session, {
        email: 'jane@example.com',
        phone: '+1',
        country: 'US',
      })
    ).rejects.toMatchObject({ message: 'register boom' });
    native.configureOnramp.mockRejectedValueOnce(new Error('configure boom'));
    await expect(createOnramp(client(), options)).rejects.toMatchObject({
      message: 'configure boom',
    });
  });

  it('refreshes Link auth from the session getter', async () => {
    const getAuthIntentId = jest.fn(async () => 'lai_fresh');
    const session = await createOnramp(client(), {
      ...options,
      getAuthIntentId,
    });
    await expect(refreshLinkAuth(session)).resolves.toEqual({
      status: 'consented',
      customerId: 'cus_123',
    });
    expect(getAuthIntentId).toHaveBeenCalledTimes(1);
    expect(native.onrampAuthorize).toHaveBeenCalledWith('lai_fresh');
  });

  it('throws when refresh has no getAuthIntentId', async () => {
    const session = await createOnramp(client(), options);
    await expect(refreshLinkAuth(session)).rejects.toMatchObject({
      message:
        'refreshLinkAuth requires getAuthIntentId on the Onramp session.',
    });
  });

  it('retries once after an auth error and stops when refresh is denied', async () => {
    const getAuthIntentId = jest.fn(async () => 'lai_fresh');
    const session = await createOnramp(client(), {
      ...options,
      getAuthIntentId,
    });
    const authError = Object.assign(new FailedError('expired'), {
      stripeErrorCode: 'consumer_session_expired',
    });
    const fn = jest
      .fn()
      .mockRejectedValueOnce(authError)
      .mockResolvedValueOnce('ok');
    await expect(withLinkAuthRetry(session, fn)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);

    native.onrampAuthorize.mockResolvedValueOnce({ status: 'Denied' });
    const denied = jest.fn().mockRejectedValue(authError);
    await expect(withLinkAuthRetry(session, denied)).rejects.toMatchObject({
      message: 'Link authorization was denied.',
    });
    expect(denied).toHaveBeenCalledTimes(1);

    const other = jest.fn().mockRejectedValue(new FailedError('nope'));
    await expect(withLinkAuthRetry(session, other)).rejects.toMatchObject({
      message: 'nope',
    });
  });
});

const requirements = {
  identifiers: [{ type: 'itin', regulation: 'eu_mica' as const }],
  alternatives: [
    {
      originalMissingIdentifiers: ['itin'],
      alternativeMissingIdentifiers: ['passport'],
    },
  ],
  carfTinRequired: true,
};

describe('kyc calls', () => {
  it('maps each KYC result and keeps a partial address', async () => {
    const session = await createOnramp(client(), options);
    const kycInfo = {
      firstName: 'Jane',
      lastName: 'Doe',
      address: {
        city: 'New York',
        country: 'US',
        line1: '',
        line2: undefined,
        postalCode: '10001',
      },
    };
    await expect(attachKycInfo(session, kycInfo)).resolves.toBeUndefined();
    expect(native.attachKycInfo).toHaveBeenCalledWith(kycInfo);

    await expect(presentKycInfoVerification(session)).resolves.toEqual({
      status: 'confirmed',
    });
    expect(native.presentKycInfoVerification).toHaveBeenCalledWith(null);

    native.presentKycInfoVerification
      .mockResolvedValueOnce({ status: 'UpdateAddress' })
      .mockResolvedValueOnce({ status: 'Confirmed' });
    const pending = await presentKycInfoVerification(session);
    expect(pending.status).toBe('updateAddress');
    if (pending.status !== 'updateAddress') {
      throw new Error('expected updateAddress');
    }
    await expect(
      pending.updateAddress({
        city: 'New York',
        country: 'US',
        line1: '',
        postalCode: '10001',
      })
    ).resolves.toEqual({ status: 'confirmed' });
    expect(native.presentKycInfoVerification).toHaveBeenLastCalledWith({
      city: 'New York',
      country: 'US',
      line1: '',
      postalCode: '10001',
    });

    await expect(presentUserAttestation(session)).resolves.toBeUndefined();
    await expect(verifyIdentity(session)).resolves.toBeUndefined();
    await expect(retrieveMissingIdentifiers(session)).resolves.toEqual(
      requirements
    );
    await expect(
      submitIdentifiers(session, [{ type: 'itin', value: '000000000' }])
    ).resolves.toEqual({
      completed: false,
      identifiers: [{ type: 'itin', regulation: 'eu_carf' }],
      alternatives: [],
      carfTinRequired: false,
      invalidIdentifiers: ['itin'],
    });

    await expect(fulfillKycRequirements(session)).resolves.toEqual({
      status: 'submitted',
    });
    native.fulfillKycRequirements.mockResolvedValueOnce({
      status: 'PendingVerification',
    });
    await expect(fulfillKycRequirements(session)).resolves.toEqual({
      status: 'pendingVerification',
    });
    native.fulfillKycRequirements.mockResolvedValueOnce({
      status: 'NotRequired',
    });
    await expect(fulfillKycRequirements(session)).resolves.toEqual({
      status: 'notRequired',
    });

    await expect(presentTermsAndConditionsIfNeeded(session)).resolves.toEqual({
      status: 'accepted',
    });
    native.presentTermsAndConditionsIfNeeded.mockResolvedValueOnce({
      status: 'NotRequired',
    });
    await expect(presentTermsAndConditionsIfNeeded(session)).resolves.toEqual({
      status: 'notRequired',
    });
    await expect(presentTermsOfServiceIfNeeded(session)).resolves.toEqual({
      status: 'notRequired',
    });
    native.presentTermsOfServiceIfNeeded.mockResolvedValueOnce({
      status: 'Accepted',
    });
    await expect(presentTermsOfServiceIfNeeded(session)).resolves.toEqual({
      status: 'accepted',
    });
  });

  it('throws native KYC errors and unexpected shapes', async () => {
    const session = await createOnramp(client(), options);
    native.attachKycInfo.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'kyc failed' },
    });
    await expect(
      attachKycInfo(session, { firstName: 'Jane' })
    ).rejects.toMatchObject({ message: 'kyc failed' });
    native.attachKycInfo.mockRejectedValueOnce(new Error('attach boom'));
    await expect(
      attachKycInfo(session, { firstName: 'Jane' })
    ).rejects.toMatchObject({ message: 'attach boom' });

    native.presentKycInfoVerification.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'cancelled' },
    });
    await expect(presentKycInfoVerification(session)).rejects.toMatchObject({
      message: 'cancelled',
    });
    native.presentKycInfoVerification.mockResolvedValueOnce({ status: 'Nope' });
    await expect(presentKycInfoVerification(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });

    native.presentUserAttestation.mockResolvedValueOnce({ status: 'Nope' });
    await expect(presentUserAttestation(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.verifyIdentity.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'id cancelled' },
    });
    await expect(verifyIdentity(session)).rejects.toMatchObject({
      message: 'id cancelled',
    });

    native.retrieveMissingIdentifiers.mockResolvedValueOnce({});
    await expect(retrieveMissingIdentifiers(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.retrieveMissingIdentifiers.mockResolvedValueOnce({
      identifiers: [{ type: 1, regulation: 'eu_mica' }],
      alternatives: [],
      carfTinRequired: false,
    });
    await expect(retrieveMissingIdentifiers(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.retrieveMissingIdentifiers.mockResolvedValueOnce({
      identifiers: [],
      alternatives: [{ originalMissingIdentifiers: [1] }],
      carfTinRequired: false,
    });
    await expect(retrieveMissingIdentifiers(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.retrieveMissingIdentifiers.mockResolvedValueOnce({
      identifiers: [],
      alternatives: 'nope',
      carfTinRequired: false,
    });
    await expect(retrieveMissingIdentifiers(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });

    native.submitIdentifiers.mockResolvedValueOnce({
      completed: true,
      identifiers: [],
      alternatives: [],
      carfTinRequired: false,
    });
    await expect(submitIdentifiers(session, [])).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.submitIdentifiers.mockResolvedValueOnce({
      identifiers: [],
      alternatives: [],
      carfTinRequired: false,
      invalidIdentifiers: [],
    });
    await expect(submitIdentifiers(session, [])).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });

    native.fulfillKycRequirements.mockResolvedValueOnce({ status: 'Nope' });
    await expect(fulfillKycRequirements(session)).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.presentTermsAndConditionsIfNeeded.mockResolvedValueOnce({
      status: 'Nope',
    });
    await expect(
      presentTermsAndConditionsIfNeeded(session)
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.presentTermsOfServiceIfNeeded.mockRejectedValueOnce(
      new Error('terms boom')
    );
    await expect(presentTermsOfServiceIfNeeded(session)).rejects.toMatchObject({
      message: 'terms boom',
    });
  });

  it('throws when a KYC call runs on a destroyed session', async () => {
    const session = await createOnramp(client(), options);
    await session.destroy();
    await expect(
      attachKycInfo(session, { firstName: 'Jane' })
    ).rejects.toMatchObject({
      message: 'This Onramp session was destroyed.',
    });
  });
});

const displayData = {
  icon: 'data:image/png;base64,abc',
  label: 'Link',
  sublabel: 'Visa Credit •••• 4242',
  type: 'Card' as const,
};

describe('wallet and payment calls', () => {
  it('registers, deletes, and proves a wallet, and collects a card', async () => {
    const session = await createOnramp(client(), options);
    await expect(isSamsungPaySupported(session)).resolves.toBe(false);
    await expect(
      registerWalletAddress(session, {
        walletAddress: '0xabc',
        network: CryptoNetwork.ethereum,
      })
    ).resolves.toBeUndefined();
    expect(native.registerWalletAddress).toHaveBeenCalledWith(
      '0xabc',
      'ethereum'
    );
    await expect(deleteWalletAddress(session, 'cw_1')).resolves.toBeUndefined();
    await expect(
      getWalletOwnershipChallenge(session, {
        walletAddress: '0xabc',
        network: CryptoNetwork.ethereum,
      })
    ).resolves.toEqual({
      challengeId: 'ch_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      message: 'sign-me',
      expiresAt: '2027-01-01T00:00:00Z',
    });
    await expect(
      submitWalletOwnershipSignature(session, 'ch_1', 'sig')
    ).resolves.toEqual({
      id: 'cw_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      verifiedOwnership: true,
    });

    const collected = await collectPaymentMethod(session, 'Card');
    expect(collected.displayData).toEqual(displayData);
    await expect(collected.createCryptoPaymentToken()).resolves.toBe('cpt_1');

    native.collectPaymentMethod.mockResolvedValueOnce({
      displayData: {
        icon: 'data:image/png;base64,abc',
        label: 'Apple Pay',
        type: 'ApplePay',
      },
      kycInfo: { firstName: 'Jane', email: 'jane@example.com' },
    });
    const platform = await collectPaymentMethod(session, 'PlatformPay', {
      applePay: {
        merchantCountryCode: 'US',
        currencyCode: 'USD',
        cartItems: [
          { label: 'Example', amount: '1.00', paymentType: 'Immediate' },
        ],
      },
    });
    expect(platform.kycInfo).toEqual({
      firstName: 'Jane',
      email: 'jane@example.com',
    });
    expect(native.collectPaymentMethod).toHaveBeenLastCalledWith(
      'PlatformPay',
      {
        applePay: {
          merchantCountryCode: 'US',
          currencyCode: 'USD',
          cartItems: [
            { label: 'Example', amount: '1.00', paymentType: 'Immediate' },
          ],
        },
      }
    );

    await expect(
      getCryptoTokenDisplayData(session, {
        card: { brand: 'visa', funding: 'credit', last4: '4242' },
      })
    ).resolves.toEqual({
      icon: 'data:image/png;base64,abc',
      label: 'Visa',
      type: 'Card',
    });
  });

  it('throws native wallet and payment errors and unexpected shapes', async () => {
    const session = await createOnramp(client(), options);
    native.isSamsungPaySupported.mockRejectedValueOnce(
      new Error('samsung boom')
    );
    await expect(isSamsungPaySupported(session)).rejects.toMatchObject({
      message: 'samsung boom',
    });
    native.registerWalletAddress.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'wallet failed' },
    });
    await expect(
      registerWalletAddress(session, {
        walletAddress: '0xabc',
        network: CryptoNetwork.ethereum,
      })
    ).rejects.toMatchObject({ message: 'wallet failed' });
    native.getWalletOwnershipChallenge.mockResolvedValueOnce({});
    await expect(
      getWalletOwnershipChallenge(session, {
        walletAddress: '0xabc',
        network: CryptoNetwork.ethereum,
      })
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.submitWalletOwnershipSignature.mockResolvedValueOnce({
      consumerWallet: { id: 'cw_1' },
    });
    await expect(
      submitWalletOwnershipSignature(session, 'ch_1', 'sig')
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.collectPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'cancelled' },
    });
    await expect(collectPaymentMethod(session, 'Card')).rejects.toMatchObject({
      message: 'cancelled',
    });
    native.collectPaymentMethod.mockResolvedValueOnce({
      displayData: { icon: 'x', label: 'y', type: 'Nope' },
    });
    await expect(collectPaymentMethod(session, 'Card')).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.createCryptoPaymentToken.mockResolvedValueOnce({});
    const collected = await collectPaymentMethod(session, 'BankAccount');
    await expect(collected.createCryptoPaymentToken()).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
    native.getCryptoTokenDisplayData.mockResolvedValueOnce({});
    await expect(
      getCryptoTokenDisplayData(session, {
        us_bank_account: { last4: '6789' },
      })
    ).rejects.toMatchObject({
      message: 'The operation failed for an unknown reason',
    });
  });
});

describe('performCheckout', () => {
  it('asks for the client secret once and answers once', async () => {
    const session = await createOnramp(client(), options);
    const getCheckoutClientSecret = jest.fn(async (sessionId: string) => {
      expect(sessionId).toBe('cos_1');
      return 'cs_1';
    });
    await expect(
      performCheckout(session, 'cos_1', getCheckoutClientSecret)
    ).resolves.toBeUndefined();
    expect(getCheckoutClientSecret).toHaveBeenCalledTimes(1);
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('cs_1');
  });

  it('answers with nothing when the handler throws', async () => {
    const session = await createOnramp(client(), options);
    await expect(
      performCheckout(session, 'cos_1', async () => {
        throw new Error('secret failed');
      })
    ).rejects.toMatchObject({
      message: 'Failed to provide checkout client secret',
    });
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
  });

  it('answers with nothing when the session ends while native waits', async () => {
    const session = await createOnramp(client(), options);
    let release: (value: unknown) => void = () => undefined;
    native.performCheckout.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    let releaseSecret: (value: string) => void = () => undefined;
    const checkout = performCheckout(
      session,
      'cos_1',
      () =>
        new Promise((resolve) => {
          releaseSecret = resolve;
        })
    );
    await Promise.resolve();
    await Promise.resolve();
    emitCheckoutSecret('cos_1');
    await session.destroy();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
    releaseSecret('cs_late');
    release({
      error: {
        code: 'Failed',
        message: 'Failed to provide checkout client secret',
      },
    });
    await expect(checkout).rejects.toMatchObject({
      message: 'Failed to provide checkout client secret',
    });
  });

  it('does not let a late handler answer the next checkout', async () => {
    const first = await createOnramp(client(), options);
    let releaseFirst: (value: unknown) => void = () => undefined;
    native.performCheckout.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseFirst = resolve;
        })
    );
    let releaseSecret: (value: string) => void = () => undefined;
    const checkoutA = performCheckout(
      first,
      'cos_a',
      () =>
        new Promise((resolve) => {
          releaseSecret = resolve;
        })
    );
    await Promise.resolve();
    await Promise.resolve();
    emitCheckoutSecret('cos_a');
    await first.destroy();
    releaseFirst({
      error: {
        code: 'Failed',
        message: 'Failed to provide checkout client secret',
      },
    });
    await expect(checkoutA).rejects.toMatchObject({
      message: 'Failed to provide checkout client secret',
    });

    const second = await createOnramp(client(), options);
    native.provideCheckoutClientSecret.mockClear();
    checkoutSecret = undefined;
    let releaseB: (value: unknown) => void = () => undefined;
    native.performCheckout.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseB = resolve;
        })
    );
    let releaseSecretB: (value: string) => void = () => undefined;
    const checkoutB = performCheckout(
      second,
      'cos_b',
      () =>
        new Promise((resolve) => {
          releaseSecretB = resolve;
        })
    );
    await Promise.resolve();
    await Promise.resolve();
    emitCheckoutSecret('cos_b');
    releaseSecret('cs_late');
    await Promise.resolve();
    await Promise.resolve();
    expect(native.provideCheckoutClientSecret).not.toHaveBeenCalled();
    releaseSecretB('cs_b');
    await Promise.resolve();
    await Promise.resolve();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('cs_b');
    releaseB({});
    await expect(checkoutB).resolves.toBeUndefined();
  });

  it('answers with nothing when the session ends before native asks', async () => {
    const session = await createOnramp(client(), options);
    let release: (value: unknown) => void = () => undefined;
    native.performCheckout.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const checkout = performCheckout(session, 'cos_1', async () => 'cs_1');
    await Promise.resolve();
    await Promise.resolve();
    await session.destroy();
    expect(native.provideCheckoutClientSecret).not.toHaveBeenCalled();
    emitCheckoutSecret('cos_1');
    await Promise.resolve();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
    release({
      error: {
        code: 'Failed',
        message: 'Failed to provide checkout client secret',
      },
    });
    await expect(checkout).rejects.toMatchObject({
      message: 'Failed to provide checkout client secret',
    });
  });

  it('fails a second checkout while one runs', async () => {
    const session = await createOnramp(client(), options);
    let release: (value: unknown) => void = () => undefined;
    native.performCheckout.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const first = performCheckout(session, 'cos_1', async () => 'cs_1');
    await expect(
      performCheckout(session, 'cos_2', async () => 'cs_2')
    ).rejects.toMatchObject({
      message: 'An Onramp checkout is already in progress.',
    });
    release({});
    await first;
  });

  it('throws native checkout errors', async () => {
    const session = await createOnramp(client(), options);
    native.performCheckout.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'checkout cancelled' },
    });
    await expect(
      performCheckout(session, 'cos_1', async () => 'cs_1')
    ).rejects.toMatchObject({ message: 'checkout cancelled' });
  });
});

describe('isAuthError', () => {
  it('reads stripeErrorCode and apiErrorCode', () => {
    expect(isAuthError({ stripeErrorCode: 'consumer_session_expired' })).toBe(
      true
    );
    expect(
      isAuthError({ apiErrorCode: 'consumer_session_credentials_invalid' })
    ).toBe(true);
    expect(isAuthError({ stripeErrorCode: 'card_declined' })).toBe(false);
    expect(isAuthError(null)).toBe(false);
    expect(isAuthError('expired')).toBe(false);
  });
});

describe('native module', () => {
  it('throws when the native module is missing', async () => {
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
    await expect(createOnramp(client(), options)).rejects.toMatchObject({
      message:
        "Onramp module is not available. Install '@stripe/react-native-onramp'.",
    });
  });

  it('throws on web', async () => {
    const { Platform } = require('react-native');
    const previous = Platform.OS;
    Platform.OS = 'web';
    try {
      await expect(createOnramp(client(), options)).rejects.toMatchObject({
        code: 'WebUnsupported',
      });
    } finally {
      Platform.OS = previous;
    }
  });
});
