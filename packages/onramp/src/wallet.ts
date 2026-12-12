import { FailedError } from '@stripe/react-native-core';
import { callNative } from './native';
import { sessionInternals } from './session';
import type {
  CryptoConsumerWallet,
  OnrampSession,
  RegisterWalletAddressParams,
  WalletOwnershipChallenge,
  WalletOwnershipSignatureParams,
} from './types';

/** Preview. Deletes a registered wallet from the Link account. */
export async function deleteWalletAddress(
  onramp: OnrampSession,
  walletId: string
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() => native.deleteWalletAddress(walletId));
}

/**
 * Preview. Creates a short-lived challenge for a registered wallet. Sign
 * `message` with the wallet and pass the signature to
 * {@link submitWalletOwnershipSignature}.
 */
export async function getWalletOwnershipChallenge(
  onramp: OnrampSession,
  params: RegisterWalletAddressParams
): Promise<WalletOwnershipChallenge> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.getWalletOwnershipChallenge(params.walletAddress, params.network)
  );
  if (result.challenge == null) {
    throw new FailedError('Missing wallet ownership challenge');
  }
  return result.challenge as WalletOwnershipChallenge;
}

/** Preview. Submits a wallet's signature of a {@link getWalletOwnershipChallenge} message. */
export async function submitWalletOwnershipSignature(
  onramp: OnrampSession,
  params: WalletOwnershipSignatureParams
): Promise<CryptoConsumerWallet> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.submitWalletOwnershipSignature(params.challengeId, params.signature)
  );
  if (result.consumerWallet == null) {
    throw new FailedError('Missing consumer wallet');
  }
  return result.consumerWallet as CryptoConsumerWallet;
}
