import React from 'react';
import { DeviceEventEmitter, TurboModuleRegistry } from 'react-native';
import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  StripeOnrampProvider,
  createOnramp,
  useAttachKycInfo,
  useAuthenticateUserWithToken,
  useAuthorizeLink,
  useCheckout,
  useCollectPaymentMethod,
  useDeleteWalletAddress,
  useFulfillKycRequirements,
  useGetCryptoTokenDisplayData,
  useGetWalletOwnershipChallenge,
  useHasLinkAccount,
  useIsSamsungPaySupported,
  useLogOut,
  useOnramp,
  usePresentKycInfoVerification,
  usePresentTermsAndConditionsIfNeeded,
  usePresentTermsOfServiceIfNeeded,
  usePresentUserAttestation,
  useRegisterLinkUser,
  useRegisterWalletAddress,
  useRetrieveMissingIdentifiers,
  useSubmitIdentifiers,
  useSubmitWalletOwnershipSignature,
  useUpdatePhoneNumber,
  useVerifyIdentity,
  CryptoNetwork,
} from '../src';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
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

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_onramp_hook' });
}

const configuration = {
  merchantDisplayName: 'Example, Inc.',
};

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(client());
  Object.values(native).forEach((fn) => fn.mockReset());
  native.configureOnramp.mockResolvedValue({});
  native.destroyOnramp.mockResolvedValue(undefined);
  native.hasLinkAccount.mockResolvedValue({ hasLinkAccount: false });
  native.onrampAuthorize.mockResolvedValue({
    status: 'Consented',
    customerId: 'cus_hook',
  });
  native.authenticateUserWithToken.mockResolvedValue({});
  native.registerLinkUser.mockResolvedValue({ customerId: 'cus_reg' });
  native.updatePhoneNumber.mockResolvedValue({});
  native.logout.mockResolvedValue({});
  native.attachKycInfo.mockResolvedValue({});
  native.presentKycInfoVerification.mockResolvedValue({ status: 'Confirmed' });
  native.presentUserAttestation.mockResolvedValue({ status: 'Confirmed' });
  native.verifyIdentity.mockResolvedValue({});
  native.retrieveMissingIdentifiers.mockResolvedValue({
    identifiers: [],
    alternatives: [],
    carfTinRequired: false,
  });
  native.submitIdentifiers.mockResolvedValue({
    completed: true,
    identifiers: [],
    alternatives: [],
    carfTinRequired: false,
    invalidIdentifiers: [],
  });
  native.fulfillKycRequirements.mockResolvedValue({ status: 'NotRequired' });
  native.presentTermsAndConditionsIfNeeded.mockResolvedValue({
    status: 'NotRequired',
  });
  native.presentTermsOfServiceIfNeeded.mockResolvedValue({
    status: 'Accepted',
  });
  native.isSamsungPaySupported.mockResolvedValue(true);
  native.registerWalletAddress.mockResolvedValue({});
  native.deleteWalletAddress.mockResolvedValue({});
  native.getWalletOwnershipChallenge.mockResolvedValue({
    challenge: {
      challengeId: 'ch_hook',
      walletAddress: '0xabc',
      network: 'ethereum',
      message: 'sign-me',
      expiresAt: '2027-01-01T00:00:00Z',
    },
  });
  native.submitWalletOwnershipSignature.mockResolvedValue({
    consumerWallet: {
      id: 'cw_hook',
      walletAddress: '0xabc',
      network: 'ethereum',
      verifiedOwnership: true,
    },
  });
  native.collectPaymentMethod.mockResolvedValue({
    displayData: {
      icon: 'data:image/png;base64,abc',
      label: 'Link',
      type: 'Card',
    },
  });
  native.createCryptoPaymentToken.mockResolvedValue({
    cryptoPaymentToken: 'cpt_hook',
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
    emitCheckoutSecret('cos_hook');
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

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <StripeOnrampProvider
      getConfiguration={() => configuration}
      getAuthIntentId={async () => 'lai_hook'}
    >
      {children}
    </StripeOnrampProvider>
  );
}

