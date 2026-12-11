import React from 'react';
import { DeviceEventEmitter } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import {
  createOnramp,
  CryptoNetwork,
  StripeOnrampProvider,
  useAttachKycInfo,
  useAuthenticateUserWithToken,
  useAuthorizeLink,
  useCheckout,
  useCollectPaymentMethod,
  useCryptoTokenDisplayData,
  useDeleteWalletAddress,
  useFulfillKycRequirements,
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
  type CryptoPaymentToken,
  type CreateOnrampOptions,
  type OnrampSession,
  type UseOnrampResult,
} from '../src';
import { authError, flush, native, resetNative } from '../testing/native';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
    useStripeClient: jest.fn(() => null),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const client = createStripeClient({ publishableKey: 'pk_test' });
const options: CreateOnrampOptions = {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' },
};
const getAuthIntentId = jest.fn(async () => 'lai_1');

function wrapper(bound = true) {
  return ({ children }: { children: React.ReactNode }) => (
    <StripeOnrampProvider
      client={client}
      getConfiguration={options}
      getAuthIntentId={bound ? getAuthIntentId : undefined}
    >
      {children}
    </StripeOnrampProvider>
  );
}

function withProvider<T>(hook: () => T, bound = true) {
  return renderHook(hook, { wrapper: wrapper(bound) });
}

beforeEach(() => {
  install.mockClear();
  getAuthIntentId.mockClear();
  resetNative();
});

describe('action hooks', () => {
  it('gates on the session and completes', async () => {
    const hook = withProvider(() =>
      useAttachKycInfo({ getKycInfo: async () => ({ firstName: 'Jane' }) })
    );
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.canSubmit).toBe(false);
    await act(flush);
    expect(hook.result.current.canSubmit).toBe(true);
    await act(() => hook.result.current.submit());
    expect(hook.result.current.status).toBe('completed');
    expect(native.attachKycInfo).toHaveBeenCalledWith({ firstName: 'Jane' });
  });

  it('awaits a loading session before running', async () => {
    const hook = withProvider(() => useLogOut());
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logOut();
    });
    expect(hook.result.current.status).toBe('pending');
    expect(hook.result.current.canLogOut).toBe(false);
    await act(flush);
    await act(() => done);
    expect(native.logout).toHaveBeenCalled();
    expect(hook.result.current.status).toBe('completed');
  });

  it('rejects while disabled or already running', async () => {
    const disabled = withProvider(() => useLogOut({ enabled: false }));
    await act(flush);
    expect(disabled.result.current.canLogOut).toBe(false);
    await expect(disabled.result.current.logOut()).rejects.toThrow(
      'useLogOut is disabled.'
    );

    native.logout.mockReturnValue(new Promise(() => {}));
    const busy = withProvider(() => useLogOut());
    await act(flush);
    act(() => {
      void busy.result.current.logOut();
    });
    await expect(busy.result.current.logOut()).rejects.toThrow(
      'useLogOut is already running.'
    );
  });

  it('reports failures, including non-Error values', async () => {
    native.updatePhoneNumber.mockResolvedValue({
      error: { code: 'Failed', message: 'Bad phone' },
    });
    const hook = withProvider(() =>
      useUpdatePhoneNumber({ getPhoneNumber: async () => '+1' })
    );
    await act(flush);
    await act(() => expect(hook.result.current.submit()).rejects.toThrow());
    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.error?.message).toBe('Bad phone');

    const plain = withProvider(() =>
      useUpdatePhoneNumber({ getPhoneNumber: () => Promise.reject('boom') })
    );
    await act(flush);
    await act(() => expect(plain.result.current.submit()).rejects.toThrow());
    expect(plain.result.current.error?.message).toBe('boom');
  });

  it('retries once after an auth error by default', async () => {
    native.attachKycInfo
      .mockResolvedValueOnce(authError)
      .mockResolvedValueOnce({});
    const hook = withProvider(() =>
      useAttachKycInfo({ getKycInfo: async () => ({}) })
    );
    await act(flush);
    await act(() => hook.result.current.submit());
    expect(getAuthIntentId).toHaveBeenCalledTimes(1);
    expect(native.attachKycInfo).toHaveBeenCalledTimes(2);
    expect(hook.result.current.status).toBe('completed');
  });

  it('does not retry with retry: false', async () => {
    native.attachKycInfo.mockResolvedValue(authError);
    const hook = withProvider(() =>
      useAttachKycInfo({ getKycInfo: async () => ({}), retry: false })
    );
    await act(flush);
    await act(() => expect(hook.result.current.submit()).rejects.toThrow());
    expect(getAuthIntentId).not.toHaveBeenCalled();
    expect(native.attachKycInfo).toHaveBeenCalledTimes(1);
  });

  it('rejects without a session', async () => {
    const hook = renderHook(() => useLogOut());
    expect(hook.result.current.canLogOut).toBe(false);
    await act(() =>
      expect(hook.result.current.logOut()).rejects.toThrow(
        'This hook requires an Onramp session.'
      )
    );
  });
});

