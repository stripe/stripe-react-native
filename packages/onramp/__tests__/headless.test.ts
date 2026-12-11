import { DeviceEventEmitter, Platform } from 'react-native';
import {
  CanceledError,
  createStripeClient,
  FailedError,
  installStripeClient,
  StripeError,
  StripeWebUnsupportedError,
} from '@stripe/react-native-core';
import {
  attachKycInfo,
  authenticateUserWithToken,
  authorize,
  collectPaymentMethod,
  createOnramp,
  CryptoNetwork,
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
  type CreateOnrampOptions,
  type OnrampSession,
} from '../src';
import { authError, flush, native, resetNative } from '../testing/native';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const client = createStripeClient({ publishableKey: 'pk_test' });
const options = {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' as const },
};

async function session(
  getAuthIntentId?: () => Promise<string>
): Promise<OnrampSession> {
  return createOnramp(client, { ...options, getAuthIntentId });
}

beforeEach(() => {
  install.mockClear();
  resetNative();
});

describe('createOnramp', () => {
  it('configures the coordinator with the call client and without the getter', async () => {
    const getAuthIntentId = jest.fn(async () => 'lai_1');
    const onramp = await session(getAuthIntentId);
    expect(native.configureOnramp).toHaveBeenCalledWith(options, {
      publishableKey: 'pk_test',
    });
    expect(install).not.toHaveBeenCalled();
    expect(native.initialise).not.toHaveBeenCalled();
    expect(onramp.status).toBe('ready');
    expect(Object.isFrozen(onramp)).toBe(true);
  });

  it('does not install another client as the process client', async () => {
    const other = createStripeClient({ publishableKey: 'pk_other' });
    await createOnramp(other, options);
    expect(install).not.toHaveBeenCalled();
    expect(native.initialise).not.toHaveBeenCalled();
    expect(native.configureOnramp).toHaveBeenCalledWith(options, {
      publishableKey: 'pk_other',
    });
  });

  it('passes card brand acceptance through to native configure', async () => {
    const configured: CreateOnrampOptions = {
      ...options,
      linkCardBrandAcceptance: {
        filter: 'disallowed',
        brands: ['amex', 'discover'],
      },
      googlePayCardBrandAcceptance: {
        filter: 'allowed',
        brands: ['visa'],
      },
    };
    await createOnramp(client, configured);
    expect(native.configureOnramp).toHaveBeenCalledWith(configured, {
      publishableKey: 'pk_test',
    });
  });

  it('passes the client stripeAccountId to the native configure', async () => {
    const connected = createStripeClient({
      publishableKey: 'pk_connected',
      stripeAccountId: 'acct_onramp',
    });
    await createOnramp(connected, options);
    expect(native.configureOnramp).toHaveBeenCalledWith(options, {
      publishableKey: 'pk_connected',
      stripeAccountId: 'acct_onramp',
    });
  });

  it('surfaces a native client_mismatch', async () => {
    native.configureOnramp.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message: 'Onramp can only use the installed Stripe client.',
      },
    });
    const other = createStripeClient({ publishableKey: 'pk_other' });
    await expect(createOnramp(other, options)).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Onramp can only use the installed Stripe client.',
    });
    expect(install).not.toHaveBeenCalled();
  });

  it('destroys the previous session before a configure that fails', async () => {
    const first = await session();
    native.configureOnramp.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad appearance' },
    });
    await expect(session()).rejects.toThrow('Bad appearance');
    expect(first.status).toBe('destroyed');
    await expect(hasLinkAccount(first, 'a@b.c')).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
  });

  it('throws StripeError when configuration fails', async () => {
    native.configureOnramp.mockResolvedValue({
      error: { code: 'Failed', message: 'Bad appearance' },
    });
    await expect(session()).rejects.toEqual(new FailedError('Bad appearance'));
  });

  it('maps a native rejection and a null resolution', async () => {
    native.configureOnramp.mockRejectedValueOnce({
      code: 'Canceled',
      message: 'nope',
    });
    await expect(session()).rejects.toBeInstanceOf(CanceledError);
    native.configureOnramp.mockResolvedValueOnce(null);
    await expect(session()).resolves.toMatchObject({ status: 'ready' });
  });

  it('throws when the native module is missing', async () => {
    resetNative(false);
    await expect(session()).rejects.toThrow(
      'The Onramp native module is not available. Install @stripe/react-native-onramp in the app and rebuild it.'
    );
  });

  it('is unsupported on web', async () => {
    const os = Platform.OS;
    Platform.OS = 'web';
    try {
      await expect(session()).rejects.toBeInstanceOf(StripeWebUnsupportedError);
    } finally {
      Platform.OS = os;
    }
  });

  it('destroys the previous session', async () => {
    const first = await session();
    const second = await session();
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    await expect(hasLinkAccount(first, 'a@b.c')).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
    await second.destroy();
    await second.destroy();
    expect(second.status).toBe('destroyed');
  });

  it('configures one session at a time, in call order', async () => {
    const finishers: Array<(value: object) => void> = [];
    native.configureOnramp.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishers.push(resolve);
        })
    );
    const first = session();
    const second = session();
    await flush();
    expect(native.configureOnramp).toHaveBeenCalledTimes(1);

    finishers[0]!({});
    const older = await first;
    await flush();
    expect(native.configureOnramp).toHaveBeenCalledTimes(2);
    finishers[1]!({});
    const newer = await second;

    expect(older.status).toBe('destroyed');
    expect(newer.status).toBe('ready');
  });

  it('runs the next session after a failed one', async () => {
    native.configureOnramp.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad appearance' },
    });
    const failed = session();
    const next = session();
    await expect(failed).rejects.toThrow('Bad appearance');
    await expect(next).resolves.toMatchObject({ status: 'ready' });
  });

  it('rejects a value that is not a session', async () => {
    await expect(
      hasLinkAccount({ status: 'ready', destroy: async () => {} }, 'a@b.c')
    ).rejects.toThrow('Expected an Onramp session');
  });
});

