/**
 * Bridge contract fixtures for OnrampSdk, JS side: each fixture's input is
 * passed through the package API, and the test asserts the exact arguments
 * that reach the TurboModule. The native halves live in
 * android/.../bridgecontracts/OnrampBridgeContractTest.kt and
 * ios/Tests/OnrampBridgeContractTests.swift; the fixture types are checked by
 * packages/bridge-contracts/scripts/check.mjs.
 */
import fs from 'fs';
import path from 'path';
import { TypeScriptParser } from '@react-native/codegen/lib/parsers/typescript/parser';
import * as ts from 'typescript';
import { Platform, TurboModuleRegistry } from 'react-native';
import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import {
  attachKycInfo,
  collectPaymentMethod,
  createOnramp,
  getCryptoTokenDisplayData,
  presentKycInfoVerification,
  registerLinkUser,
  submitIdentifiers,
  type OnrampSession,
} from '../src';
import { native, resetNative } from '../testing/native';

type Fixture = { method: string; input: Record<string, any> };
type Call = { mock: jest.Mock; args: unknown[] };

const fixturesDir = path.join(__dirname, '../../bridge-contracts/fixtures');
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
  }))
  .filter(({ fixture }) => fixture.method.startsWith('OnrampSdk.'));

/** Parameter count of each spec method, as codegen reads it for the native signature. */
const specArity: Record<string, number> = (() => {
  const schema = new TypeScriptParser().parseFile(
    path.join(__dirname, '../src/specs/NativeOnrampSdkModule.ts')
  );
  const arity: Record<string, number> = {};
  for (const nativeModule of Object.values(schema.modules)) {
    if (nativeModule.type !== 'NativeModule') continue;
    for (const method of nativeModule.spec.methods) {
      const fn =
        method.typeAnnotation.type === 'NullableTypeAnnotation'
          ? method.typeAnnotation.typeAnnotation
          : method.typeAnnotation;
      arity[method.name] = fn.params.length;
    }
  }
  return arity;
})();

/**
 * Native calls whose argument count differs from the spec. Android rejects a
 * short call and iOS shifts the promise blocks into the missing arguments.
 */
function arityMismatches(methods: Record<string, jest.Mock>): string[] {
  return Object.entries(methods).flatMap(([name, mock]) =>
    mock.mock.calls
      .filter((call) => call.length !== specArity[name])
      .map(
        (call) =>
          `OnrampSdk.${name} called with ${call.length} arguments; the spec declares ${specArity[name]}`
      )
  );
}

const PROCESS_KEY = 'pk_test_bridge_contracts';
const options = {
  merchantDisplayName: 'Bridge Contracts, Inc.',
  appearance: {},
};

function session(): Promise<OnrampSession> {
  return createOnramp(
    createStripeClient({ publishableKey: PROCESS_KEY }),
    options
  );
}

/** A mock holding only the latest call, for methods a session call reaches more than once. */
function lastCall(mock: jest.Mock): jest.Mock {
  const latest = jest.fn();
  latest(...mock.mock.calls[mock.mock.calls.length - 1]);
  return latest;
}

async function withPlatform<T>(
  os: typeof Platform.OS,
  run: () => Promise<T>
): Promise<T> {
  const original = Platform.OS;
  Platform.OS = os;
  try {
    return await run();
  } finally {
    Platform.OS = original;
  }
}

/**
 * Calls the package API for a fixture and returns the TurboModule mock that
 * should have received the fixture input, with the expected arguments.
 */