describe('session sources', () => {
  it('uses an explicit session from createOnramp', async () => {
    const onramp = await createOnramp(client, options);
    const hook = renderHook(() => useLogOut({ onramp }));
    expect(hook.result.current.canLogOut).toBe(true);
    await act(() => hook.result.current.logOut());
    expect(hook.result.current.canLogOut).toBe(false);
    await onramp.destroy();
    hook.rerender({});
    expect(hook.result.current.canLogOut).toBe(false);
    await act(() =>
      expect(hook.result.current.logOut()).rejects.toThrow('destroyed')
    );
  });

  it('uses an explicit useOnramp result', async () => {
    const hook = withProvider(() => {
      const onramp = useOnramp();
      return useLogOut({ onramp });
    });
    await act(flush);
    expect(hook.result.current.canLogOut).toBe(true);
    await act(() => hook.result.current.logOut());
    expect(native.logout).toHaveBeenCalled();
    expect(hook.result.current.canLogOut).toBe(false);
  });

  it('rejects an unregistered useOnramp-shaped value', async () => {
    const fake: UseOnrampResult = {
      status: 'loading',
      error: null,
      reload: async () => {},
      destroy: async () => {},
    };
    const hook = renderHook(() => useLogOut({ onramp: fake }));
    await act(() =>
      expect(hook.result.current.logOut()).rejects.toThrow(
        'This hook requires an Onramp session.'
      )
    );
  });

  it('rejects from an errored or destroyed provider', async () => {
    native.configureOnramp.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad config' },
    });
    const failed = withProvider(() => useLogOut());
    await act(flush);
    await act(() =>
      expect(failed.result.current.logOut()).rejects.toThrow('Bad config')
    );

    const destroyed = withProvider(() => ({
      onramp: useOnramp(),
      logout: useLogOut(),
    }));
    await act(flush);
    await act(() => destroyed.result.current.onramp.destroy());
    await act(() =>
      expect(destroyed.result.current.logout.logOut()).rejects.toThrow(
        'destroyed'
      )
    );
  });

  it('turns can* off when another createOnramp replaces the provider session', async () => {
    const hook = withProvider(() => useLogOut());
    await act(flush);
    expect(hook.result.current.canLogOut).toBe(true);
    await act(async () => {
      await createOnramp(client, options);
    });
    expect(hook.result.current.canLogOut).toBe(false);
    await act(() =>
      expect(hook.result.current.logOut()).rejects.toThrow('destroyed')
    );
    expect(native.logout).not.toHaveBeenCalled();
  });

  it('rejects a call waiting on a loading session when the provider is destroyed', async () => {
    const hook = withProvider(() => ({
      onramp: useOnramp(),
      logout: useLogOut(),
    }));
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logout.logOut();
    });
    const settled = done.then(
      () => null,
      (caught: unknown) => caught
    );
    await act(() => hook.result.current.onramp.destroy());
    expect(await settled).toMatchObject({
      message: 'This Onramp session has been destroyed.',
    });
    await act(flush);
    expect(native.logout).not.toHaveBeenCalled();
    expect(hook.result.current.logout.status).toBe('error');
  });

  it('rejects a pending call when the provider unmounts', async () => {
    const hook = withProvider(() => useLogOut());
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logOut();
    });
    hook.unmount();
    await expect(done).rejects.toThrow('destroyed');
  });

  it('hands a call waiting on a loading session to the next run when the client changes', async () => {
    const other = createStripeClient({ publishableKey: 'pk_other' });
    let current = client;
    const hook = renderHook(() => useLogOut(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <StripeOnrampProvider client={current} getConfiguration={options}>
          {children}
        </StripeOnrampProvider>
      ),
    });
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logOut();
    });
    current = other;
    hook.rerender({});
    await act(flush);
    await expect(done).resolves.toBeUndefined();
    expect(native.configureOnramp).toHaveBeenLastCalledWith(options, {
      publishableKey: 'pk_other',
    });
    expect(install).not.toHaveBeenCalled();
    expect(native.logout).toHaveBeenCalledTimes(1);
  });

  it('hands a call waiting on a loading session to the next run on reload', async () => {
    const hook = withProvider(() => ({
      onramp: useOnramp(),
      logout: useLogOut(),
    }));
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logout.logOut();
    });
    act(() => {
      void hook.result.current.onramp.reload();
    });
    await act(flush);
    await expect(done).resolves.toBeUndefined();
    expect(native.configureOnramp).toHaveBeenCalledTimes(1);
    expect(native.logout).toHaveBeenCalledTimes(1);
  });
});

