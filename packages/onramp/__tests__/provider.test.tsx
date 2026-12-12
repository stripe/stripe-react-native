import React, { useEffect } from 'react';
import { DeviceEventEmitter } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  createStripeClient,
  installStripeClient,
  useStripeClient,
} from '@stripe/react-native-core';
import {
  hasLinkAccount,
  performCheckout,
  refreshLinkAuth,
  StripeOnrampProvider,
  useLogOut,
  useOnramp,
  type CreateOnrampOptions,
  type OnrampSession,
  type UseOnrampResult,
} from '../src';
import * as sessionModule from '../src/session';

const createOnrampActual = sessionModule.createOnramp;
// react-test-renderer ships no types, and the strict mode option is internal.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const TestRenderer = require('react-test-renderer');
import { flush, native, resetNative } from '../testing/native';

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
const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const client = createStripeClient({ publishableKey: 'pk_test' });
const options: CreateOnrampOptions = {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' },
};

type Props = Partial<React.ComponentProps<typeof StripeOnrampProvider>>;

function mount(props: Props = {}) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <StripeOnrampProvider client={client} getConfiguration={options} {...props}>
      {children}
    </StripeOnrampProvider>
  );
  return renderHook(() => useOnramp(), { wrapper });
}

beforeEach(() => {
  install.mockClear();
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  resetNative();
});

it('throws without a provider', () => {
  expect(() => renderHook(() => useOnramp())).toThrow(
    'useOnramp requires StripeOnrampProvider.'
  );
});

it('starts loading and becomes ready', async () => {
  const hook = mount();
  expect(hook.result.current.status).toBe('loading');
  await act(flush);
  expect(hook.result.current.status).toBe('ready');
  expect(hook.result.current.error).toBeNull();
  await expect(
    hasLinkAccount(
      hook.result.current as Extract<UseOnrampResult, { status: 'ready' }>,
      'a@b.c'
    )
  ).resolves.toBe(true);
});

it('uses the StripeClientProvider client and a configuration getter', async () => {
  contextClient.mockReturnValue(client);
  const getConfiguration = jest.fn(async () => options);
  const hook = mount({ client: undefined, getConfiguration });
  await act(flush);
  expect(hook.result.current.status).toBe('ready');
  expect(getConfiguration).toHaveBeenCalledTimes(1);
  expect(native.configureOnramp).toHaveBeenCalledWith(options, {
    publishableKey: 'pk_test',
  });
  expect(install).not.toHaveBeenCalled();
});

it('fails with client_mismatch when native configure rejects the provider client', async () => {
  native.configureOnramp.mockResolvedValueOnce({
    error: {
      code: 'Failed',
      message:
        'configureOnramp on iOS can only use the installed Stripe client.',
      stripeErrorCode: 'client_mismatch',
    },
  });
  const hook = mount();
  await act(flush);
  expect(hook.result.current.status).toBe('error');
  expect(hook.result.current.error).toMatchObject({
    code: 'Failed',
    stripeErrorCode: 'client_mismatch',
  });
  expect(native.configureOnramp).toHaveBeenCalledWith(options, {
    publishableKey: 'pk_test',
  });
  expect(install).not.toHaveBeenCalled();
  expect(native.initialise).not.toHaveBeenCalled();
});

it('reports an error without a client', async () => {
  const hook = mount({ client: undefined });
  await act(flush);
  expect(hook.result.current.status).toBe('error');
  expect(hook.result.current.error?.message).toMatch(
    'StripeOnrampProvider requires a StripeClient'
  );
});

it('reports native and non-Error failures', async () => {
  native.configureOnramp.mockResolvedValue({
    error: { code: 'Failed', message: 'Bad config' },
  });
  const hook = mount();
  await act(flush);
  expect(hook.result.current.error?.message).toBe('Bad config');

  const thrown = mount({
    getConfiguration: () => Promise.reject('plain'),
  });
  await act(flush);
  expect(thrown.result.current.status).toBe('error');
  expect(thrown.result.current.error?.message).toBe('plain');
});