describe('useOnramp', () => {
  it('errors without a provider', () => {
    const { result } = renderHook(() => useOnramp());
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toMatch(/StripeOnrampProvider/);
  });

  it('loads a session from the provider and can reload or destroy', async () => {
    const { result } = renderHook(() => useOnramp(), { wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.session?.status).toBe('ready');
    await act(async () => {
      await result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.destroy();
    });
    expect(result.current.status).toBe('destroyed');
  });

  it('errors when the provider has no client', async () => {
    contextClient.mockReturnValue(null);
    const { result } = renderHook(() => useOnramp(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toMatch(/StripeClient/);
  });

  it('errors when configure fails', async () => {
    native.configureOnramp.mockResolvedValue({
      error: { code: 'Failed', message: 'nope' },
    });
    const { result } = renderHook(() => useOnramp(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
  });
});

describe('lookup and action hooks', () => {
  it('looks up a Link account when the session is ready', async () => {
    const { result } = renderHook(
      () => useHasLinkAccount({ email: 'jane@example.com' }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.hasLinkAccount).toBe(false);
    native.hasLinkAccount.mockResolvedValueOnce({ hasLinkAccount: true });
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.hasLinkAccount).toBe(true);
  });

  it('stays idle when lookup is disabled', async () => {
    const { result } = renderHook(
      () => useHasLinkAccount({ email: 'jane@example.com', enabled: false }),
      { wrapper }
    );
    expect(result.current.status).toBe('idle');
    await waitFor(() => expect(native.configureOnramp).toHaveBeenCalled());
  });

  it('ignores a lookup that finishes after it is disabled', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.hasLinkAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useHasLinkAccount({ email: 'jane@example.com', enabled }),
      { wrapper, initialProps: { enabled: true } }
    );
    await waitFor(() => expect(native.hasLinkAccount).toHaveBeenCalled());
    rerender({ enabled: false });
    expect(result.current.status).toBe('idle');
    release({ hasLinkAccount: true });
    await act(async () => undefined);
    expect(result.current.status).toBe('idle');
    expect(result.current.hasLinkAccount).toBeUndefined();
  });

  it('ignores a lookup that finishes after the session is gone', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.hasLinkAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(
      () => ({
        onramp: useOnramp(),
        link: useHasLinkAccount({ email: 'jane@example.com' }),
      }),
      { wrapper }
    );
    await waitFor(() => expect(native.hasLinkAccount).toHaveBeenCalled());
    await act(async () => {
      await result.current.onramp.destroy();
    });
    release({ hasLinkAccount: true });
    await act(async () => undefined);
    expect(result.current.link.status).not.toBe('ready');
    expect(result.current.link.hasLinkAccount).toBeUndefined();
  });

  it('looks up again when the email changes', async () => {
    const { result, rerender } = renderHook(
      ({ email }: { email: string }) => useHasLinkAccount({ email }),
      { wrapper, initialProps: { email: 'jane@example.com' } }
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    native.hasLinkAccount.mockResolvedValueOnce({ hasLinkAccount: true });
    rerender({ email: 'john@example.com' });
    await waitFor(() => expect(result.current.hasLinkAccount).toBe(true));
    expect(native.hasLinkAccount).toHaveBeenCalledWith('john@example.com');
  });

  it('records lookup errors', async () => {
    native.hasLinkAccount.mockResolvedValue({
      error: { code: 'Failed', message: 'lookup' },
    });
    const { result } = renderHook(
      () => useHasLinkAccount({ email: 'jane@example.com' }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
  });

  it('authorizes, registers, updates, authenticates, and logs out', async () => {
    const { result } = renderHook(
      () => ({
        auth: useAuthorizeLink(),
        register: useRegisterLinkUser({
          getLinkUserInfo: async () => ({
            email: 'jane@example.com',
            phone: '+12125551234',
            country: 'US',
          }),
        }),
        phone: useUpdatePhoneNumber({
          getPhoneNumber: async () => '+12125551234',
        }),
        token: useAuthenticateUserWithToken({
          getLinkAuthTokenClientSecret: async () => 'latcs',
        }),
        logout: useLogOut(),
      }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.auth.canAuthorize).toBe(true));
    await act(async () => {
      await result.current.auth.authorize();
    });
    expect(result.current.auth.status).toBe('completed');
    expect(result.current.auth.result).toEqual({
      status: 'consented',
      customerId: 'cus_hook',
    });
    await act(async () => {
      await result.current.register.submit();
    });
    expect(result.current.register.customerId).toBe('cus_reg');
    await act(async () => {
      await result.current.phone.submit();
    });
    expect(result.current.phone.status).toBe('completed');
    await act(async () => {
      await result.current.token.authenticate();
    });
    expect(result.current.token.status).toBe('completed');
    await act(async () => {
      await result.current.logout.logOut();
    });
    expect(result.current.logout.status).toBe('completed');
  });

  it('retries updatePhoneNumber once after an auth error', async () => {
    native.updatePhoneNumber
      .mockResolvedValueOnce({
        error: {
          code: 'Failed',
          message: 'expired',
          stripeErrorCode: 'consumer_session_expired',
        },
      })
      .mockResolvedValueOnce({});
    const { result } = renderHook(
      () =>
        useUpdatePhoneNumber({
          getPhoneNumber: async () => '+12125551234',
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await result.current.submit();
    });
    expect(native.updatePhoneNumber).toHaveBeenCalledTimes(2);
    expect(native.onrampAuthorize).toHaveBeenCalled();
    expect(result.current.status).toBe('completed');
  });

  it('uses a passed session and a passed hook result', async () => {
    const session = await createOnramp(client(), configuration);
    const { result } = renderHook(() =>
      useHasLinkAccount({ email: 'jane@example.com', onramp: session })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));

    const hookResult = {
      status: 'ready' as const,
      session,
      error: null,
      reload: async () => undefined,
      destroy: async () => undefined,
    };
    const second = renderHook(() => useLogOut({ onramp: hookResult }));
    await waitFor(() => expect(second.result.current.canLogOut).toBe(true));
  });

  it('throws when authorize has no getAuthIntentId', async () => {
    const { result } = renderHook(
      () => ({ onramp: useOnramp(), auth: useAuthorizeLink() }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <StripeOnrampProvider getConfiguration={() => configuration}>
            {children}
          </StripeOnrampProvider>
        ),
      }
    );
    await waitFor(() => expect(result.current.onramp.status).toBe('ready'));
    await act(async () => {
      await expect(result.current.auth.authorize()).rejects.toMatchObject({
        message:
          'useAuthorizeLink requires getAuthIntentId on the session or the hook.',
      });
    });
  });

  it('throws when an action runs before the session is ready', async () => {
    const { result } = renderHook(() => useLogOut());
    await act(async () => {
      await expect(result.current.logOut()).rejects.toMatchObject({
        message: 'Onramp is not ready.',
      });
    });
  });

  it('calls reload and destroy on useOnramp without a provider', async () => {
    const { result } = renderHook(() => useOnramp());
    await act(async () => {
      await result.current.reload();
      await result.current.destroy();
    });
  });

  it('stops retry when refresh is denied', async () => {
    native.updatePhoneNumber.mockResolvedValue({
      error: {
        code: 'Failed',
        message: 'expired',
        stripeErrorCode: 'consumer_session_expired',
      },
    });
    native.onrampAuthorize.mockResolvedValue({ status: 'Denied' });
    const { result } = renderHook(
      () =>
        useUpdatePhoneNumber({
          getPhoneNumber: async () => '+12125551234',
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await expect(result.current.submit()).rejects.toMatchObject({
        message: 'expired',
      });
    });
    expect(result.current.status).toBe('error');
  });

  it('records a non-Error lookup failure', async () => {
    native.hasLinkAccount.mockRejectedValue('nope');
    const { result } = renderHook(
      () => useHasLinkAccount({ email: 'jane@example.com' }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('nope');
  });

  it('wraps a non-Error action failure', async () => {
    const { result } = renderHook(
      () =>
        useUpdatePhoneNumber({
          getPhoneNumber: async () => {
            throw 'bad-phone';
          },
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await expect(result.current.submit()).rejects.toBe('bad-phone');
    });
    expect(result.current.error?.message).toBe('The operation failed');
  });

  it('ignores an action that finishes after the session is gone', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.logout.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(
      () => ({ onramp: useOnramp(), logout: useLogOut() }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.logout.canLogOut).toBe(true));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.logout.logOut();
    });
    await waitFor(() => expect(result.current.logout.status).toBe('pending'));
    await act(async () => {
      await result.current.onramp.destroy();
    });
    release({});
    await act(async () => {
      await pending;
    });
    expect(result.current.logout.status).not.toBe('completed');
  });

  it('throws when an action is already in progress', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.logout.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(() => useLogOut(), { wrapper });
    await waitFor(() => expect(result.current.canLogOut).toBe(true));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.logOut();
    });
    await act(async () => {
      await expect(result.current.logOut()).rejects.toMatchObject({
        message: 'An Onramp action is already in progress.',
      });
    });
    release({});
    await act(async () => {
      await first;
    });
    expect(result.current.status).toBe('completed');
  });

  it('does not retry when retry is false', async () => {
    native.updatePhoneNumber.mockResolvedValue({
      error: {
        code: 'Failed',
        message: 'expired',
        stripeErrorCode: 'consumer_session_expired',
      },
    });
    const { result } = renderHook(
      () =>
        useUpdatePhoneNumber({
          getPhoneNumber: async () => '+12125551234',
          retry: false,
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await expect(result.current.submit()).rejects.toMatchObject({
        message: 'expired',
      });
    });
    expect(native.onrampAuthorize).not.toHaveBeenCalled();
    expect(result.current.status).toBe('error');
  });
});

const authError = {
  error: {
    code: 'Failed',
    message: 'expired',
    stripeErrorCode: 'consumer_session_expired',
  },
};

describe('kyc hooks', () => {
  it('runs each KYC hook and retries once after an auth error', async () => {
    native.attachKycInfo
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({});
    native.presentKycInfoVerification
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'UpdateAddress' })
      .mockResolvedValueOnce({ status: 'Confirmed' });
    native.presentUserAttestation
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'Confirmed' });
    native.verifyIdentity
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({});
    native.retrieveMissingIdentifiers
      .mockResolvedValueOnce(authError)
      .mockResolvedValue({
        identifiers: [],
        alternatives: [],
        carfTinRequired: false,
      });
    native.submitIdentifiers
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({
        completed: true,
        identifiers: [],
        alternatives: [],
        carfTinRequired: false,
        invalidIdentifiers: [],
      });
    native.fulfillKycRequirements
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'Submitted' });
    native.presentTermsAndConditionsIfNeeded
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'Accepted' });
    native.presentTermsOfServiceIfNeeded
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'NotRequired' });

    const { result } = renderHook(
      () => ({
        kyc: useAttachKycInfo({
          getKycInfo: async () => ({
            firstName: 'Jane',
            address: { city: 'New York', country: 'US', line1: '' },
          }),
        }),
        verify: usePresentKycInfoVerification(),
        attestation: usePresentUserAttestation(),
        identity: useVerifyIdentity(),
        missing: useRetrieveMissingIdentifiers(),
        submit: useSubmitIdentifiers({
          getIdentifiers: async () => [{ type: 'itin', value: '000000000' }],
        }),
        fulfill: useFulfillKycRequirements(),
        terms: usePresentTermsAndConditionsIfNeeded(),
        tos: usePresentTermsOfServiceIfNeeded(),
      }),
      { wrapper }
    );

    await waitFor(() => expect(result.current.kyc.canSubmit).toBe(true));
    await waitFor(() => expect(result.current.missing.status).toBe('ready'));

    await act(async () => {
      await result.current.kyc.submit();
    });
    expect(result.current.kyc.status).toBe('completed');
    expect(native.attachKycInfo).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.verify.present();
    });
    expect(result.current.verify.result?.status).toBe('updateAddress');
    const pending = result.current.verify.result;
    if (pending?.status !== 'updateAddress') {
      throw new Error('expected updateAddress');
    }
    await act(async () => {
      await pending.updateAddress({
        city: 'New York',
        country: 'US',
        postalCode: '10001',
      });
    });
    expect(result.current.verify.result?.status).toBe('confirmed');
    expect(native.presentKycInfoVerification).toHaveBeenLastCalledWith({
      city: 'New York',
      country: 'US',
      postalCode: '10001',
    });

    await act(async () => {
      await result.current.attestation.present();
    });
    expect(result.current.attestation.status).toBe('completed');
    await act(async () => {
      await result.current.identity.present();
    });
    expect(result.current.identity.status).toBe('completed');
    await act(async () => {
      await result.current.submit.submit();
    });
    expect(result.current.submit.result?.completed).toBe(true);
    await act(async () => {
      await result.current.fulfill.present();
    });
    expect(result.current.fulfill.result).toEqual({ status: 'submitted' });
    await act(async () => {
      await result.current.terms.present();
    });
    expect(result.current.terms.result).toEqual({ status: 'accepted' });
    await act(async () => {
      await result.current.tos.present();
    });
    expect(result.current.tos.result).toEqual({ status: 'notRequired' });
    expect(native.presentKycInfoVerification).toHaveBeenCalledTimes(3);
    expect(native.presentUserAttestation).toHaveBeenCalledTimes(2);
    expect(native.verifyIdentity).toHaveBeenCalledTimes(2);
    expect(native.retrieveMissingIdentifiers).toHaveBeenCalledTimes(2);
    expect(native.submitIdentifiers).toHaveBeenCalledTimes(2);
    expect(native.fulfillKycRequirements).toHaveBeenCalledTimes(2);
    expect(native.presentTermsAndConditionsIfNeeded).toHaveBeenCalledTimes(2);
    expect(native.presentTermsOfServiceIfNeeded).toHaveBeenCalledTimes(2);
    expect(native.onrampAuthorize).toHaveBeenCalled();
  });

  it('loads missing identifiers on demand and stays idle when disabled', async () => {
    const { result } = renderHook(
      () => ({
        onramp: useOnramp(),
        missing: useRetrieveMissingIdentifiers({ enabled: false }),
      }),
      { wrapper }
    );
    expect(result.current.missing.status).toBe('idle');
    await waitFor(() => expect(result.current.onramp.status).toBe('ready'));
    expect(native.retrieveMissingIdentifiers).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.missing.canLoad).toBe(true));
    await act(async () => {
      await expect(result.current.missing.load()).resolves.toEqual({
        identifiers: [],
        alternatives: [],
        carfTinRequired: false,
      });
    });
    expect(native.retrieveMissingIdentifiers).toHaveBeenCalledTimes(1);
    expect(result.current.missing.status).toBe('ready');
  });

  it('stops missing-identifier retry when refresh is denied', async () => {
    native.retrieveMissingIdentifiers.mockResolvedValue(authError);
    native.onrampAuthorize.mockResolvedValue({ status: 'Denied' });
    const { result } = renderHook(() => useRetrieveMissingIdentifiers(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(native.retrieveMissingIdentifiers).toHaveBeenCalledTimes(1);
    expect(native.onrampAuthorize).toHaveBeenCalled();
  });

  it('retries an attach hook only once when auth keeps failing', async () => {
    native.attachKycInfo.mockResolvedValue(authError);
    const { result } = renderHook(
      () =>
        useAttachKycInfo({
          getKycInfo: async () => ({ firstName: 'Jane' }),
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.canSubmit).toBe(true));
    await act(async () => {
      await expect(result.current.submit()).rejects.toMatchObject({
        message: 'expired',
      });
    });
    expect(native.attachKycInfo).toHaveBeenCalledTimes(2);
    expect(native.onrampAuthorize).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('error');
  });

  it('sends the new address again when its update is retried', async () => {
    const address = { city: 'New York', country: 'US', postalCode: '10001' };
    native.presentKycInfoVerification
      .mockResolvedValueOnce({ status: 'UpdateAddress' })
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({ status: 'Confirmed' });
    const { result } = renderHook(() => usePresentKycInfoVerification(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.canPresent).toBe(true));
    await act(async () => {
      await result.current.present();
    });
    const pending = result.current.result;
    if (pending?.status !== 'updateAddress') {
      throw new Error('expected updateAddress');
    }
    await act(async () => {
      await pending.updateAddress(address);
    });
    expect(native.presentKycInfoVerification.mock.calls).toEqual([
      [null],
      [address],
      [address],
    ]);
    expect(result.current.result?.status).toBe('confirmed');
  });

  it('retries missing identifiers only once when auth keeps failing', async () => {
    native.retrieveMissingIdentifiers.mockResolvedValue(authError);
    const { result } = renderHook(() => useRetrieveMissingIdentifiers(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(native.retrieveMissingIdentifiers).toHaveBeenCalledTimes(2);
    expect(native.onrampAuthorize).toHaveBeenCalledTimes(1);
  });

  it('does not retry missing identifiers when retry is false', async () => {
    native.retrieveMissingIdentifiers.mockResolvedValue(authError);
    const { result } = renderHook(
      () => useRetrieveMissingIdentifiers({ retry: false }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(native.retrieveMissingIdentifiers).toHaveBeenCalledTimes(1);
    expect(native.onrampAuthorize).not.toHaveBeenCalled();
  });

  it('throws when missing identifiers load before the session is ready', async () => {
    const { result } = renderHook(() => useRetrieveMissingIdentifiers());
    await act(async () => {
      await expect(result.current.load()).rejects.toMatchObject({
        message: 'Onramp is not ready.',
      });
    });
  });

  it('stays idle when a disabled lookup loads before the session is ready', async () => {
    const { result } = renderHook(() =>
      useRetrieveMissingIdentifiers({ enabled: false })
    );
    expect(result.current.status).toBe('idle');
    await act(async () => {
      await expect(result.current.load()).rejects.toMatchObject({
        message: 'Onramp is not ready.',
      });
    });
    expect(result.current.status).toBe('idle');
  });

  it('reloads missing identifiers', async () => {
    const { result } = renderHook(() => useRetrieveMissingIdentifiers(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    native.retrieveMissingIdentifiers.mockResolvedValueOnce({
      identifiers: [{ type: 'itin', regulation: 'eu_mica' }],
      alternatives: [],
      carfTinRequired: true,
    });
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.requirements?.carfTinRequired).toBe(true);
    await act(async () => {
      await expect(result.current.load()).resolves.toEqual({
        identifiers: [],
        alternatives: [],
        carfTinRequired: false,
      });
    });
  });
});

describe('wallet payment and checkout hooks', () => {
  it('registers a wallet, collects a card, and checks out', async () => {
    const wallet = renderHook(
      () =>
        useRegisterWalletAddress({
          getWallet: async () => ({
            walletAddress: '0xabc',
            network: CryptoNetwork.ethereum,
          }),
        }),
      { wrapper }
    );
    await waitFor(() => expect(wallet.result.current.canSubmit).toBe(true));
    await act(async () => {
      await wallet.result.current.submit();
    });
    expect(wallet.result.current.status).toBe('completed');

    const payment = renderHook(
      () => useCollectPaymentMethod({ paymentMethod: 'Card' }),
      { wrapper }
    );
    await waitFor(() => expect(payment.result.current.canCollect).toBe(true));
    await act(async () => {
      await payment.result.current.collect();
    });
    expect(payment.result.current.displayData?.label).toBe('Link');
    await expect(
      payment.result.current.createCryptoPaymentToken()
    ).resolves.toBe('cpt_hook');

    const checkout = renderHook(
      () =>
        useCheckout({
          getSessionId: async () => 'cos_hook',
          getCheckoutClientSecret: async () => 'cs_hook',
        }),
      { wrapper }
    );
    await waitFor(() => expect(checkout.result.current.canPresent).toBe(true));
    await act(async () => {
      await checkout.result.current.present();
    });
    expect(checkout.result.current.status).toBe('completed');
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('cs_hook');
  });

  it('loads Samsung Pay support, display data, and wallet ownership', async () => {
    const samsung = renderHook(() => useIsSamsungPaySupported(), { wrapper });
    await waitFor(() => expect(samsung.result.current.status).toBe('ready'));
    expect(samsung.result.current.isSamsungPaySupported).toBe(true);

    const display = renderHook(
      () =>
        useGetCryptoTokenDisplayData({
          token: { card: { brand: 'visa', funding: 'credit', last4: '4242' } },
        }),
      { wrapper }
    );
    await waitFor(() => expect(display.result.current.status).toBe('ready'));
    expect(display.result.current.displayData?.label).toBe('Visa');

    const challenge = renderHook(
      () =>
        useGetWalletOwnershipChallenge({
          getWallet: async () => ({
            walletAddress: '0xabc',
            network: CryptoNetwork.ethereum,
          }),
        }),
      { wrapper }
    );
    await waitFor(() => expect(challenge.result.current.canSubmit).toBe(true));
    await act(async () => {
      await challenge.result.current.submit();
    });
    expect(challenge.result.current.result?.challengeId).toBe('ch_hook');

    const signature = renderHook(
      () =>
        useSubmitWalletOwnershipSignature({
          getSignature: async () => ({
            challengeId: 'ch_hook',
            signature: 'sig',
          }),
        }),
      { wrapper }
    );
    await waitFor(() => expect(signature.result.current.canSubmit).toBe(true));
    await act(async () => {
      await signature.result.current.submit();
    });
    expect(signature.result.current.result?.verifiedOwnership).toBe(true);

    const remove = renderHook(
      () =>
        useDeleteWalletAddress({
          getWalletId: async () => 'cw_hook',
        }),
      { wrapper }
    );
    await waitFor(() => expect(remove.result.current.canSubmit).toBe(true));
    await act(async () => {
      await remove.result.current.submit();
    });
    expect(remove.result.current.status).toBe('completed');
  });
});

describe('StripeOnrampProvider', () => {
  it('renders children', async () => {
    const Child = jest.fn(() => null);
    render(
      <StripeOnrampProvider getConfiguration={() => configuration}>
        <Child />
      </StripeOnrampProvider>
    );
    expect(Child).toHaveBeenCalled();
    await waitFor(() => expect(native.configureOnramp).toHaveBeenCalled());
  });

  it('stays destroyed when destroy runs during load', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.configureOnramp.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result, unmount } = renderHook(() => useOnramp(), { wrapper });
    await waitFor(() => expect(native.configureOnramp).toHaveBeenCalled());
    await act(async () => {
      await result.current.destroy();
    });
    expect(result.current.status).toBe('destroyed');
    release({});
    await waitFor(() => expect(native.destroyOnramp).toHaveBeenCalled());
    expect(result.current.status).toBe('destroyed');
    expect(result.current.session).toBeNull();
    unmount();
  });

  it('reaches ready after overlapping loads', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.configureOnramp.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result, unmount } = renderHook(() => useOnramp(), { wrapper });
    await waitFor(() =>
      expect(native.configureOnramp).toHaveBeenCalledTimes(1)
    );
    let reloadDone: Promise<void> = Promise.resolve();
    act(() => {
      reloadDone = result.current.reload();
    });
    release({});
    await waitFor(() =>
      expect(native.configureOnramp).toHaveBeenCalledTimes(2)
    );
    release({});
    await act(async () => {
      await reloadDone;
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    unmount();
  });

  it('stays destroyed when destroy runs while a reload is queued', async () => {
    let release: (value: unknown) => void = () => undefined;
    native.configureOnramp.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result, unmount } = renderHook(() => useOnramp(), { wrapper });
    await waitFor(() =>
      expect(native.configureOnramp).toHaveBeenCalledTimes(1)
    );
    act(() => {
      result.current.reload().catch(() => undefined);
    });
    await act(async () => {
      await result.current.destroy();
    });
    expect(result.current.status).toBe('destroyed');
    release({});
    await waitFor(() => expect(native.destroyOnramp).toHaveBeenCalled());
    expect(native.configureOnramp).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('destroyed');
    expect(result.current.session).toBeNull();
    unmount();
  });
});