describe('Link auth', () => {
  it('looks up a Link account', async () => {
    const onramp = await session();
    await expect(hasLinkAccount(onramp, 'jane@example.com')).resolves.toBe(
      true
    );
    native.hasLinkAccount.mockResolvedValue({ hasLinkAccount: false });
    await expect(hasLinkAccount(onramp, 'jane@example.com')).resolves.toBe(
      false
    );
    expect(native.hasLinkAccount).toHaveBeenCalledWith('jane@example.com');
  });

  it('maps authorize resolutions to lowercase', async () => {
    const onramp = await session();
    await expect(authorize(onramp, 'lai_1')).resolves.toEqual({
      status: 'consented',
      customerId: 'crc_1',
    });
    native.onrampAuthorize.mockResolvedValue({ status: 'Denied' });
    await expect(authorize(onramp, 'lai_1')).resolves.toEqual({
      status: 'denied',
    });
    native.onrampAuthorize.mockResolvedValue({ status: 'Consented' });
    await expect(authorize(onramp, 'lai_1')).rejects.toThrow(
      'Unexpected authorize status: Consented'
    );
    native.onrampAuthorize.mockResolvedValue({
      error: { code: 'Canceled', message: 'Canceled' },
    });
    await expect(authorize(onramp, 'lai_1')).rejects.toBeInstanceOf(
      CanceledError
    );
  });

  it('refreshes Link auth with the bound getter', async () => {
    const getAuthIntentId = jest.fn(async () => 'lai_2');
    const onramp = await session(getAuthIntentId);
    await expect(refreshLinkAuth(onramp)).resolves.toEqual({
      status: 'consented',
      customerId: 'crc_1',
    });
    expect(native.onrampAuthorize).toHaveBeenCalledWith('lai_2');
    await expect(refreshLinkAuth(await session())).rejects.toThrow(
      'refreshLinkAuth requires getAuthIntentId'
    );
  });

  it('authenticates, registers, updates the phone, and logs out', async () => {
    const onramp = await session();
    await authenticateUserWithToken(onramp, 'latc_1');
    expect(native.authenticateUserWithToken).toHaveBeenCalledWith('latc_1');
    const info = { email: 'a@b.c', phone: '+1', country: 'US' };
    await expect(registerLinkUser(onramp, info)).resolves.toBe('crc_1');
    expect(native.registerLinkUser).toHaveBeenCalledWith(info);
    native.registerLinkUser.mockResolvedValue({});
    await expect(registerLinkUser(onramp, info)).rejects.toThrow(
      'Missing crypto customer id'
    );
    await updatePhoneNumber(onramp, '+12125551234');
    expect(native.updatePhoneNumber).toHaveBeenCalledWith('+12125551234');
    await logOut(onramp);
    expect(native.logout).toHaveBeenCalled();
    expect(onramp.status).toBe('destroyed');
    await expect(hasLinkAccount(onramp, 'a@b.c')).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
  });

  it('surfaces client_mismatch from iOS authenticateUserWithToken', async () => {
    const onramp = await session();
    native.authenticateUserWithToken.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message:
          'authenticateUserWithToken on iOS can only use the installed Stripe client.',
      },
    });
    await expect(
      authenticateUserWithToken(onramp, 'latc_other')
    ).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message:
        'authenticateUserWithToken on iOS can only use the installed Stripe client.',
    });
    expect(onramp.status).toBe('ready');
  });

  it('destroys the session when logout fails', async () => {
    const onramp = await session();
    native.logout.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'network' },
    });
    await expect(logOut(onramp)).rejects.toThrow('network');
    expect(onramp.status).toBe('destroyed');
    await expect(authenticateUserWithToken(onramp, 'latc_1')).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
  });
});