it('destroys and reloads the session', async () => {
  const hook = mount();
  await act(flush);
  const ready = hook.result.current as Extract<
    UseOnrampResult,
    { status: 'ready' }
  >;
  await act(() => hook.result.current.destroy());
  expect(hook.result.current.status).toBe('destroyed');
  await expect(hasLinkAccount(ready, 'a@b.c')).rejects.toThrow('destroyed');
  await act(() => hook.result.current.destroy());
  expect(hook.result.current.status).toBe('destroyed');

  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  expect(hook.result.current.status).toBe('loading');
  await act(flush);
  await reloaded;
  expect(hook.result.current.status).toBe('ready');
  expect(native.configureOnramp).toHaveBeenCalledTimes(2);
});

it('destroys while loading and stays destroyed', async () => {
  const created: Array<Promise<OnrampSession>> = [];
  const spy = jest
    .spyOn(sessionModule, 'createOnramp')
    .mockImplementation((...args) => {
      const promise = createOnrampActual(...args);
      created.push(promise);
      return promise;
    });
  let finish: (value: object) => void = () => {};
  native.configureOnramp.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const hook = mount();
  await act(flush);
  expect(native.configureOnramp).toHaveBeenCalledTimes(1);
  await act(() => hook.result.current.destroy());
  expect(hook.result.current.status).toBe('destroyed');

  await act(async () => {
    finish({});
    await flush();
  });
  expect(hook.result.current.status).toBe('destroyed');
  await expect(created[0]).resolves.toMatchObject({ status: 'destroyed' });

  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  await act(flush);
  await reloaded;
  expect(hook.result.current.status).toBe('ready');
  await expect(
    hasLinkAccount(
      hook.result.current as Extract<UseOnrampResult, { status: 'ready' }>,
      'a@b.c'
    )
  ).resolves.toBe(true);
  spy.mockRestore();
});

it('skips the native configure when destroyed before the configuration resolves', async () => {
  let resolveConfiguration: (value: CreateOnrampOptions) => void = () => {};
  const hook = mount({
    getConfiguration: () =>
      new Promise<CreateOnrampOptions>((resolve) => {
        resolveConfiguration = resolve;
      }),
  });
  await act(flush);
  await act(() => hook.result.current.destroy());
  await act(async () => {
    resolveConfiguration(options);
    await flush();
  });
  expect(native.configureOnramp).not.toHaveBeenCalled();
  expect(hook.result.current.status).toBe('destroyed');
});

it('resolves a pending reload when destroyed', async () => {
  const hook = mount();
  await act(flush);
  let finish: (value: object) => void = () => {};
  native.configureOnramp.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  await act(flush);
  expect(hook.result.current.status).toBe('loading');
  await act(() => hook.result.current.destroy());
  await expect(reloaded).resolves.toBeUndefined();
  expect(hook.result.current.status).toBe('destroyed');
  await act(async () => {
    finish({});
    await flush();
  });
  expect(hook.result.current.status).toBe('destroyed');
});

it('destroys from the error status', async () => {
  const hook = mount({ client: undefined });
  await act(flush);
  expect(hook.result.current.status).toBe('error');
  await act(() => hook.result.current.destroy());
  expect(hook.result.current.status).toBe('destroyed');
});

it('reports destroyed when a headless createOnramp replaces the session', async () => {
  const hook = mount();
  await act(flush);
  expect(hook.result.current.status).toBe('ready');

  let headless: OnrampSession | null = null;
  await act(async () => {
    headless = await createOnrampActual(client, options);
  });
  expect(hook.result.current.status).toBe('destroyed');
  expect(hook.result.current.error).toBeNull();

  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  await act(flush);
  await reloaded;
  expect(hook.result.current.status).toBe('ready');
  expect(headless!.status).toBe('destroyed');
});

it('reports destroyed when a second provider replaces the session', async () => {
  const first = mount();
  await act(flush);
  expect(first.result.current.status).toBe('ready');
  const second = mount();
  await act(flush);
  expect(second.result.current.status).toBe('ready');
  expect(first.result.current.status).toBe('destroyed');
});

