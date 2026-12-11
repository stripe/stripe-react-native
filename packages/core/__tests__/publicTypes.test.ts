import fs from 'fs';
import path from 'path';
import * as source from '../src';
import type * as declared from '../types';

// The type tuples below fail at type-check (the core build and root
// `yarn typescript`), not in Jest; the runtime assertions only use them.
type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

const checks: [
  MutuallyAssignable<
    typeof source.resolveClientArgs,
    typeof declared.resolveClientArgs
  >,
  MutuallyAssignable<source.StripeClient, declared.StripeClient>,
  MutuallyAssignable<source.StripeClientOptions, declared.StripeClientOptions>,
  MutuallyAssignable<
    typeof source.configureStripe,
    typeof declared.configureStripe
  >,
  MutuallyAssignable<
    Parameters<typeof source.StripeClientProvider>[0],
    Parameters<typeof declared.StripeClientProvider>[0]
  >,
  MutuallyAssignable<
    typeof source.installStripeClient,
    typeof declared.installStripeClient
  >,
  MutuallyAssignable<
    typeof source.createStripeClient,
    typeof declared.createStripeClient
  >,
  MutuallyAssignable<
    typeof source.useStripeClient,
    typeof declared.useStripeClient
  >,
  MutuallyAssignable<
    typeof source.stripeErrorFromNative,
    typeof declared.stripeErrorFromNative
  >,
  MutuallyAssignable<
    typeof source.CanceledError,
    typeof declared.CanceledError
  >,
  MutuallyAssignable<typeof source.FailedError, typeof declared.FailedError>,
  MutuallyAssignable<typeof source.TimeoutError, typeof declared.TimeoutError>,
  MutuallyAssignable<typeof source.UnknownError, typeof declared.UnknownError>,
  MutuallyAssignable<source.AppInfo, declared.AppInfo>,
  MutuallyAssignable<typeof source.API_VERSIONS, typeof declared.API_VERSIONS>,
  MutuallyAssignable<typeof source.SYSTEM_INFO, typeof declared.SYSTEM_INFO>,
  MutuallyAssignable<
    typeof source.handleURLCallback,
    typeof declared.handleURLCallback
  >,
  MutuallyAssignable<source.StripeErrorPayload, declared.StripeErrorPayload>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];

const payloadIsNotTheErrorClass: MutuallyAssignable<
  source.StripeErrorPayload,
  source.StripeError
> = false;

const rootConfigurationIsNotAClientOption: [
  source.StripeClientOptions,
  source.StripeClientOptions,
  source.StripeClientOptions,
  declared.StripeClientOptions,
  declared.StripeClientOptions,
  declared.StripeClientOptions,
] = [
  // @ts-expect-error threeDSecure moved to configureStripe
  { publishableKey: 'pk_test_types', threeDSecure: {} },
  // @ts-expect-error advancedFraudSignalsEnabled moved to configureStripe
  { publishableKey: 'pk_test_types', advancedFraudSignalsEnabled: true },
  // @ts-expect-error setReturnUrlSchemeOnAndroid removed
  { publishableKey: 'pk_test_types', setReturnUrlSchemeOnAndroid: true },
  // @ts-expect-error threeDSecure moved to configureStripe
  { publishableKey: 'pk_test_types', threeDSecure: {} },
  // @ts-expect-error advancedFraudSignalsEnabled moved to configureStripe
  { publishableKey: 'pk_test_types', advancedFraudSignalsEnabled: true },
  // @ts-expect-error setReturnUrlSchemeOnAndroid removed
  { publishableKey: 'pk_test_types', setReturnUrlSchemeOnAndroid: true },
];

const RUNTIME_EXPORTS = [
  'API_VERSIONS',
  'ANDROID_MIN_SDK',
  'CanceledError',
  'FailedError',
  'IOS_DEPLOYMENT_TARGET',
  'NavigationBarStyle',
  'SYSTEM_INFO',
  'StripeClientProvider',
  'StripeError',
  'StripeWebUnsupportedError',
  'TimeoutError',
  'UnknownError',
  'configureStripe',
  'createStripeClient',
  'handleURLCallback',
  'installStripeClient',
  'installedClientUrlScheme',
  'pendingClientUrlScheme',
  'resolveClientArgs',
  'stripeErrorFromNative',
  'useLegacyClientGuard',
  'useStripeClient',
].sort();

describe('public types', () => {
  it('declares the client, root configuration and resolveClientArgs as the source does', () => {
    const resolve: typeof declared.resolveClientArgs = source.resolveClientArgs;
    const client: declared.StripeClient = source.createStripeClient({
      publishableKey: 'pk_test_types',
      stripeAccountId: 'acct_types',
    });
    expect(checks).toEqual(Array(checks.length).fill(true));
    expect(payloadIsNotTheErrorClass).toBe(false);
    expect(rootConfigurationIsNotAClientOption).toHaveLength(6);
    expect(resolve(client)).toStrictEqual({
      publishableKey: 'pk_test_types',
      stripeAccountId: 'acct_types',
    });
  });

  it('declares every runtime export', () => {
    const runtime = Object.keys(require('../src')).sort();
    expect(runtime).toEqual(RUNTIME_EXPORTS);

    const indexDts = fs.readFileSync(
      path.join(__dirname, '../types/index.d.ts'),
      'utf8'
    );
    const clientDts = fs.readFileSync(
      path.join(__dirname, '../types/client.d.ts'),
      'utf8'
    );
    const errorsDts = fs.readFileSync(
      path.join(__dirname, '../types/errors.d.ts'),
      'utf8'
    );
    const constantsDts = fs.readFileSync(
      path.join(__dirname, '../types/constants.d.ts'),
      'utf8'
    );
    const threeDSecureDts = fs.readFileSync(
      path.join(__dirname, '../types/threeDSecure.d.ts'),
      'utf8'
    );
    const dtsText = [
      indexDts,
      clientDts,
      errorsDts,
      constantsDts,
      threeDSecureDts,
    ].join('\n');

    for (const name of RUNTIME_EXPORTS) {
      const declared =
        new RegExp(
          `export (declare )?(const|function|class|enum|type) ${name}\\b`
        ).test(dtsText) ||
        new RegExp(`\\b${name}\\b`).test(indexDts) ||
        new RegExp(`\\b${name}\\b`).test(threeDSecureDts) ||
        new RegExp(`\\b${name}\\b`).test(constantsDts) ||
        new RegExp(`\\b${name}\\b`).test(clientDts) ||
        new RegExp(`\\b${name}\\b`).test(errorsDts);
      expect({ name, declared }).toEqual({ name, declared: true });
    }
  });

  it('documents installStripeClient as low-level', () => {
    const clientDts = fs.readFileSync(
      path.join(__dirname, '../types/client.d.ts'),
      'utf8'
    );
    expect(clientDts).toContain('Low-level');
  });
});
