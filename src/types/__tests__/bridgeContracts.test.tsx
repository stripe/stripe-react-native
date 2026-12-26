/**
 * Bridge contract fixtures, JS side: this file loads every shared fixture and
 * checks that initialise sends appInfo from the root package.json. The native
 * halves live in ios/Tests/BridgeContractTests.swift and
 * android/.../bridgecontracts/BridgeContractTest.kt.
 */
import fs from 'fs';
import path from 'path';
import NativeStripeSdk from '../../specs/NativeStripeSdkModule';
import { initStripe } from '../../components/StripeProvider';
import pjson from '../../../package.json';

function mockTurboModule() {
  const methods: Record<string | symbol, jest.Mock> = {};
  return {
    __esModule: true,
    default: new Proxy(
      {},
      {
        get: (_, name) => {
          methods[name] ??= jest.fn(async () => ({}));
          return methods[name];
        },
      }
    ),
  };
}

jest.mock('../../specs/NativeStripeSdkModule', () => mockTurboModule());

type Fixture = {
  method: string;
  platforms?: Array<'ios' | 'android'>;
  input: Record<string, any>;
};

const fixturesDir = path.join(
  __dirname,
  '../../../packages/bridge-contracts/fixtures'
);
const fixtures = fs
  .readdirSync(fixturesDir)
  .flatMap((family) =>
    fs
      .readdirSync(path.join(fixturesDir, family))
      .filter((file) => file.endsWith('.json'))
      .map((file) => path.join(family, file))
  )
  .sort()
  .map((name) => ({
    name,
    fixture: JSON.parse(
      fs.readFileSync(path.join(fixturesDir, name), 'utf8')
    ) as Fixture,
  }));

const native = NativeStripeSdk as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('finds the shared fixtures', () => {
  expect(fixtures.length).toBeGreaterThan(0);
});

it('sends appInfo from package.json with initialise', async () => {
  await initStripe({ publishableKey: 'pk_test_bridge_contracts' });
  expect(native.initialise.mock.calls[0][0].appInfo).toEqual(
    expect.objectContaining({
      name: pjson.name,
      version: pjson.version,
    })
  );
});
