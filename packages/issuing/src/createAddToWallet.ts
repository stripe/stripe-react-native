import { FailedError, type StripeClient } from '@stripe/react-native-core';
import { canAddCardToWallet } from './canAddCardToWallet';
import type {
  AddToWalletStatus,
  CanAddCardToWalletDetails,
  CreateAddToWalletOptions,
  IssuedCardDetails,
} from './types';

function requiredText(value: string | undefined, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new FailedError(message);
  }
  return value;
}

function cardDetails(options: CreateAddToWalletOptions): IssuedCardDetails {
  const details = options.cardDetails;
  return {
    primaryAccountIdentifier: details?.primaryAccountIdentifier ?? null,
    name: requiredText(details?.name, 'cardDetails.name is required.'),
    description: requiredText(
      details?.description,
      'cardDetails.description is required.'
    ),
    lastFour: requiredText(
      details?.lastFour,
      'cardDetails.lastFour is required.'
    ),
    brand: requiredText(details?.brand, 'cardDetails.brand is required.'),
  };
}

/** An issued card checked for wallet eligibility. Pass it to `<AddToWalletButton />`. */
export class AddToWalletController {
  status: AddToWalletStatus;
  details?: CanAddCardToWalletDetails;
  readonly client: StripeClient;
  readonly ephemeralKey: object;
  readonly cardDetails: IssuedCardDetails;
  readonly testEnv: boolean;
  readonly isBounceProvisioned: boolean;
  readonly supportsTapToPay: boolean;

  constructor(
    client: StripeClient,
    status: Exclude<AddToWalletStatus, 'destroyed'>,
    options: CreateAddToWalletOptions,
    details: IssuedCardDetails,
    eligibility?: CanAddCardToWalletDetails
  ) {
    this.client = client;
    this.status = status;
    this.details = eligibility;
    this.ephemeralKey = options.ephemeralKey;
    this.cardDetails = details;
    this.testEnv = options.testEnv ?? false;
    this.isBounceProvisioned = options.isBounceProvisioned ?? false;
    this.supportsTapToPay = options.supportsTapToPay ?? true;
  }

  async destroy(): Promise<void> {
    this.status = 'destroyed';
    this.details = undefined;
  }
}

/**
 * Check the card with `canAddCardToWallet` and return a controller for `<AddToWalletButton />`.
 *
 * @returns A controller with `status: 'ready'`, or `status: 'ineligible'` with `details.status` when the card cannot be added.
 * @throws `StripeError` when `ephemeralKey` or a card field is missing, or the native call fails.
 */
export async function createAddToWallet(
  client: StripeClient,
  options: CreateAddToWalletOptions
): Promise<AddToWalletController> {
  if (
    typeof options?.ephemeralKey !== 'object' ||
    options.ephemeralKey == null
  ) {
    throw new FailedError('ephemeralKey is required.');
  }
  const details = cardDetails(options);
  const eligibility = await canAddCardToWallet(client, {
    primaryAccountIdentifier: details.primaryAccountIdentifier,
    cardLastFour: details.lastFour,
    cardBrand: details.brand,
    testEnv: options.testEnv ?? false,
    hasPairedAppleWatch: options.hasPairedAppleWatch ?? false,
    supportsTapToPay: options.supportsTapToPay ?? true,
  });
  return new AddToWalletController(
    client,
    eligibility.canAddCard ? 'ready' : 'ineligible',
    options,
    details,
    eligibility.details
  );
}
