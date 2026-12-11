/**
 * Bridge contract fixtures for StripeFinancialConnections, JS side: each
 * fixture's input is passed through the package API, and the test asserts the
 * exact arguments that reach the TurboModule. The native halves are
 * packages/financial-connections/ios/Tests/FinancialConnectionsBridgeContractTests.swift
 * and the package's Android FinancialConnectionsBridgeContractTest. The
 * fixture types are checked by packages/bridge-contracts/scripts/check.mjs.
 */
import fs from 'fs';
import path from 'path';
import { TypeScriptParser } from '@react-native/codegen/lib/parsers/typescript/parser';
import * as ts from 'typescript';
import { TurboModuleRegistry } from 'react-native';
import {
  createStripeClient,
  resolveClientArgs,
} from '@stripe/react-native-core';
import {
  collectBankAccountForPayment,
  collectBankAccountForSetup,
  collectBankAccountToken,
  collectFinancialConnectionsAccounts,
  verifyMicrodepositsForPayment,
  verifyMicrodepositsForSetup,
} from '../src';

const FUNCTION = '$function';
const MODULE = 'StripeFinancialConnections';
const packageDir = path.join(__dirname, '..');

type Fixture = {
  method: string;
  platforms?: Array<'ios' | 'android'>;
  input: Record<string, any>;
  expect?: { shared?: Record<string, unknown> };
};

const fixturesDir = path.join(packageDir, '../bridge-contracts/fixtures');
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
  .filter(({ fixture }) => fixture.method.startsWith(`${MODULE}.`));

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

/** Parameter count of each spec method, as codegen reads it for the native signature. */
function specArity(specFile: string): Record<string, number> {
  const parser = new TypeScriptParser();
  const arity: Record<string, number> = {};
  const schema = parser.parseFile(path.join(packageDir, specFile));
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
}

const specArities = specArity(
  'src/specs/NativeStripeFinancialConnectionsModule.ts'
);

const financialConnectionsMethods: Record<string, jest.Mock> = {};
const financialConnections = new Proxy({} as Record<string, jest.Mock>, {
  get(_target, name) {
    const key = String(name);
    financialConnectionsMethods[key] ??= jest.fn(async () => ({}));
    return financialConnectionsMethods[key];
  },
});

function bridgeFinancialConnectionsClient(client: unknown) {
  if (client === null) {
    return null;
  }
  if (client != null && typeof client === 'object') {
    return createStripeClient(
      client as {
        publishableKey: string;
        stripeAccountId?: string;
        merchantIdentifier?: string;
        urlScheme?: string;
      }
    );
  }
  return createStripeClient({ publishableKey: 'pk_test_bridge_contracts' });
}

type Call = {
  mock: jest.Mock;
  args: any[];
  preNativeError?: { code: string; message: string };
};

async function financialConnectionsCall(
  method: jest.Mock,
  run: () => Promise<unknown>,
  args: unknown[]
): Promise<Call> {
  try {
    await run();
  } catch (error) {
    if (method.mock.calls.length > 0) {
      throw error;
    }
    const failed = error as { code?: string; message?: string };
    return {
      mock: method,
      args: [],
      preNativeError: {
        code: String(failed.code),
        message: String(failed.message),
      },
    };
  }
  return { mock: method, args };
}

/**
 * Native calls whose argument count differs from the spec. Android rejects a
 * short call and iOS shifts the promise blocks into the missing arguments.
 */
function arityMismatches(methods: Record<string, jest.Mock>): string[] {
  return Object.entries(methods).flatMap(([name, mock]) =>
    mock.mock.calls
      .filter((call) => call.length !== specArities[name])
      .map(
        (call) =>
          `${MODULE}.${name} called with ${call.length} arguments; the spec declares ${specArities[name]}`
      )
  );
}

/**
 * Calls the package API for a fixture and returns the TurboModule mock that
 * should have received the fixture input, with the expected arguments.
 */
const adapters: Record<string, (input: Record<string, any>) => Promise<Call>> =
  {
    'StripeFinancialConnections.verifyMicrodeposits': async (input) => {
      const { isPaymentIntent, clientSecret, params, client } = input;
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.verifyMicrodeposits,
        () =>
          isPaymentIntent
            ? verifyMicrodepositsForPayment(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              )
            : verifyMicrodepositsForSetup(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              ),
        stripeClient
          ? [
              isPaymentIntent,
              clientSecret,
              params,
              resolveClientArgs(stripeClient),
            ]
          : []
      );
    },
    'StripeFinancialConnections.collectBankAccount': async (input) => {
      const { isPaymentIntent, clientSecret, params, client } = input;
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectBankAccount,
        () =>
          isPaymentIntent
            ? collectBankAccountForPayment(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              )
            : collectBankAccountForSetup(
                stripeClient as NonNullable<typeof stripeClient>,
                clientSecret,
                toJs(params)
              ),
        stripeClient
          ? [
              isPaymentIntent,
              clientSecret,
              params,
              resolveClientArgs(stripeClient),
            ]
          : []
      );
    },
    'StripeFinancialConnections.collectBankAccountToken': async ({
      clientSecret,
      params,
      client,
    }) => {
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectBankAccountToken,
        () =>
          collectBankAccountToken(
            stripeClient as NonNullable<typeof stripeClient>,
            clientSecret,
            toJs(params)
          ),
        stripeClient
          ? [clientSecret, params, resolveClientArgs(stripeClient)]
          : []
      );
    },
    'StripeFinancialConnections.collectFinancialConnectionsAccounts': async ({
      clientSecret,
      params,
      client,
    }) => {
      const stripeClient = bridgeFinancialConnectionsClient(client);
      return financialConnectionsCall(
        financialConnections.collectFinancialConnectionsAccounts,
        () =>
          collectFinancialConnectionsAccounts(
            stripeClient as NonNullable<typeof stripeClient>,
            clientSecret,
            toJs(params)
          ),
        stripeClient
          ? [clientSecret, params, resolveClientArgs(stripeClient)]
          : []
      );
    },
  };