describe('Link auth hooks', () => {
  it('looks up a Link account and reloads', async () => {
    const hook = withProvider(() => useHasLinkAccount({ email: 'a@b.c' }));
    expect(hook.result.current.status).toBe('loading');
    await act(flush);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.hasLinkAccount).toBe(true);
    expect(native.hasLinkAccount).toHaveBeenCalledWith('a@b.c');
    native.hasLinkAccount.mockResolvedValue({ hasLinkAccount: false });
    await act(() => hook.result.current.reload());
    expect(hook.result.current.hasLinkAccount).toBe(false);
  });

  it('resets a probe to idle after the provider is destroyed', async () => {
    const hook = withProvider(() => ({
      onramp: useOnramp(),
      probe: useHasLinkAccount({ email: 'a@b.c' }),
    }));
    await act(flush);
    expect(hook.result.current.probe.status).toBe('ready');
    await act(() => hook.result.current.onramp.destroy());
    expect(hook.result.current.probe.status).toBe('idle');
    expect(hook.result.current.probe.hasLinkAccount).toBeUndefined();
  });

  it('stays idle while disabled and reports errors', async () => {
    const disabled = withProvider(() =>
      useHasLinkAccount({ email: 'a@b.c', enabled: false })
    );
    await act(flush);
    expect(disabled.result.current.status).toBe('idle');
    await expect(disabled.result.current.reload()).rejects.toThrow(
      'useHasLinkAccount is disabled.'
    );
    expect(native.hasLinkAccount).not.toHaveBeenCalled();

    native.hasLinkAccount.mockResolvedValue({
      error: { code: 'Failed', message: 'Lookup failed' },
    });
    const failed = withProvider(() => useHasLinkAccount({ email: 'a@b.c' }));
    await act(flush);
    expect(failed.result.current.status).toBe('error');
    expect(failed.result.current.error?.message).toBe('Lookup failed');
  });

  it('reports the provider error and keeps the latest lookup', async () => {
    native.configureOnramp.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Bad config' },
    });
    const failed = withProvider(() => useHasLinkAccount({ email: 'a@b.c' }));
    await act(flush);
    expect(failed.result.current.status).toBe('error');
    expect(failed.result.current.error?.message).toBe('Bad config');

    let first: (value: object) => void = () => {};
    native.hasLinkAccount.mockReturnValueOnce(
      new Promise((resolve) => {
        first = resolve;
      })
    );
    const hook = renderHook(
      ({ email }: { email: string }) => useHasLinkAccount({ email }),
      { wrapper: wrapper(), initialProps: { email: 'a@b.c' } }
    );
    await act(flush);
    hook.rerender({ email: 'b@b.c' });
    await act(flush);
    first({ error: { code: 'Failed', message: 'stale' } });
    await act(flush);
    expect(hook.result.current.status).toBe('ready');

    let second: (value: object) => void = () => {};
    native.hasLinkAccount.mockReturnValueOnce(
      new Promise((resolve) => {
        second = resolve;
      })
    );
    hook.rerender({ email: 'c@b.c' });
    await act(flush);
    native.hasLinkAccount.mockResolvedValueOnce({ hasLinkAccount: false });
    hook.rerender({ email: 'd@b.c' });
    await act(flush);
    second({ hasLinkAccount: true });
    await act(flush);
    expect(hook.result.current.hasLinkAccount).toBe(false);
  });

  it('authorizes with the session getter or an override', async () => {
    const hook = withProvider(() => useAuthorizeLink());
    await act(flush);
    expect(hook.result.current.canAuthorize).toBe(true);
    await act(async () => {
      await hook.result.current.authorize();
    });
    expect(hook.result.current.result).toEqual({
      status: 'consented',
      customerId: 'crc_1',
    });
    expect(getAuthIntentId).toHaveBeenCalled();

    const override = jest.fn(async () => 'lai_override');
    const unbound = withProvider(
      () => useAuthorizeLink({ getAuthIntentId: override }),
      false
    );
    await act(flush);
    await act(async () => {
      await unbound.result.current.authorize();
    });
    expect(native.onrampAuthorize).toHaveBeenLastCalledWith('lai_override');

    const none = withProvider(() => useAuthorizeLink(), false);
    await act(flush);
    expect(none.result.current.canAuthorize).toBe(false);
  });

  it('authenticates with a token and registers a user', async () => {
    const auth = withProvider(() =>
      useAuthenticateUserWithToken({
        getLinkAuthTokenClientSecret: async () => 'latc_1',
      })
    );
    await act(flush);
    expect(auth.result.current.canAuthenticate).toBe(true);
    await act(() => auth.result.current.authenticate());
    expect(native.authenticateUserWithToken).toHaveBeenCalledWith('latc_1');

    const register = withProvider(() =>
      useRegisterLinkUser({
        getLinkUserInfo: async () => ({
          email: 'a@b.c',
          phone: '+1',
          country: 'US',
        }),
      })
    );
    await act(flush);
    expect(register.result.current.canSubmit).toBe(true);
    await act(async () => {
      await register.result.current.submit();
    });
    expect(register.result.current.customerId).toBe('crc_1');
    expect(native.registerLinkUser).toHaveBeenCalledWith({
      email: 'a@b.c',
      phone: '+1',
      country: 'US',
    });
  });

  it('updates the phone number', async () => {
    const hook = withProvider(() =>
      useUpdatePhoneNumber({ getPhoneNumber: async () => '+12125551234' })
    );
    await act(flush);
    expect(hook.result.current.canSubmit).toBe(true);
    await act(() => hook.result.current.submit());
    expect(native.updatePhoneNumber).toHaveBeenCalledWith('+12125551234');
  });
});