const adapters: Record<string, (input: Record<string, any>) => Promise<Call>> =
  {
    'OnrampSdk.initialise': async ({ params }) => {
      await withPlatform('android', () =>
        installStripeClient(
          createStripeClient({
            publishableKey: params.publishableKey,
            stripeAccountId: params.stripeAccountId,
          })
        )
      );
      const { appInfo } = native.initialise.mock.calls[0][0];
      return {
        mock: native.initialise,
        args: [
          {
            publishableKey: params.publishableKey,
            stripeAccountId: params.stripeAccountId,
            appInfo,
          },
        ],
      };
    },
    // The package always sends the session's client. A fixture without a
    // client runs on the process client.
    'OnrampSdk.configureOnramp': async ({ config, client }) => {
      const sent = client ?? { publishableKey: PROCESS_KEY };
      await createOnramp(createStripeClient(sent), config);
      return { mock: native.configureOnramp, args: [config, sent] };
    },
    'OnrampSdk.registerLinkUser': async ({ info }) => {
      await registerLinkUser(await session(), info);
      return { mock: native.registerLinkUser, args: [info] };
    },
    'OnrampSdk.attachKycInfo': async ({ kycInfo }) => {
      await attachKycInfo(await session(), kycInfo);
      return { mock: native.attachKycInfo, args: [kycInfo] };
    },
    'OnrampSdk.submitIdentifiers': async ({ identifiers }) => {
      await submitIdentifiers(await session(), identifiers);
      return { mock: native.submitIdentifiers, args: [identifiers] };
    },
    // The package sends an address only after native asks for an update.
    'OnrampSdk.presentKycInfoVerification': async ({ updatedAddress }) => {
      native.presentKycInfoVerification.mockResolvedValueOnce({
        status: 'UpdateAddress',
      });
      const result = await presentKycInfoVerification(await session());
      if (result.status !== 'updateAddress') {
        throw new Error('expected updateAddress');
      }
      await result.updateAddress(updatedAddress);
      return {
        mock: lastCall(native.presentKycInfoVerification),
        args: [updatedAddress],
      };
    },
    'OnrampSdk.collectPaymentMethod': async ({
      paymentMethod,
      platformPayParams,
    }) => {
      await collectPaymentMethod(
        await session(),
        paymentMethod,
        platformPayParams
      );
      return {
        mock: native.collectPaymentMethod,
        args: [paymentMethod, platformPayParams],
      };
    },
    'OnrampSdk.getCryptoTokenDisplayData': async ({ token }) => {
      await getCryptoTokenDisplayData(await session(), token);
      return { mock: native.getCryptoTokenDisplayData, args: [token] };
    },
  };

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

beforeEach(() => {
  resetNative();
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeSdk') {
      return {
        initialise: jest.fn(async () => undefined),
        configure: jest.fn(async () => undefined),
      };
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  try {
    expect(
      arityMismatches(native as unknown as Record<string, jest.Mock>)
    ).toEqual([]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('finds the Onramp fixtures', () => {
  expect(fixtures.length).toBeGreaterThan(0);
});

it('reports a native call whose argument count differs from the spec', () => {
  const configureOnramp = jest.fn();
  configureOnramp({});
  expect(arityMismatches({ configureOnramp })).toEqual([
    'OnrampSdk.configureOnramp called with 1 arguments; the spec declares 2',
  ]);
});

/** `native.<method>(…)` calls in the package sources, with their argument count. */
function sourceNativeCalls(): { site: string; name: string; args: number }[] {
  const srcDir = path.join(__dirname, '../src');
  const calls: { site: string; name: string; args: number }[] = [];
  const files = (fs.readdirSync(srcDir, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => !/(^|\/)specs\//.test(file));
  for (const file of files) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(path.join(srcDir, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.expression.getText(source) === 'native' &&
        node.expression.name.text in specArity
      ) {
        const { line } = source.getLineAndCharacterOfPosition(
          node.getStart(source)
        );
        calls.push({
          site: `packages/onramp/src/${file}:${line + 1}`,
          name: node.expression.name.text,
          args: node.arguments.some(ts.isSpreadElement)
            ? -1
            : node.arguments.length,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

it('passes every spec argument at each native call site in the package', () => {
  const calls = sourceNativeCalls();
  expect(calls.length).toBeGreaterThan(20);
  expect(
    calls
      .filter((call) => call.args !== specArity[call.name])
      .map(
        (call) =>
          `${call.site}: OnrampSdk.${call.name} called with ${call.args} arguments; the spec declares ${specArity[call.name]}`
      )
  ).toEqual([]);
});

describe.each(fixtures)('$name', ({ fixture }) => {
  it('passes the fixture input to the TurboModule unchanged', async () => {
    const adapter = adapters[fixture.method];
    if (!adapter) {
      throw new Error(`No JS adapter for ${fixture.method}`);
    }
    const { mock, args } = await adapter(fixture.input);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]).toEqual(args);
  });
});