const originalGetEnforcing =
  TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === MODULE) {
      return financialConnections;
    }
    return originalGetEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
  financialConnections.collectBankAccountToken.mockResolvedValue({
    session: { id: 'fcsess_bridge' },
    token: { id: 'btok_bridge' },
  });
  financialConnections.collectFinancialConnectionsAccounts.mockResolvedValue({
    session: { id: 'fcsess_bridge' },
  });
  financialConnections.collectBankAccount.mockResolvedValue({
    paymentIntent: { id: 'pi_bridge' },
    setupIntent: { id: 'seti_bridge' },
  });
  financialConnections.verifyMicrodeposits.mockResolvedValue({
    paymentIntent: { id: 'pi_bridge' },
    setupIntent: { id: 'seti_bridge' },
  });
});

afterEach(() => {
  try {
    expect(arityMismatches(financialConnectionsMethods)).toEqual([]);
  } finally {
    jest.restoreAllMocks();
  }
});

it('finds a fixture for every adapter', () => {
  expect(new Set(fixtures.map(({ fixture }) => fixture.method))).toEqual(
    new Set(Object.keys(adapters))
  );
});

it('reports a native call whose argument count differs from the spec', () => {
  const collectBankAccountTokenCall = jest.fn();
  collectBankAccountTokenCall('fcsess_secret', {});
  expect(
    arityMismatches({ collectBankAccountToken: collectBankAccountTokenCall })
  ).toEqual([
    'StripeFinancialConnections.collectBankAccountToken called with 2 arguments; the spec declares 3',
  ]);
});

/**
 * Native calls written in packages/financial-connections/src (outside specs),
 * with their argument count, so call sites that no fixture adapter drives are
 * checked too.
 */
function sourceNativeCalls(): { site: string; name: string; args: number }[] {
  const srcDir = path.join(packageDir, 'src');
  const receivers = new Set(['sdk', 'getNativeFinancialConnections']);
  const calls: ReturnType<typeof sourceNativeCalls> = [];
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
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const target = node.expression.expression;
        const receiver = ts.isCallExpression(target)
          ? target.expression.getText(source)
          : target.getText(source);
        const name = node.expression.name.text;
        if (receivers.has(receiver) && name in specArities) {
          const { line } = source.getLineAndCharacterOfPosition(
            node.getStart(source)
          );
          calls.push({
            site: `packages/financial-connections/src/${file}:${line + 1}`,
            name,
            args: node.arguments.some(ts.isSpreadElement)
              ? -1
              : node.arguments.length,
          });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

it('passes every spec argument at each native call site in src', () => {
  const calls = sourceNativeCalls();
  expect(
    calls.some(
      (call) =>
        call.site.startsWith(
          'packages/financial-connections/src/functions.ts'
        ) && call.name === 'collectBankAccountToken'
    )
  ).toBe(true);
  expect(
    calls
      .filter((call) => call.args !== specArities[call.name])
      .map(
        (call) =>
          `${call.site}: ${MODULE}.${call.name} called with ${call.args} arguments; the spec declares ${specArities[call.name]}`
      )
  ).toEqual([]);
});

it('calls every spec method from src', () => {
  const called = new Set(sourceNativeCalls().map((call) => call.name));
  expect(
    Object.keys(specArities)
      .filter((name) => name !== 'addListener' && name !== 'removeListeners')
      .filter((name) => !called.has(name))
      .map((name) => `${MODULE}.${name} has no call site in src`)
  ).toEqual([]);
});

describe.each(fixtures)('$name', ({ fixture }) => {
  it('passes the fixture input to the TurboModule unchanged', async () => {
    const adapter = adapters[fixture.method];
    if (!adapter) {
      throw new Error(`No JS adapter for ${fixture.method}`);
    }
    const { mock, args, preNativeError } = await adapter(fixture.input);
    if (preNativeError) {
      expect(mock).not.toHaveBeenCalled();
      const shared = fixture.expect?.shared ?? {};
      const expectedMessage = shared['result.error.message'];
      if (typeof expectedMessage === 'string') {
        expect(preNativeError).toEqual({
          code: shared['result.error.code'],
          message: expectedMessage,
        });
      } else {
        expect(preNativeError).toEqual({
          code: 'Failed',
          message: 'A StripeClient is required.',
        });
      }
      return;
    }
    expect(mock).toHaveBeenCalledTimes(1);
    const received = fromNative(mock.mock.calls[0]);
    while (received.length > args.length && received.at(-1) === undefined) {
      received.pop();
    }
    expect(received).toEqual(args);
  });
});
