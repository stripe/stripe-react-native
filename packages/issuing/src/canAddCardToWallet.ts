import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Spec } from './specs/NativeStripeIssuingModule';
import type {
  CanAddCardToWalletParams,
  CanAddCardToWalletResult,
  CanAddCardToWalletStatus,
  GooglePayCardToken,
} from './types';

const STATUSES = new Set<CanAddCardToWalletStatus>([
  'MISSING_CONFIGURATION',
  'UNSUPPORTED_DEVICE',
  'CARD_ALREADY_EXISTS',
  'CARD_EXISTS_ON_CURRENT_DEVICE',
  'CARD_EXISTS_ON_PAIRED_DEVICE',
]);

function requiredString(value: string, message: string): string {
  if (value.trim().length === 0) {
    throw new FailedError(message);
  }
  return value;
}

function isToken(value: unknown): value is GooglePayCardToken {
  if (typeof value !== 'object' || value == null) {
    return false;
  }
  const token = value as { id?: unknown };
  return typeof token.id === 'string' && token.id.length > 0;
}

function readDetails(value: unknown): CanAddCardToWalletResult['details'] {
  if (typeof value !== 'object' || value == null) {
    return undefined;
  }
  const record = value as { token?: unknown; status?: unknown };
  const details: NonNullable<CanAddCardToWalletResult['details']> = {};
  if (isToken(record.token)) {
    details.token = record.token;
  }
  if (
    typeof record.status === 'string' &&
    STATUSES.has(record.status as CanAddCardToWalletStatus)
  ) {
    details.status = record.status as CanAddCardToWalletStatus;
  }
  return details;
}

/**
 * Check if the app & device support adding this card to the native wallet.
 * @param client The `StripeClient` for the call.
 * @param params An object containing fields for `primaryAccountIdentifier`, `cardLastFour`, `cardBrand`, `testEnv`, `hasPairedAppleWatch`, and `supportsTapToPay`.
 *
 * @returns A promise resolving to an object of type CanAddCardToWalletResult. Check the `canAddCard` field, if it's true, you should show the `<AddToWalletButton />`
 * @throws `StripeError` when a required field is missing or the native call fails.
 */
export async function canAddCardToWallet(
  client: StripeClient,
  params: CanAddCardToWalletParams
): Promise<CanAddCardToWalletResult> {
  const cardLastFour = requiredString(
    params.cardLastFour ?? '',
    'cardLastFour is required.'
  );
  const cardBrand = requiredString(
    params.cardBrand ?? '',
    'cardBrand is required.'
  );
  const native = TurboModuleRegistry.getEnforcing<Spec>('StripeIssuing');
  let result: unknown;
  try {
    result = await native.canAddCardToWallet({
      client: resolveClientArgs(client),
      primaryAccountIdentifier: params.primaryAccountIdentifier,
      cardLastFour,
      cardBrand,
      testEnv: params.testEnv ?? false,
      hasPairedAppleWatch: params.hasPairedAppleWatch ?? false,
      supportsTapToPay: params.supportsTapToPay ?? true,
    });
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  if (
    typeof result === 'object' &&
    result != null &&
    'error' in result &&
    result.error != null
  ) {
    throw stripeErrorFromNative(result);
  }
  const record = result as { canAddCard?: unknown; details?: unknown };
  if (typeof record?.canAddCard !== 'boolean') {
    throw new FailedError('canAddCardToWallet did not return canAddCard.');
  }
  return {
    canAddCard: record.canAddCard,
    details: readDetails(record.details),
  };
}
