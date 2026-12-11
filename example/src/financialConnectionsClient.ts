import {
  createStripeClient,
  installStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { fetchPublishableKey } from './helpers';

export async function installedBankClient(
  paymentMethod = 'us_bank_account'
): Promise<StripeClient> {
  const publishableKey = await fetchPublishableKey(paymentMethod);
  if (!publishableKey) {
    throw new Error('Missing publishable key');
  }
  const client = createStripeClient({
    publishableKey,
    iosMerchantIdentifier: 'merchant.com.stripe.react.native',
    iosUrlScheme: 'com.stripe.react.native',
  });
  await installStripeClient(client);
  return client;
}

export function sheetError(error: unknown): { code: string; message: string } {
  if (
    error != null &&
    typeof error === 'object' &&
    'code' in error &&
    'message' in error
  ) {
    return {
      code: String((error as { code: unknown }).code),
      message: String((error as { message: unknown }).message),
    };
  }
  return {
    code: 'Failed',
    message: error instanceof Error ? error.message : String(error),
  };
}