describe('isAuthError', () => {
  it('recognizes the Link session codes', () => {
    expect(
      isAuthError(
        new FailedError('x', { stripeErrorCode: 'consumer_session_expired' })
      )
    ).toBe(true);
    expect(
      isAuthError({ apiErrorCode: 'consumer_session_credentials_invalid' })
    ).toBe(true);
    expect(
      isAuthError(new FailedError('x', { stripeErrorCode: 'other' }))
    ).toBe(false);
    expect(isAuthError(new FailedError('x'))).toBe(false);
    expect(isAuthError(null)).toBe(false);
    expect(isAuthError('consumer_session_expired')).toBe(false);
  });
});

describe('withLinkAuthRetry', () => {
  it('refreshes once and retries once after an auth error', async () => {
    const getAuthIntentId = jest.fn(async () => 'lai_3');
    const onramp = await session(getAuthIntentId);
    native.attachKycInfo
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce(authError);
    const run = jest.fn(() => attachKycInfo(onramp, { firstName: 'Jane' }));
    const failure = await withLinkAuthRetry(onramp, run).catch((e) => e);
    expect(isAuthError(failure)).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    expect(getAuthIntentId).toHaveBeenCalledTimes(1);
    expect(native.onrampAuthorize).toHaveBeenCalledTimes(1);

    run.mockClear();
    native.attachKycInfo.mockResolvedValueOnce(authError);
    await expect(withLinkAuthRetry(onramp, run)).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rethrows the auth error when the refresh is denied', async () => {
    const onramp = await session(async () => 'lai_4');
    native.onrampAuthorize.mockResolvedValue({ status: 'Denied' });
    const run = jest.fn(async () => {
      throw new FailedError('expired', {
        stripeErrorCode: 'consumer_session_expired',
      });
    });
    await expect(withLinkAuthRetry(onramp, run)).rejects.toThrow('expired');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('propagates other errors and unbound sessions without refreshing', async () => {
    const bound = await session(async () => 'lai_5');
    await expect(
      withLinkAuthRetry(bound, async () => {
        throw new FailedError('other');
      })
    ).rejects.toThrow('other');
    const unbound = await session();
    await expect(
      withLinkAuthRetry(unbound, async () => {
        throw new FailedError('expired', {
          stripeErrorCode: 'consumer_session_expired',
        });
      })
    ).rejects.toThrow('expired');
    expect(native.onrampAuthorize).not.toHaveBeenCalled();
  });

  it('returns the first result without refreshing', async () => {
    const onramp = await session(async () => 'lai_6');
    await expect(withLinkAuthRetry(onramp, async () => 7)).resolves.toBe(7);
  });

  it('keeps the original auth error when the session is destroyed during fn', async () => {
    const onramp = await session(async () => 'lai_7');
    const authFailure = new FailedError('expired', {
      stripeErrorCode: 'consumer_session_expired',
    });
    await expect(
      withLinkAuthRetry(onramp, async () => {
        await onramp.destroy();
        throw authFailure;
      })
    ).rejects.toBe(authFailure);
    expect(native.onrampAuthorize).not.toHaveBeenCalled();
  });
});

describe('KYC', () => {
  it('attaches KYC info', async () => {
    const onramp = await session();
    await attachKycInfo(onramp, { firstName: 'Jane' });
    expect(native.attachKycInfo).toHaveBeenCalledWith({ firstName: 'Jane' });
  });

  it('presents verification and follows updateAddress', async () => {
    const onramp = await session();
    await expect(presentKycInfoVerification(onramp)).resolves.toEqual({
      status: 'confirmed',
    });
    expect(native.presentKycInfoVerification).toHaveBeenCalledWith(null);
    native.presentKycInfoVerification.mockResolvedValueOnce({
      status: 'UpdateAddress',
    });
    const result = await presentKycInfoVerification(onramp);
    if (result.status !== 'updateAddress') {
      throw new Error('expected updateAddress');
    }
    await expect(result.updateAddress({ city: 'Paris' })).resolves.toEqual({
      status: 'confirmed',
    });
    expect(native.presentKycInfoVerification).toHaveBeenLastCalledWith({
      city: 'Paris',
    });
    native.presentKycInfoVerification.mockResolvedValueOnce({ status: 'Odd' });
    await expect(presentKycInfoVerification(onramp)).rejects.toThrow(
      'Unexpected KYC verification status: Odd'
    );
  });

  it('presents attestation and verifies identity', async () => {
    const onramp = await session();
    await expect(presentUserAttestation(onramp)).resolves.toBeUndefined();
    await expect(verifyIdentity(onramp)).resolves.toBeUndefined();
    expect(native.presentUserAttestation).toHaveBeenCalledTimes(1);
    expect(native.verifyIdentity).toHaveBeenCalledTimes(1);
    native.verifyIdentity.mockResolvedValue({
      error: { code: 'Canceled', message: 'Canceled' },
    });
    await expect(verifyIdentity(onramp)).rejects.toBeInstanceOf(StripeError);
  });

  it('retrieves and submits identifiers', async () => {
    const onramp = await session();
    await expect(retrieveMissingIdentifiers(onramp)).resolves.toEqual({
      identifiers: [{ type: 'tin', regulation: 'eu_carf' }],
      alternatives: [],
      carfTinRequired: true,
    });
    native.retrieveMissingIdentifiers.mockResolvedValue({});
    await expect(retrieveMissingIdentifiers(onramp)).resolves.toEqual({
      identifiers: [],
      alternatives: [],
      carfTinRequired: false,
    });
    const identifiers = [{ type: 'tin', value: '123' }];
    await expect(submitIdentifiers(onramp, identifiers)).resolves.toEqual({
      completed: true,
      identifiers: [],
      alternatives: [],
      carfTinRequired: false,
      invalidIdentifiers: [],
    });
    expect(native.submitIdentifiers).toHaveBeenCalledWith(identifiers);
    native.submitIdentifiers.mockResolvedValue({});
    await expect(submitIdentifiers(onramp, identifiers)).resolves.toEqual({
      completed: false,
      identifiers: [],
      alternatives: [],
      carfTinRequired: false,
      invalidIdentifiers: [],
    });
  });
});

describe('wallet and checkout', () => {
  it('registers a wallet address', async () => {
    const onramp = await session();
    await registerWalletAddress(onramp, {
      walletAddress: '0xabc',
      network: CryptoNetwork.ethereum,
    });
    expect(native.registerWalletAddress).toHaveBeenCalledWith(
      '0xabc',
      'ethereum'
    );
  });

  it('collects a payment method and mints a token', async () => {
    const onramp = await session();
    const card = await collectPaymentMethod(onramp, 'Card');
    expect(native.collectPaymentMethod).toHaveBeenCalledWith('Card', {});
    expect(card.displayData.label).toBe('Visa');
    expect(card.kycInfo).toBeUndefined();
    await expect(card.createCryptoPaymentToken()).resolves.toBe('cpt_1');
    native.createCryptoPaymentToken.mockResolvedValue({});
    await expect(card.createCryptoPaymentToken()).rejects.toThrow(
      'Missing crypto payment token'
    );

    native.collectPaymentMethod.mockResolvedValue({
      displayData: { icon: 'data:', label: 'Apple Pay', type: 'ApplePay' },
      kycInfo: { firstName: 'Jane' },
    });
    const params = { googlePay: { currencyCode: 'USD', amount: 1000 } };
    const wallet = await collectPaymentMethod(onramp, 'PlatformPay', params);
    expect(native.collectPaymentMethod).toHaveBeenLastCalledWith(
      'PlatformPay',
      params
    );
    expect(wallet.kycInfo).toEqual({ firstName: 'Jane' });

    native.collectPaymentMethod.mockResolvedValue({});
    await expect(collectPaymentMethod(onramp, 'BankAccount')).rejects.toThrow(
      'Missing payment method display data'
    );
  });

  it('provides the checkout client secret when native asks', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const secret = jest.fn(async (id: string) => `secret_for_${id}`);
    const done = performCheckout(onramp, 'cos_1', secret);
    expect(native.addListener).toHaveBeenCalledWith(
      'onCheckoutClientSecretRequested'
    );
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(secret).toHaveBeenCalledWith('cos_1');
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(
      'secret_for_cos_1'
    );
    finish({});
    await expect(done).resolves.toBeUndefined();
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(secret).toHaveBeenCalledTimes(1);
  });

  it('rejects with the callback error when the secret fails', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const failure = new Error('server down');
    const done = performCheckout(onramp, 'cos_2', async () => {
      throw failure;
    });
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
    finish({ error: { code: 'Failed', message: 'No client secret' } });
    await expect(done).rejects.toBe(failure);

    native.performCheckout.mockResolvedValue({
      error: { code: 'Failed', message: 'Declined' },
    });
    await expect(
      performCheckout(onramp, 'cos_3', async () => 'secret')
    ).rejects.toThrow('Declined');
  });

  it('rejects with the error when the callback throws synchronously', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const failure = new Error('sync failure');
    const done = performCheckout(onramp, 'cos_9', (() => {
      throw failure;
    }) as unknown as (id: string) => Promise<string>);
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
    finish({ error: { code: 'Failed', message: 'No client secret' } });
    await expect(done).rejects.toBe(failure);
  });

  it('accepts a callback that returns a plain string', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const done = performCheckout(
      onramp,
      'cos_10',
      (() => 'plain_secret') as unknown as (id: string) => Promise<string>
    );
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(
      'plain_secret'
    );
    finish({});
    await expect(done).resolves.toBeUndefined();
  });

  it('rejects a second checkout while one is running', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const first = jest.fn(async () => 'secret_1');
    const second = jest.fn(async () => 'secret_2');
    const done = performCheckout(onramp, 'cos_6', first);
    await expect(performCheckout(onramp, 'cos_7', second)).rejects.toThrow(
      'performCheckout is already running on this session.'
    );
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
    await flush();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('secret_1');
    expect(second).not.toHaveBeenCalled();
    finish({});
    await done;

    native.performCheckout.mockResolvedValue({});
    await expect(
      performCheckout(onramp, 'cos_8', second)
    ).resolves.toBeUndefined();
  });

  describe('when the session ends during checkout', () => {
    function pendingCheckout() {
      let finish: (value: object) => void = () => {};
      native.performCheckout.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
      return (value: object) => finish(value);
    }

    function request(onrampSessionId = 'cos_4') {
      DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
        onrampSessionId,
      });
    }

    const nativeFailure = {
      error: {
        code: 'Failed',
        message: 'Failed to provide checkout client secret',
      },
    };

    it('releases a request that is waiting on the app and drops the late secret', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      let answer: (secret: string) => void = () => {};
      const secret = jest.fn(
        () =>
          new Promise<string>((resolve) => {
            answer = resolve;
          })
      );
      const done = performCheckout(onramp, 'cos_4', secret);
      request();
      await flush();
      expect(secret).toHaveBeenCalledWith('cos_4');

      await onramp.destroy();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
      answer('late_secret');
      await flush();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);

      finish(nativeFailure);
      await expect(done).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });

    it('keeps the destroyed error when the secret callback fails after teardown', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      let fail: (error: Error) => void = () => {};
      const done = performCheckout(
        onramp,
        'cos_4',
        () =>
          new Promise<string>((_resolve, reject) => {
            fail = reject;
          })
      );
      request();
      await flush();
      await onramp.destroy();
      fail(new Error('server down'));
      await flush();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
      finish(nativeFailure);
      await expect(done).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });

    it('answers a request that arrives after teardown with null', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const secret = jest.fn(async () => 'secret');
      const done = performCheckout(onramp, 'cos_4', secret);
      await onramp.destroy();
      expect(native.provideCheckoutClientSecret).not.toHaveBeenCalled();

      request();
      await flush();
      expect(secret).not.toHaveBeenCalled();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
      finish(nativeFailure);
      await expect(done).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });

    it('resolves when native finishes checkout after teardown', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const done = performCheckout(onramp, 'cos_4', async () => 'secret');
      request();
      await flush();
      await onramp.destroy();
      finish({});
      await expect(done).resolves.toBeUndefined();
    });

    it('reports the native failure when the session ends after native has the secret', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const done = performCheckout(onramp, 'cos_4', async () => 'secret');
      request();
      await flush();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('secret');
      await onramp.destroy();
      finish({ error: { code: 'Failed', message: 'Checkout declined' } });
      await expect(done).rejects.toThrow('Checkout declined');
    });

    it('leaves a request to a newer session checking out the same onrampSessionId', async () => {
      const onramp = await session();
      const finishFirst = pendingCheckout();
      const first = jest.fn(async () => 'first_secret');
      const firstDone = performCheckout(onramp, 'cos_4', first);
      const next = await session();
      const finishNext = pendingCheckout();
      const nextDone = performCheckout(
        next,
        'cos_4',
        async () => 'next_secret'
      );

      request();
      await flush();
      expect(first).not.toHaveBeenCalled();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledTimes(1);
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(
        'next_secret'
      );

      finishNext({});
      await expect(nextDone).resolves.toBeUndefined();
      finishFirst(nativeFailure);
      await expect(firstDone).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });

    it('removes the listener once native settles', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const secret = jest.fn(async () => 'secret');
      const done = performCheckout(onramp, 'cos_4', secret);
      await onramp.destroy();
      finish(nativeFailure);
      await expect(done).rejects.toThrow('destroyed');
      request();
      await flush();
      expect(secret).not.toHaveBeenCalled();
      expect(native.provideCheckoutClientSecret).not.toHaveBeenCalled();
    });

    it('rejects a checkout when createOnramp replaces its session and fails', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const done = performCheckout(onramp, 'cos_4', async () => 'secret');
      native.configureOnramp.mockResolvedValueOnce({
        error: {
          code: 'Failed',
          message: 'Another client',
          stripeErrorCode: 'client_mismatch',
        },
      });
      await expect(session()).rejects.toMatchObject({
        stripeErrorCode: 'client_mismatch',
      });
      request();
      await flush();
      expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
      finish(nativeFailure);
      await expect(done).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });

    it('rejects a checkout when logOut ends its session', async () => {
      const onramp = await session();
      const finish = pendingCheckout();
      const done = performCheckout(onramp, 'cos_4', async () => 'secret');
      await logOut(onramp);
      finish(nativeFailure);
      await expect(done).rejects.toThrow(
        'This Onramp session has been destroyed.'
      );
    });
  });

  it('ignores a request for another onramp session', async () => {
    const onramp = await session();
    let finish: (value: object) => void = () => {};
    native.performCheckout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const secret = jest.fn(async (id: string) => `secret_for_${id}`);
    const done = performCheckout(onramp, 'cos_11', secret);
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
      onrampSessionId: 'cos_other',
    });
    await flush();
    expect(secret).not.toHaveBeenCalled();
    expect(native.provideCheckoutClientSecret).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
      onrampSessionId: 'cos_11',
    });
    await flush();
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(
      'secret_for_cos_11'
    );
    finish({});
    await expect(done).resolves.toBeUndefined();
  });

  it('listens on DeviceEventEmitter on Android', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      const onramp = await session();
      const secret = jest.fn(async () => 'secret');
      native.performCheckout.mockImplementation(async () => {
        DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
        await flush();
        return {};
      });
      await performCheckout(onramp, 'cos_5', secret);
      expect(secret).toHaveBeenCalledWith('cos_5');
      expect(native.addListener).not.toHaveBeenCalled();
    } finally {
      Platform.OS = os;
    }
  });
});

