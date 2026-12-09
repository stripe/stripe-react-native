import { Alert } from 'react-native';
import { merchantFor } from './api/backend';
import { API_URL } from './Config';

export const SETUP_FETCH_ATTEMPTS = 5;

const SETUP_FETCH_DELAYS_MS = [500, 1000, 2000, 8000];

export function logSetupFetchAttempt(
  url: string,
  attempt: number,
  error: unknown,
  status?: number
): void {
  const errorName = error instanceof Error && error.name ? error.name : 'Error';
  if (typeof status === 'number') {
    console.warn(url, attempt, errorName, status);
    return;
  }
  console.warn(url, attempt, errorName);
}

export function waitBeforeSetupRetry(attempt: number): Promise<void> {
  const index = Math.min(Math.max(attempt, 1), SETUP_FETCH_DELAYS_MS.length);
  const step = SETUP_FETCH_DELAYS_MS[index - 1];
  const delay = Math.round(step * (0.8 + Math.random() * 0.4));
  return new Promise((resolve) => {
    setTimeout(resolve, delay);
  });
}

export async function fetchPublishableKey(
  paymentMethod?: string
): Promise<string | null> {
  const url = `${API_URL}/playground/publishable_key?merchant=${merchantFor(
    paymentMethod
  )}`;

  for (let attempt = 1; attempt <= SETUP_FETCH_ATTEMPTS; attempt++) {
    let response: Awaited<ReturnType<typeof fetch>> | undefined;
    let loggedUnparsedBody = false;
    try {
      response = await fetch(url);
      let body: { publishable_key?: unknown };
      try {
        body = await response.json();
      } catch (e) {
        loggedUnparsedBody = true;
        logSetupFetchAttempt(url, attempt, e, response.status);
        throw e;
      }

      const publishableKey = body?.publishable_key;
      if (
        !response.ok ||
        typeof publishableKey !== 'string' ||
        publishableKey.length === 0
      ) {
        throw new Error(
          !response.ok ? `HTTP ${response.status}` : 'Missing publishable_key'
        );
      }

      return publishableKey;
    } catch (e) {
      if (!loggedUnparsedBody) {
        logSetupFetchAttempt(url, attempt, e, response?.status);
      }
      if (attempt < SETUP_FETCH_ATTEMPTS) {
        await waitBeforeSetupRetry(attempt);
      }
    }
  }

  console.warn('Unable to fetch publishable key. Is your server running?');
  Alert.alert(
    'Error',
    'Unable to fetch publishable key. Is your server running?'
  );
  return null;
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
