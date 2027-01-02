import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  authenticateUserWithToken,
  authorize,
  createOnramp,
  hasLinkAccount,
  isAuthError,
  logOut,
  refreshLinkAuth,
  registerLinkUser,
  updatePhoneNumber,
  withLinkAuthRetry,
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
};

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