it('destroys the session on unmount', async () => {
  const hook = mount();
  await act(flush);
  const ready = hook.result.current as Extract<
    UseOnrampResult,
    { status: 'ready' }
  >;
  hook.unmount();
  await expect(hasLinkAccount(ready, 'a@b.c')).rejects.toThrow('destroyed');
});

it('destroys a session that resolves after unmount', async () => {
  const created: Array<Promise<OnrampSession>> = [];
  const spy = jest
    .spyOn(sessionModule, 'createOnramp')
    .mockImplementation((...args) => {
      const promise = createOnrampActual(...args);
      created.push(promise);
      return promise;
    });
  let finish: (value: object) => void = () => {};
  native.configureOnramp.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const hook = mount();
  await act(flush);
  hook.unmount();
  finish({});
  await act(flush);
  expect(created).toHaveLength(1);
  await expect(created[0]).resolves.toMatchObject({ status: 'destroyed' });
  expect(hook.result.current.status).toBe('loading');

  let fail: (value: object) => void = () => {};
  native.configureOnramp.mockReturnValue(
    new Promise((resolve) => {
      fail = resolve;
    })
  );
  const late = mount();
  await act(flush);
  late.unmount();
  fail({ error: { code: 'Failed', message: 'late' } });
  await act(flush);
  expect(native.configureOnramp).toHaveBeenCalledTimes(2);
  expect(late.result.current.status).toBe('loading');
  spy.mockRestore();
});

it('skips the native configure when unmounted before the configuration resolves', async () => {
  const hook = mount();
  hook.unmount();
  await act(flush);
  expect(native.configureOnramp).not.toHaveBeenCalled();
});

it('keeps the newest session when an older configuration resolves last', async () => {
  const resolvers: Array<(value: CreateOnrampOptions) => void> = [];
  const getConfiguration = () =>
    new Promise<CreateOnrampOptions>((resolve) => resolvers.push(resolve));
  const hook = mount({ getConfiguration });
  await act(flush);
  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  await act(flush);
  expect(resolvers).toHaveLength(2);

  await act(async () => {
    resolvers[1]!({ ...options, cryptoCustomerId: 'crc_new' });
    await flush();
  });
  await act(async () => {
    resolvers[0]!({ ...options, cryptoCustomerId: 'crc_old' });
    await flush();
  });
  await reloaded;

  expect(native.configureOnramp).toHaveBeenCalledTimes(1);
  expect(native.configureOnramp).toHaveBeenCalledWith(
    expect.objectContaining({ cryptoCustomerId: 'crc_new' }),
    { publishableKey: 'pk_test' }
  );
  expect(hook.result.current.status).toBe('ready');
  await expect(
    hasLinkAccount(
      hook.result.current as Extract<UseOnrampResult, { status: 'ready' }>,
      'a@b.c'
    )
  ).resolves.toBe(true);
});

it('re-creates the session when the client changes', async () => {
  const other = createStripeClient({ publishableKey: 'pk_other' });
  let currentClient = client;
  const hook = renderHook(() => useOnramp(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <StripeOnrampProvider client={currentClient} getConfiguration={options}>
        {children}
      </StripeOnrampProvider>
    ),
  });
  await act(flush);
  const first = hook.result.current as Extract<
    UseOnrampResult,
    { status: 'ready' }
  >;
  currentClient = other;
  hook.rerender({});
  await act(flush);
  expect(native.configureOnramp).toHaveBeenCalledTimes(2);
  expect(native.configureOnramp).toHaveBeenLastCalledWith(options, {
    publishableKey: 'pk_other',
  });
  expect(install).not.toHaveBeenCalled();
  expect(hook.result.current.status).toBe('ready');
  await expect(hasLinkAccount(first, 'a@b.c')).rejects.toThrow('destroyed');
});