describe('KYC hooks', () => {
  it('tracks KYC verification through updateAddress', async () => {
    native.presentKycInfoVerification
      .mockResolvedValueOnce({ status: 'UpdateAddress' })
      .mockResolvedValueOnce({ status: 'Confirmed' });
    const hook = withProvider(() => usePresentKycInfoVerification());
    await act(flush);
    expect(hook.result.current.canPresent).toBe(true);
    await act(async () => {
      await hook.result.current.present();
    });
    const pending = hook.result.current.result;
    if (pending?.status !== 'updateAddress') {
      throw new Error('expected updateAddress');
    }
    await act(async () => {
      await pending.updateAddress({ city: 'Paris' });
    });
    expect(hook.result.current.result).toEqual({ status: 'confirmed' });
    expect(native.presentKycInfoVerification).toHaveBeenLastCalledWith({
      city: 'Paris',
    });
  });

  it('presents attestation and identity verification', async () => {
    const hook = withProvider(() => ({
      attestation: usePresentUserAttestation(),
      identity: useVerifyIdentity(),
    }));
    await act(flush);
    expect(hook.result.current.attestation.canPresent).toBe(true);
    await act(() => hook.result.current.attestation.present());
    await act(() => hook.result.current.identity.present());
    expect(hook.result.current.attestation.status).toBe('completed');
    expect(hook.result.current.identity.status).toBe('completed');
    expect(native.presentUserAttestation).toHaveBeenCalled();
    expect(native.verifyIdentity).toHaveBeenCalled();
  });

  it('loads missing identifiers and loads on demand while disabled', async () => {
    const hook = withProvider(() => useRetrieveMissingIdentifiers());
    expect(hook.result.current.status).toBe('loading');
    await act(flush);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.requirements?.carfTinRequired).toBe(true);
    expect(hook.result.current.canLoad).toBe(true);
    await act(() => hook.result.current.reload());

    const manual = withProvider(() =>
      useRetrieveMissingIdentifiers({ enabled: false })
    );
    await act(flush);
    expect(manual.result.current.status).toBe('idle');
    await act(async () => {
      await manual.result.current.load();
    });
    expect(manual.result.current.status).toBe('ready');
  });

  it('submits identifiers', async () => {
    const hook = withProvider(() =>
      useSubmitIdentifiers({
        getIdentifiers: async () => [{ type: 'tin', value: '1' }],
      })
    );
    await act(flush);
    expect(hook.result.current.canSubmit).toBe(true);
    await act(async () => {
      await hook.result.current.submit();
    });
    expect(hook.result.current.result?.completed).toBe(true);
    expect(native.submitIdentifiers).toHaveBeenCalledWith([
      { type: 'tin', value: '1' },
    ]);
  });
});

