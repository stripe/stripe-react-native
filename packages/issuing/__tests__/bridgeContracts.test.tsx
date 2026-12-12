/**
 * Bridge contract fixtures for the issuing family, JS side: each fixture's
 * input is passed through the issuing API, and the test asserts the exact
 * arguments that reach the TurboModule or the native component. The native
 * halves live in packages/issuing/ios/Tests and
 * packages/issuing/android/src/test/.../bridgecontracts.
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import { TurboModuleRegistry } from 'react-native';
import { render } from '@testing-library/react-native';
import { createStripeClient } from '@stripe/react-native-core';
import { canAddCardToWallet } from '../src/canAddCardToWallet';
import NativeStripeIssuingAddToWalletButton from '../src/specs/NativeStripeIssuingAddToWalletButton';

const FUNCTION = '$function';

type Fixture = {
  method: string;
  input: Record<string, any>;
};

const fixturesDir = path.join(
  __dirname,
  '../../bridge-contracts/fixtures/issuing'
);
const fixtures = fs
  .readdirSync(fixturesDir)
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => ({
    name: path.join('issuing', file),
    fixture: JSON.parse(
      fs.readFileSync(path.join(fixturesDir, file), 'utf8')
    ) as Fixture,
  }));

/** Fixture input as an app would pass it: "$function" becomes a function. */
function toJs(value: any): any {
  if (value === FUNCTION) return jest.fn();
  if (Array.isArray(value)) return value.map(toJs);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toJs(item)])
    );
  }
  return value;
}

/** What reached native, written the way fixtures write it. */
function fromNative(value: any): any {
  if (typeof value === 'function') return FUNCTION;
  if (Array.isArray(value)) return value.map(fromNative);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fromNative(item)])
    );
  }
  return value;
}

const issuingNative = {
  canAddCardToWallet: jest.fn(async () => ({ canAddCard: true })),
};
const otherModules: Record<string, jest.Mock> = {};

type Call = { mock: jest.Mock; args: any[] };

/**
 * Renders the component with the fixture props and records the props its
 * native component receives, keyed like the fixture input.
 */
function renderedProps(
  element: React.ReactElement,
  nativeComponent: React.ComponentType<any>,
  keys: string[]
): Call {
  const { UNSAFE_getByType } = render(element);
  const props = UNSAFE_getByType(nativeComponent).props;
  const mock = jest.fn();
  mock(Object.fromEntries(keys.map((key) => [key, props[key]])));
  return { mock, args: [] };
}

const adapters: Record<string, (input: Record<string, any>) => Promise<Call>> =
  {
    'StripeIssuing.canAddCardToWallet': async ({ params }) => {
      const { client, ...card } = params;
      await canAddCardToWallet(
        createStripeClient({
          publishableKey: client.publishableKey,
          stripeAccountId: client.stripeAccountId,
        }),
        card
      );
      return { mock: issuingNative.canAddCardToWallet, args: [params] };
    },
    'component:StripeIssuingAddToWalletButton': async (input) => {
      const call = renderedProps(
        <NativeStripeIssuingAddToWalletButton {...toJs(input)} />,
        NativeStripeIssuingAddToWalletButton,
        Object.keys(input)
      );
      return { ...call, args: [input] };
    },
  };

const originalGetEnforcing =
  TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeIssuing') {
      return issuingNative;
    }
    if (name === 'StripeSdk' || name === 'StripeUnextracted') {
      otherModules[name] ??= jest.fn();
      return { canAddCardToWallet: otherModules[name] };
    }
    return originalGetEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('finds the issuing fixtures', () => {
  expect(fixtures.length).toBeGreaterThan(0);
});

describe.each(fixtures)('$name', ({ fixture }) => {
  it('passes the fixture input to the TurboModule unchanged', async () => {
    const adapter = adapters[fixture.method];
    if (!adapter) {
      throw new Error(`No JS adapter for ${fixture.method}`);
    }
    const { mock, args } = await adapter(fixture.input);
    expect(mock).toHaveBeenCalledTimes(1);
    if (fixture.method.startsWith('StripeIssuing.')) {
      expect(issuingNative.canAddCardToWallet).toHaveBeenCalledTimes(1);
      for (const other of Object.values(otherModules)) {
        expect(other).not.toHaveBeenCalled();
      }
    }
    const received = fromNative(mock.mock.calls[0]);
    while (received.length > args.length && received.at(-1) === undefined) {
      received.pop();
    }
    expect(received).toEqual(args);
  });
});