it('resolves a pending reload when the provider unmounts mid-reload', async () => {
  const hook = mount();
  await act(flush);
  let finish: (value: object) => void = () => {};
  native.configureOnramp.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  let reloaded: Promise<void> = Promise.resolve();
  act(() => {
    reloaded = hook.result.current.reload();
  });
  await act(flush);
  expect(hook.result.current.status).toBe('loading');
  hook.unmount();
  await expect(reloaded).resolves.toBeUndefined();
  finish({});
  await act(flush);
});

it('releases a pending checkout client secret request when the provider unmounts', async () => {
  let finish: (value: object) => void = () => {};
  native.performCheckout.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const hook = mount();
  await act(flush);
  const ready = hook.result.current as Extract<
    UseOnrampResult,
    { status: 'ready' }
  >;
  const secret = jest.fn(() => new Promise<string>(() => {}));
  const done = performCheckout(ready, 'cos_1', secret);
  DeviceEventEmitter.emit('onCheckoutClientSecretRequested', {
    onrampSessionId: 'cos_1',
  });
  await flush();
  expect(secret).toHaveBeenCalledWith('cos_1');

  hook.unmount();
  await act(flush);
  expect(native.provideCheckoutClientSecret).toHaveBeenCalledWith(null);
  finish({ error: { code: 'Failed', message: 'No client secret' } });
  await expect(done).rejects.toThrow('This Onramp session has been destroyed.');
});

describe('StrictMode', () => {
  // RNTL's renderHook does not double-invoke effects, so render with
  // react-test-renderer's strict mode directly.
  function renderStrict(onStarted: (done: Promise<void>) => void) {
    let status = '';
    let started = false;
    function Probe() {
      const { logOut } = useLogOut();
      useEffect(() => {
        if (!started) {
          started = true;
          onStarted(logOut());
        }
      }, [logOut]);
      status = useOnramp().status;
      return null;
    }
    let renderer: { unmount: () => void };
    return {
      mount: async () => {
        await act(async () => {
          renderer = TestRenderer.create(
            <StripeOnrampProvider client={client} getConfiguration={options}>
              <Probe />
            </StripeOnrampProvider>,
            { unstable_isConcurrent: true, unstable_strictMode: true }
          );
        });
      },
      unmount: () => act(() => renderer.unmount()),
      status: () => status,
    };
  }

  it('logs out a call started on mount and leaves the session not ready', async () => {
    let done: Promise<void> = Promise.resolve();
    const strict = renderStrict((started) => {
      done = started;
    });
    await strict.mount();
    await act(async () => {
      await done;
    });
    expect(strict.status()).toBe('destroyed');
    expect(native.logout).toHaveBeenCalledTimes(1);
  });

  it('still rejects a call started on mount when it unmounts', async () => {
    let finish: (value: object) => void = () => {};
    native.configureOnramp.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    let settled: Promise<unknown> = Promise.resolve();
    const strict = renderStrict((started) => {
      settled = started.then(
        () => null,
        (caught: unknown) => caught
      );
    });
    await strict.mount();
    await strict.unmount();
    expect(await settled).toMatchObject({
      message: 'This Onramp session has been destroyed.',
    });
    finish({});
    await act(flush);
    expect(native.logout).not.toHaveBeenCalled();
  });
});

it('binds the provider getAuthIntentId over the configuration one', async () => {
  const fromConfig = jest.fn(async () => 'lai_config');
  const fromProp = jest.fn(async () => 'lai_prop');
  const hook = mount({
    getConfiguration: { ...options, getAuthIntentId: fromConfig },
    getAuthIntentId: fromProp,
  });
  await act(flush);
  const ready = hook.result.current as Extract<
    UseOnrampResult,
    { status: 'ready' }
  >;
  await refreshLinkAuth(ready);
  expect(native.onrampAuthorize).toHaveBeenCalledWith('lai_prop');
  expect(fromConfig).not.toHaveBeenCalled();

  const configOnly = mount({
    getConfiguration: { ...options, getAuthIntentId: fromConfig },
  });
  await act(flush);
  await refreshLinkAuth(
    configOnly.result.current as Extract<UseOnrampResult, { status: 'ready' }>
  );
  expect(native.onrampAuthorize).toHaveBeenLastCalledWith('lai_config');
});