describe('wallet ownership', () => {
  const wallet = { walletAddress: '0xabc', network: CryptoNetwork.ethereum };

  it('deletes a wallet', async () => {
    const onramp = await session();
    await expect(deleteWalletAddress(onramp, 'ccw_1')).resolves.toBeUndefined();
    expect(native.deleteWalletAddress).toHaveBeenCalledWith('ccw_1');
    native.deleteWalletAddress.mockResolvedValue({
      error: { code: 'Failed', message: 'Wallet not found' },
    });
    await expect(deleteWalletAddress(onramp, 'ccw_2')).rejects.toThrow(
      'Wallet not found'
    );
  });

  it('gets a challenge and submits its signature', async () => {
    const onramp = await session();
    await expect(getWalletOwnershipChallenge(onramp, wallet)).resolves.toEqual({
      challengeId: 'woc_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      message: 'Sign this',
      expiresAt: '2026-12-11T16:00:00Z',
    });
    expect(native.getWalletOwnershipChallenge).toHaveBeenCalledWith(
      '0xabc',
      'ethereum'
    );
    await expect(
      submitWalletOwnershipSignature(onramp, {
        challengeId: 'woc_1',
        signature: '0xsig',
      })
    ).resolves.toEqual({
      id: 'ccw_1',
      walletAddress: '0xabc',
      network: 'ethereum',
      verifiedOwnership: true,
    });
    expect(native.submitWalletOwnershipSignature).toHaveBeenCalledWith(
      'woc_1',
      '0xsig'
    );
  });

  it('throws when native resolves without a challenge or wallet', async () => {
    const onramp = await session();
    native.getWalletOwnershipChallenge.mockResolvedValue({});
    await expect(getWalletOwnershipChallenge(onramp, wallet)).rejects.toThrow(
      'Missing wallet ownership challenge'
    );
    native.submitWalletOwnershipSignature.mockResolvedValue({});
    await expect(
      submitWalletOwnershipSignature(onramp, {
        challengeId: 'woc_1',
        signature: '0xsig',
      })
    ).rejects.toThrow('Missing consumer wallet');
  });
});

