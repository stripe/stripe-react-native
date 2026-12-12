import { useCallback } from 'react';
import {
  deleteWalletAddress,
  getWalletOwnershipChallenge,
  submitWalletOwnershipSignature,
} from './wallet';
import { useOnrampAction } from './hookCore';
import { useLatest } from './useLatest';
import type {
  CryptoConsumerWallet,
  OnrampActionStatus,
  OnrampRetryHookOptions,
  RegisterWalletAddressParams,
  WalletOwnershipChallenge,
  WalletOwnershipSignatureParams,
} from './types';

/** Preview. Deletes a registered wallet. Retries once after an auth error. */
export function useDeleteWalletAddress(
  options: OnrampRetryHookOptions & { getWalletId: () => Promise<string> }
): {
  status: OnrampActionStatus;
  error: Error | null;
  canDelete: boolean;
  deleteWalletAddress: () => Promise<void>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useDeleteWalletAddress',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const run = useCallback(
    () =>
      execute(async (session) =>
        deleteWalletAddress(session, await latest.current.getWalletId())
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    error: action.error,
    canDelete: action.can,
    deleteWalletAddress: run,
  };
}

/**
 * Preview. Creates a wallet ownership challenge and keeps it. Retries once
 * after an auth error.
 */
export function useGetWalletOwnershipChallenge(
  options: OnrampRetryHookOptions & {
    getWallet: () => Promise<RegisterWalletAddressParams>;
  }
): {
  status: OnrampActionStatus;
  challenge: WalletOwnershipChallenge | undefined;
  error: Error | null;
  canGetChallenge: boolean;
  getChallenge: () => Promise<WalletOwnershipChallenge>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<WalletOwnershipChallenge>({
    name: 'useGetWalletOwnershipChallenge',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const getChallenge = useCallback(
    () =>
      execute(async (session) =>
        getWalletOwnershipChallenge(session, await latest.current.getWallet())
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    challenge: action.result,
    error: action.error,
    canGetChallenge: action.can,
    getChallenge,
  };
}

/**
 * Preview. Submits a wallet ownership signature and keeps the verified
 * wallet. Retries once after an auth error.
 */
export function useSubmitWalletOwnershipSignature(
  options: OnrampRetryHookOptions & {
    getSignature: () => Promise<WalletOwnershipSignatureParams>;
  }
): {
  status: OnrampActionStatus;
  consumerWallet: CryptoConsumerWallet | undefined;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<CryptoConsumerWallet>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<CryptoConsumerWallet>({
    name: 'useSubmitWalletOwnershipSignature',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        submitWalletOwnershipSignature(
          session,
          await latest.current.getSignature()
        )
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    consumerWallet: action.result,
    error: action.error,
    canSubmit: action.can,
    submit,
  };
}
