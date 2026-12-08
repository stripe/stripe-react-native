import { Alert } from 'react-native';
import { fetchMerchantPublishableKey } from './api/backend';

export async function fetchPublishableKey(
  paymentMethod?: string
): Promise<string | null> {
  try {
    return await fetchMerchantPublishableKey(paymentMethod);
  } catch {
    console.warn('Unable to fetch publishable key. Is your server running?');
    Alert.alert(
      'Error',
      'Unable to fetch publishable key. Is your server running?'
    );
    return null;
  }
}

export function getClientSecretParams(
  customerKeyType: string,
  remainingParams: any
): any {
  return customerKeyType === 'customer_session'
    ? {
        customerSessionClientSecret:
          remainingParams.customerSessionClientSecret,
      }
    : { customerEphemeralKeySecret: remainingParams.ephemeralKey };
}