describe('KYC requirements and partner terms', () => {
  it.each([
    ['Submitted', 'submitted'],
    ['PendingVerification', 'pendingVerification'],
    ['NotRequired', 'notRequired'],
  ])('maps the KYC requirements status %s', async (nativeStatus, status) => {
    const onramp = await session();
    native.fulfillKycRequirements.mockResolvedValue({ status: nativeStatus });
    await expect(fulfillKycRequirements(onramp)).resolves.toEqual({ status });
  });

  it.each([
    ['Accepted', 'accepted'],
    ['NotRequired', 'notRequired'],
  ])('maps the partner terms status %s', async (nativeStatus, status) => {
    const onramp = await session();
    native.presentTermsAndConditionsIfNeeded.mockResolvedValue({
      status: nativeStatus,
    });
    native.presentTermsOfServiceIfNeeded.mockResolvedValue({
      status: nativeStatus,
    });
    await expect(presentTermsAndConditionsIfNeeded(onramp)).resolves.toEqual({
      status,
    });
    await expect(presentTermsOfServiceIfNeeded(onramp)).resolves.toEqual({
      status,
    });
  });

  it('throws on cancel and on an unknown status', async () => {
    const onramp = await session();
    const canceled = { error: { code: 'Canceled', message: 'Canceled' } };
    native.fulfillKycRequirements.mockResolvedValueOnce(canceled);
    await expect(fulfillKycRequirements(onramp)).rejects.toBeInstanceOf(
      CanceledError
    );
    native.presentTermsOfServiceIfNeeded.mockResolvedValueOnce(canceled);
    await expect(presentTermsOfServiceIfNeeded(onramp)).rejects.toBeInstanceOf(
      CanceledError
    );
    native.fulfillKycRequirements.mockResolvedValueOnce({ status: 'Odd' });
    await expect(fulfillKycRequirements(onramp)).rejects.toThrow(
      'Unexpected KYC requirements status: Odd'
    );
    native.presentTermsAndConditionsIfNeeded.mockResolvedValueOnce({});
    await expect(presentTermsAndConditionsIfNeeded(onramp)).rejects.toThrow(
      'Unexpected partner terms status: undefined'
    );
  });
});

