import React from 'react';
import { TurboModuleRegistry } from 'react-native';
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
  useAuthenticateUserWithToken,
  useAuthorizeLink,
  useHasLinkAccount,
  useLogOut,
  useOnramp,
  useRegisterLinkUser,
  useUpdatePhoneNumber,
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
};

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