describe('wallet and checkout hooks', () => {
  it('registers a wallet', async () => {
    const hook = withProvider(() =>
      useRegisterWalletAddress({
        getWallet: async () => ({
          walletAddress: '0xabc',
          network: CryptoNetwork.base,
        }),
      })
    );
    await act(flush);
    expect(hook.result.current.canSubmit).toBe(true);
    await act(() => hook.result.current.submit());
    expect(native.registerWalletAddress).toHaveBeenCalledWith('0xabc', 'base');
  });

  it('collects a payment method and mints a token', async () => {
    const hook = withProvider(() =>
      useCollectPaymentMethod({ paymentMethod: 'Card' })
    );
    await act(flush);
    await expect(
      hook.result.current.createCryptoPaymentToken()
    ).rejects.toThrow('Call collect first.');
    expect(hook.result.current.canCollect).toBe(true);
    await act(async () => {
      await hook.result.current.collect();
    });
    expect(hook.result.current.displayData?.label).toBe('Visa');
    expect(hook.result.current.kycInfo).toBeUndefined();
    await expect(hook.result.current.createCryptoPaymentToken()).resolves.toBe(
      'cpt_1'
    );

    const params = { googlePay: { currencyCode: 'USD', amount: 1 } };
    const platform = withProvider(() =>
      useCollectPaymentMethod({
        paymentMethod: 'PlatformPay',
        platformPayParams: params,
      })
    );
    await act(flush);
    await act(async () => {
      await platform.result.current.collect();
    });
    expect(native.collectPaymentMethod).toHaveBeenLastCalledWith(
      'PlatformPay',
      params
    );
  });

  it.each(['Failed', 'Canceled'])(
    'keeps the collected payment method when a later collect returns %s',
    async (code) => {
      const hook = withProvider(() =>
        useCollectPaymentMethod({ paymentMethod: 'Card' })
      );
      await act(flush);
      await act(async () => {
        await hook.result.current.collect();
      });
      native.collectPaymentMethod.mockResolvedValueOnce({
        error: { code, message: 'nope' },
      });
      await act(async () => {
        await expect(hook.result.current.collect()).rejects.toMatchObject({
          code,
        });
      });
      expect(hook.result.current.status).toBe('error');
      expect(hook.result.current.displayData?.label).toBe('Visa');
      await expect(
        hook.result.current.createCryptoPaymentToken()
      ).resolves.toBe('cpt_1');
    }
  );

  it('clears the collected payment method on log out', async () => {
    const hook = withProvider(() => ({
      collect: useCollectPaymentMethod({ paymentMethod: 'Card' }),
      logout: useLogOut(),
    }));
    await act(flush);
    await act(async () => {
      await hook.result.current.collect.collect();
    });
    expect(hook.result.current.collect.displayData?.label).toBe('Visa');
    await act(() => hook.result.current.logout.logOut());
    expect(hook.result.current.collect.displayData).toBeUndefined();
    await expect(
      hook.result.current.collect.createCryptoPaymentToken()
    ).rejects.toThrow('Call collect first.');
  });

  it('clears the collected payment method when the session changes', async () => {
    const first = await createOnramp(client, options);
    const hook = renderHook(
      ({ onramp }: { onramp: OnrampSession }) =>
        useCollectPaymentMethod({ onramp, paymentMethod: 'Card' }),
      { initialProps: { onramp: first } }
    );
    await act(async () => {
      await hook.result.current.collect();
    });
    expect(hook.result.current.displayData?.label).toBe('Visa');
    const second = await createOnramp(client, options);
    hook.rerender({ onramp: second });
    expect(hook.result.current.displayData).toBeUndefined();
    await expect(
      hook.result.current.createCryptoPaymentToken()
    ).rejects.toThrow('Call collect first.');
    await second.destroy();
  });

  it('fetches a session id and runs checkout', async () => {
    native.performCheckout.mockImplementation(async () => {
      DeviceEventEmitter.emit('onCheckoutClientSecretRequested');
      await flush();
      return {};
    });
    const getCheckoutClientSecret = jest.fn(async (id: string) => `s_${id}`);
    const hook = withProvider(() =>
      useCheckout({
        getSessionId: async () => 'cos_1',
        getCheckoutClientSecret,
      })
    );
    await act(flush);
    expect(hook.result.current.canPresent).toBe(true);
    await act(() => hook.result.current.present());
    expect(native.performCheckout).toHaveBeenCalledWith('cos_1');
    expect(getCheckoutClientSecret).toHaveBeenCalledWith('cos_1');
    expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith('s_cos_1');
    expect(hook.result.current.status).toBe('completed');
  });
});

type HookRow = {
  name: string;
  native: keyof typeof native;
  use: (retry?: boolean) => { status: string; call: () => Promise<unknown> };
  done: string;
};