describe('Samsung Pay and token display data', () => {
  it('reports Samsung Pay support', async () => {
    const onramp = await session();
    await expect(isSamsungPaySupported(onramp)).resolves.toBe(true);
    native.isSamsungPaySupported.mockResolvedValue(false);
    await expect(isSamsungPaySupported(onramp)).resolves.toBe(false);
    native.isSamsungPaySupported.mockRejectedValue(new Error('No module'));
    await expect(isSamsungPaySupported(onramp)).rejects.toBeInstanceOf(
      StripeError
    );
  });

  it('collects Samsung Pay with its parameters', async () => {
    const onramp = await session();
    const params = {
      samsungPay: { currencyCode: 'USD', amount: 100, orderNumber: 'o_1' },
    };
    await collectPaymentMethod(onramp, 'SamsungPay', params);
    expect(native.collectPaymentMethod).toHaveBeenCalledWith(
      'SamsungPay',
      params
    );
  });

  it('builds display data for a crypto payment token', async () => {
    const onramp = await session();
    const token = {
      card: { brand: 'visa', funding: 'credit', last4: '4242' },
    };
    await expect(getCryptoTokenDisplayData(onramp, token)).resolves.toEqual({
      icon: 'data:',
      label: 'Link',
      type: 'Card',
    });
    expect(native.getCryptoTokenDisplayData).toHaveBeenCalledWith(token);
    native.getCryptoTokenDisplayData.mockResolvedValue({});
    await expect(
      getCryptoTokenDisplayData(onramp, {
        us_bank_account: { bank_name: null, last4: '6789' },
      })
    ).rejects.toThrow('Missing payment method display data');
  });

  it('rejects these calls on a destroyed session', async () => {
    const onramp = await session();
    await onramp.destroy();
    await expect(isSamsungPaySupported(onramp)).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
    await expect(deleteWalletAddress(onramp, 'ccw_1')).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
    await expect(fulfillKycRequirements(onramp)).rejects.toThrow(
      'This Onramp session has been destroyed.'
    );
    expect(native.isSamsungPaySupported).not.toHaveBeenCalled();
  });
});
