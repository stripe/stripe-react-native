import { Platform } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  StripeWebUnsupportedError,
  type StripeClient,
} from '@stripe/react-native-core';
import { callNative, onrampNative, type OnrampNative } from './native';
import type { CreateOnrampOptions, OnrampSession, OnrampSource } from './types';

export const SESSION_DESTROYED = 'This Onramp session has been destroyed.';
const NOT_A_SESSION =
  'Expected an Onramp session from createOnramp or a ready useOnramp result.';

export type SessionInternals = {
  readonly session: OnrampSession;
  readonly native: OnrampNative;
  readonly getAuthIntentId?: () => Promise<string>;
  destroyed: boolean;
  checkoutRunning: boolean;
  readonly teardown: Set<() => void>;
};

const internalsBySource = new WeakMap<object, SessionInternals>();
let activeSession: SessionInternals | null = null;
// The native module holds one coordinator, so configure calls must not overlap.
let creationQueue: Promise<unknown> = Promise.resolve();

function teardownSession(internals: SessionInternals): void {
  if (internals.destroyed) {
    return;
  }
  internals.destroyed = true;
  internals.teardown.forEach((remove) => remove());
  internals.teardown.clear();
  activeSession = null;
}

function nativeConfiguration(
  options: CreateOnrampOptions
): Record<string, unknown> {
  const configuration: Record<string, unknown> = { ...options };
  delete configuration.getAuthIntentId;
  return configuration;
}

/**
 * Preview. Creates the native Onramp coordinator and returns its session.
 * Creating a session destroys the previous one before configure runs, so a
 * rejected configure cannot leave that session ready. Calls run one at a time
 * in call order, so the last call owns the coordinator. Does not install the
 * client. Throws `StripeError`.
 */
export async function createOnramp(
  client: StripeClient,
  options: CreateOnrampOptions
): Promise<OnrampSession> {
  if (Platform.OS === 'web') {
    throw new StripeWebUnsupportedError('createOnramp');
  }
  const run = creationQueue.then(() => createNow(client, options));
  creationQueue = run.catch(() => undefined);
  return run;
}

async function createNow(
  client: StripeClient,
  options: CreateOnrampOptions
): Promise<OnrampSession> {
  const native = onrampNative();
  // End the JS session first, whatever configure returns. Android clears its
  // configured client once configure passes its pre-checks, so a configure that
  // fails after that leaves no native session.
  if (activeSession != null) {
    teardownSession(activeSession);
  }
  await callNative(() =>
    native.configureOnramp(
      nativeConfiguration(options),
      resolveClientArgs(client)
    )
  );
  const session: OnrampSession = {
    get status() {
      return internals.destroyed ? 'destroyed' : 'ready';
    },
    async destroy() {
      teardownSession(internals);
    },
  };
  const internals: SessionInternals = {
    session,
    native,
    getAuthIntentId: options.getAuthIntentId,
    destroyed: false,
    checkoutRunning: false,
    teardown: new Set(),
  };
  internalsBySource.set(session, internals);
  activeSession = internals;
  return Object.freeze(session);
}

export function onSessionTeardown(
  session: OnrampSession,
  listener: () => void
): void {
  internalsBySource.get(session)!.teardown.add(listener);
}

export function linkSource(source: object, session: OnrampSession): void {
  internalsBySource.set(source, internalsBySource.get(session)!);
}

export function sessionInternals(source: OnrampSource): SessionInternals {
  const internals = internalsBySource.get(source);
  if (internals == null) {
    throw new FailedError(NOT_A_SESSION);
  }
  if (internals.destroyed) {
    throw new FailedError(SESSION_DESTROYED);
  }
  return internals;
}

/** Whether a source resolves to this session. */
export function isSourceOf(
  source: OnrampSource,
  session: OnrampSession
): boolean {
  return internalsBySource.get(source) === internalsBySource.get(session);
}

export function hasBoundAuthIntent(source: OnrampSource): boolean {
  return internalsBySource.get(source)?.getAuthIntentId != null;
}