const retryRows: HookRow[] = [
  {
    name: 'useUpdatePhoneNumber',
    native: 'updatePhoneNumber',
    use: (retry) => {
      const hook = useUpdatePhoneNumber({
        getPhoneNumber: async () => '+1',
        retry,
      });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'useAttachKycInfo',
    native: 'attachKycInfo',
    use: (retry) => {
      const hook = useAttachKycInfo({ getKycInfo: async () => ({}), retry });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'usePresentKycInfoVerification',
    native: 'presentKycInfoVerification',
    use: (retry) => {
      const hook = usePresentKycInfoVerification({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
  {
    name: 'usePresentUserAttestation',
    native: 'presentUserAttestation',
    use: (retry) => {
      const hook = usePresentUserAttestation({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
  {
    name: 'useVerifyIdentity',
    native: 'verifyIdentity',
    use: (retry) => {
      const hook = useVerifyIdentity({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
  {
    name: 'useRetrieveMissingIdentifiers',
    native: 'retrieveMissingIdentifiers',
    use: (retry) => {
      const hook = useRetrieveMissingIdentifiers({ enabled: false, retry });
      return { status: hook.status, call: hook.load };
    },
    done: 'ready',
  },
  {
    name: 'useSubmitIdentifiers',
    native: 'submitIdentifiers',
    use: (retry) => {
      const hook = useSubmitIdentifiers({
        getIdentifiers: async () => [],
        retry,
      });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'useRegisterWalletAddress',
    native: 'registerWalletAddress',
    use: (retry) => {
      const hook = useRegisterWalletAddress({
        getWallet: async () => ({
          walletAddress: '0x1',
          network: CryptoNetwork.base,
        }),
        retry,
      });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'useDeleteWalletAddress',
    native: 'deleteWalletAddress',
    use: (retry) => {
      const hook = useDeleteWalletAddress({
        getWalletId: async () => 'ccw_1',
        retry,
      });
      return { status: hook.status, call: hook.deleteWalletAddress };
    },
    done: 'completed',
  },
  {
    name: 'useGetWalletOwnershipChallenge',
    native: 'getWalletOwnershipChallenge',
    use: (retry) => {
      const hook = useGetWalletOwnershipChallenge({
        getWallet: async () => ({
          walletAddress: '0x1',
          network: CryptoNetwork.base,
        }),
        retry,
      });
      return { status: hook.status, call: hook.getChallenge };
    },
    done: 'completed',
  },
  {
    name: 'useSubmitWalletOwnershipSignature',
    native: 'submitWalletOwnershipSignature',
    use: (retry) => {
      const hook = useSubmitWalletOwnershipSignature({
        getSignature: async () => ({ challengeId: 'woc_1', signature: 's' }),
        retry,
      });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'useFulfillKycRequirements',
    native: 'fulfillKycRequirements',
    use: (retry) => {
      const hook = useFulfillKycRequirements({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
  {
    name: 'usePresentTermsAndConditionsIfNeeded',
    native: 'presentTermsAndConditionsIfNeeded',
    use: (retry) => {
      const hook = usePresentTermsAndConditionsIfNeeded({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
  {
    name: 'usePresentTermsOfServiceIfNeeded',
    native: 'presentTermsOfServiceIfNeeded',
    use: (retry) => {
      const hook = usePresentTermsOfServiceIfNeeded({ retry });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
];

const noRetryRows: HookRow[] = [
  {
    name: 'useAuthenticateUserWithToken',
    native: 'authenticateUserWithToken',
    use: () => {
      const hook = useAuthenticateUserWithToken({
        getLinkAuthTokenClientSecret: async () => 'latc',
      });
      return { status: hook.status, call: hook.authenticate };
    },
    done: 'completed',
  },
  {
    name: 'useRegisterLinkUser',
    native: 'registerLinkUser',
    use: () => {
      const hook = useRegisterLinkUser({
        getLinkUserInfo: async () => ({
          email: 'a',
          phone: '+1',
          country: 'US',
        }),
      });
      return { status: hook.status, call: hook.submit };
    },
    done: 'completed',
  },
  {
    name: 'useLogOut',
    native: 'logout',
    use: () => {
      const hook = useLogOut();
      return { status: hook.status, call: hook.logOut };
    },
    done: 'completed',
  },
  {
    name: 'useCollectPaymentMethod',
    native: 'collectPaymentMethod',
    use: () => {
      const hook = useCollectPaymentMethod({ paymentMethod: 'Card' });
      return { status: hook.status, call: hook.collect };
    },
    done: 'completed',
  },
  {
    name: 'useCheckout',
    native: 'performCheckout',
    use: () => {
      const hook = useCheckout({
        getSessionId: async () => 'cos',
        getCheckoutClientSecret: async () => 'secret',
      });
      return { status: hook.status, call: hook.present };
    },
    done: 'completed',
  },
];

describe('wallet ownership, KYC requirement, and partner terms hooks', () => {
  it('deletes a wallet, gets a challenge, and submits a signature', async () => {
    const hook = withProvider(() => ({
      remove: useDeleteWalletAddress({ getWalletId: async () => 'ccw_1' }),
      challenge: useGetWalletOwnershipChallenge({
        getWallet: async () => ({
          walletAddress: '0xabc',
          network: CryptoNetwork.ethereum,
        }),
      }),
      signature: useSubmitWalletOwnershipSignature({
        getSignature: async () => ({
          challengeId: 'woc_1',
          signature: '0xsig',
        }),
      }),
    }));
    await act(flush);
    expect(hook.result.current.remove.canDelete).toBe(true);
    expect(hook.result.current.challenge.canGetChallenge).toBe(true);
    expect(hook.result.current.signature.canSubmit).toBe(true);
    await act(() => hook.result.current.remove.deleteWalletAddress());
    expect(native.deleteWalletAddress).toHaveBeenCalledWith('ccw_1');
    await act(async () => {
      await hook.result.current.challenge.getChallenge();
    });
    expect(native.getWalletOwnershipChallenge).toHaveBeenCalledWith(
      '0xabc',
      'ethereum'
    );
    expect(hook.result.current.challenge.challenge?.challengeId).toBe('woc_1');
    await act(async () => {
      await hook.result.current.signature.submit();
    });
    expect(native.submitWalletOwnershipSignature).toHaveBeenCalledWith(
      'woc_1',
      '0xsig'
    );
    expect(
      hook.result.current.signature.consumerWallet?.verifiedOwnership
    ).toBe(true);
  });

  it('presents KYC requirements and partner terms with default options', async () => {
    const hook = withProvider(() => ({
      kyc: useFulfillKycRequirements(),
      conditions: usePresentTermsAndConditionsIfNeeded(),
      service: usePresentTermsOfServiceIfNeeded(),
    }));
    await act(flush);
    expect(hook.result.current.kyc.canPresent).toBe(true);
    await act(async () => {
      await hook.result.current.kyc.present();
      await hook.result.current.conditions.present();
      await hook.result.current.service.present();
    });
    expect(hook.result.current.kyc.result).toEqual({ status: 'submitted' });
    expect(hook.result.current.conditions.result).toEqual({
      status: 'accepted',
    });
    expect(hook.result.current.service.result).toEqual({
      status: 'notRequired',
    });
  });
});

describe('Samsung Pay and token display data hooks', () => {
  it('checks Samsung Pay support and reloads', async () => {
    const hook = withProvider(() => useIsSamsungPaySupported());
    expect(hook.result.current.status).toBe('loading');
    await act(flush);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.supported).toBe(true);
    native.isSamsungPaySupported.mockResolvedValue(false);
    await act(() => hook.result.current.reload());
    expect(hook.result.current.supported).toBe(false);

    const disabled = withProvider(() =>
      useIsSamsungPaySupported({ enabled: false })
    );
    await act(flush);
    expect(disabled.result.current.status).toBe('idle');
    await expect(disabled.result.current.reload()).rejects.toThrow(
      'useIsSamsungPaySupported is disabled.'
    );
  });

  it('collects Samsung Pay', async () => {
    const params = {
      samsungPay: { currencyCode: 'USD', amount: 1, orderNumber: 'o_1' },
    };
    const hook = withProvider(() =>
      useCollectPaymentMethod({
        paymentMethod: 'SamsungPay',
        platformPayParams: params,
      })
    );
    await act(flush);
    await act(async () => {
      await hook.result.current.collect();
    });
    expect(native.collectPaymentMethod).toHaveBeenLastCalledWith(
      'SamsungPay',
      params
    );
  });

  it('loads display data and loads again when the token changes', async () => {
    const card: CryptoPaymentToken = {
      card: { brand: 'visa', funding: 'credit', last4: '4242' },
    };
    const hook = renderHook(
      ({ token }: { token: CryptoPaymentToken }) =>
        useCryptoTokenDisplayData({ token }),
      { wrapper: wrapper(), initialProps: { token: card } }
    );
    await act(flush);
    expect(hook.result.current.status).toBe('ready');
    expect(hook.result.current.displayData?.label).toBe('Link');
    expect(native.getCryptoTokenDisplayData).toHaveBeenCalledWith(card);

    hook.rerender({ token: { card: { ...card.card } } });
    await act(flush);
    expect(native.getCryptoTokenDisplayData).toHaveBeenCalledTimes(1);

    const bank: CryptoPaymentToken = {
      us_bank_account: { bank_name: 'Chase', last4: '6789' },
    };
    hook.rerender({ token: bank });
    await act(flush);
    expect(native.getCryptoTokenDisplayData).toHaveBeenLastCalledWith(bank);
    await act(() => hook.result.current.reload());
    expect(native.getCryptoTokenDisplayData).toHaveBeenCalledTimes(3);

    const disabled = withProvider(() =>
      useCryptoTokenDisplayData({ token: card, enabled: false })
    );
    await act(flush);
    expect(disabled.result.current.status).toBe('idle');
  });
});

describe('Link auth retry per hook', () => {
  it.each(retryRows.map((row) => [row.name, row] as const))(
    '%s refreshes Link auth once and retries once',
    async (_name, row) => {
      native[row.native].mockResolvedValueOnce(authError);
      const hook = withProvider(() => row.use());
      await act(flush);
      await act(async () => {
        await hook.result.current.call();
      });
      expect(getAuthIntentId).toHaveBeenCalledTimes(1);
      expect(native.onrampAuthorize).toHaveBeenCalledTimes(1);
      expect(native.onrampAuthorize).toHaveBeenCalledWith('lai_1');
      expect(native[row.native]).toHaveBeenCalledTimes(2);
      expect(hook.result.current.status).toBe(row.done);
    }
  );

  it.each(retryRows.map((row) => [row.name, row] as const))(
    '%s surfaces the auth error with retry: false',
    async (_name, row) => {
      native[row.native].mockResolvedValue(authError);
      const hook = withProvider(() => row.use(false));
      await act(flush);
      await act(() =>
        expect(hook.result.current.call()).rejects.toThrow('Session expired')
      );
      expect(getAuthIntentId).not.toHaveBeenCalled();
      expect(native[row.native]).toHaveBeenCalledTimes(1);
      expect(hook.result.current.status).toBe('error');
    }
  );

  it.each(noRetryRows.map((row) => [row.name, row] as const))(
    '%s does not refresh Link auth',
    async (_name, row) => {
      native[row.native].mockResolvedValue(authError);
      const hook = withProvider(() => row.use());
      await act(flush);
      await act(() =>
        expect(hook.result.current.call()).rejects.toThrow('Session expired')
      );
      expect(getAuthIntentId).not.toHaveBeenCalled();
      expect(native.onrampAuthorize).not.toHaveBeenCalled();
      expect(native[row.native]).toHaveBeenCalledTimes(1);
      expect(hook.result.current.status).toBe('error');
    }
  );

  it('useHasLinkAccount does not refresh Link auth', async () => {
    native.hasLinkAccount.mockResolvedValue(authError);
    const hook = withProvider(() => useHasLinkAccount({ email: 'a@b.c' }));
    await act(flush);
    expect(hook.result.current.status).toBe('error');
    expect(getAuthIntentId).not.toHaveBeenCalled();
    expect(native.hasLinkAccount).toHaveBeenCalledTimes(1);
  });

  it('useAuthorizeLink mints once and does not retry its own auth error', async () => {
    native.onrampAuthorize.mockResolvedValue(authError);
    const hook = withProvider(() => useAuthorizeLink());
    await act(flush);
    await act(() =>
      expect(hook.result.current.authorize()).rejects.toThrow('Session expired')
    );
    expect(getAuthIntentId).toHaveBeenCalledTimes(1);
    expect(native.onrampAuthorize).toHaveBeenCalledTimes(1);
    expect(hook.result.current.status).toBe('error');
  });
});

describe('probe and unmount behavior', () => {
  it('reports loading, not the previous value, when the email changes', async () => {
    const hook = renderHook(
      ({ email }: { email: string }) => useHasLinkAccount({ email }),
      { wrapper: wrapper(), initialProps: { email: 'a@b.c' } }
    );
    await act(flush);
    expect(hook.result.current.hasLinkAccount).toBe(true);
    native.hasLinkAccount.mockReturnValue(new Promise(() => {}));
    hook.rerender({ email: 'new@b.c' });
    expect(hook.result.current.status).toBe('loading');
    expect(hook.result.current.hasLinkAccount).toBeUndefined();
  });

  it('settles a probe without updating an unmounted hook', async () => {
    let finish: (value: object) => void = () => {};
    native.hasLinkAccount.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const onramp = await createOnramp(client, options);
    const hook = renderHook(() =>
      useHasLinkAccount({ email: 'a@b.c', onramp })
    );
    await act(flush);
    expect(hook.result.current.status).toBe('loading');
    hook.unmount();
    finish({ hasLinkAccount: true });
    await flush();
    expect(hook.result.current.status).toBe('loading');
    expect(hook.result.current.hasLinkAccount).toBeUndefined();
  });

  it('settles an action without updating an unmounted hook', async () => {
    let finish: (value: object) => void = () => {};
    native.logout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const onramp = await createOnramp(client, options);
    const hook = renderHook(() => useLogOut({ onramp }));
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = hook.result.current.logOut();
    });
    hook.unmount();
    finish({});
    await expect(done).resolves.toBeUndefined();
    expect(hook.result.current.status).toBe('pending');
  });
});
