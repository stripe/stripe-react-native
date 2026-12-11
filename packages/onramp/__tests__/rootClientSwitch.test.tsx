import React from 'react';
import { AppRegistry, Platform, TurboModuleRegistry, View } from 'react-native';
import { act, render } from '@testing-library/react-native';
import {
  createStripeClient,
  StripeClientProvider,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  StripeOnrampProvider,
  useOnramp,
  type CreateOnrampOptions,
  type UseOnrampResult,
} from '../src';
import { flush, native, resetNative } from '../testing/native';

const options: CreateOnrampOptions = {
  merchantDisplayName: 'Example, Inc.',
  appearance: { style: 'AUTOMATIC' },
};
const clientA = createStripeClient({ publishableKey: 'pk_test_a' });
const clientB = createStripeClient({ publishableKey: 'pk_test_b' });
const mismatch = {
  error: {
    code: 'Failed',
    message: 'Onramp can only use the installed Stripe client.',
    stripeErrorCode: 'client_mismatch',
  },
};

type Params = { publishableKey: string };

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

// Models the native process client: core's install sets it, and on Android
// Onramp's own initialise sets the Onramp module key after core's install.
let processKey: string | null = null;
let onrampModuleKey: string | null = null;
const coreNative = {
  initialise: jest.fn(async (params: Params) => {
    await Promise.resolve();
    processKey = params.publishableKey;
  }),
  configure: jest.fn(async () => undefined),
};

function configureLikeNative(_config: unknown, client: Params) {
  const processMatches = client.publishableKey === processKey;
  const moduleMatches =
    Platform.OS !== 'android' || client.publishableKey === onrampModuleKey;
  return Promise.resolve(processMatches && moduleMatches ? {} : mismatch);
}

let latest: UseOnrampResult | null = null;

function Probe() {
  latest = useOnramp();
  return null;
}

function tree(client: StripeClient) {
  return (
    <View>
      <StripeClientProvider client={client}>
        <StripeOnrampProvider getConfiguration={options}>
          <Probe />
        </StripeOnrampProvider>
      </StripeClientProvider>
    </View>
  );
}

function current(): UseOnrampResult {
  if (latest == null) {
    throw new Error('The Onramp provider has not rendered.');
  }
  return latest;
}

describe.each(['ios', 'android'] as const)(
  'switching the root client on %s',
  (os) => {
    const originalOS = Platform.OS;

    beforeEach(() => {
      Platform.OS = os;
      processKey = null;
      onrampModuleKey = null;
      resetNative();
      coreNative.initialise.mockClear();
      native.configureOnramp.mockImplementation(configureLikeNative);
      native.initialise.mockImplementation(async (params: Params) => {
        onrampModuleKey = params.publishableKey;
      });
      jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation(((name: string) =>
          name === 'StripeSdk'
            ? coreNative
            : getEnforcing(name)) as typeof TurboModuleRegistry.getEnforcing);
      jest
        .spyOn(AppRegistry, 'registerHeadlessTask')
        .mockImplementation(() => {});
    });

    afterEach(() => {
      Platform.OS = originalOS;
      jest.restoreAllMocks();
    });

    it('leaves the Onramp provider in error until reload', async () => {
      latest = null;
      const screen = render(tree(clientA));
      await act(flush);
      expect(current().status).toBe('ready');

      screen.rerender(tree(clientB));
      await act(flush);
      expect(processKey).toBe('pk_test_b');
      // The provider's configure for B reaches native before core's install of
      // B has finished. On Android, Onramp's own initialise for B only starts
      // after core's install resolves, so it always comes after the configure.
      const configureB = native.configureOnramp.mock.invocationCallOrder[1]!;
      if (os === 'android') {
        const onrampInitialiseB =
          native.initialise.mock.invocationCallOrder[1]!;
        expect(configureB).toBeLessThan(onrampInitialiseB);
      }
      expect(current().status).toBe('error');
      expect(current().error).toMatchObject({
        stripeErrorCode: 'client_mismatch',
      });

      let reloaded: Promise<void> = Promise.resolve();
      act(() => {
        reloaded = current().reload();
      });
      await act(flush);
      await reloaded;
      expect(current().status).toBe('ready');
      expect(native.configureOnramp).toHaveBeenLastCalledWith(options, {
        publishableKey: 'pk_test_b',
      });
      screen.unmount();
    });
  }
);
