import {
  SETUP_FETCH_ATTEMPTS,
  logSetupFetchAttempt,
  waitBeforeSetupRetry,
} from '../../helpers';

export const hostedBackendURL =
  'https://stripe-mobile-example-ci-backends.vercelapp.stripe.dev/playground';

async function request(
  backendURL: string,
  path: string,
  body?: object
): Promise<Record<string, unknown>> {
  const url = `${backendURL}/${path}`;
  let lastError: unknown;

  for (let attempt = 1; attempt <= SETUP_FETCH_ATTEMPTS; attempt++) {
    let response: Awaited<ReturnType<typeof fetch>> | undefined;
    let loggedUnparsedBody = false;
    try {
      response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-vercel-protection-bypass': 'PublicAvailableiOSAndroidBackend',
          'x-vercel-set-bypass-cookie': 'true',
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      let result: Record<string, unknown>;
      try {
        result = (await response.json()) as Record<string, unknown>;
      } catch (e) {
        loggedUnparsedBody = true;
        logSetupFetchAttempt(url, attempt, e, response.status);
        throw e;
      }

      if (!response.ok) {
        throw new Error(
          typeof result.error === 'string'
            ? result.error
            : JSON.stringify(result)
        );
      }
      return result;
    } catch (e) {
      lastError = e;
      if (!loggedUnparsedBody) {
        logSetupFetchAttempt(url, attempt, e, response?.status);
      }
      if (attempt < SETUP_FETCH_ATTEMPTS) {
        await waitBeforeSetupRetry(attempt);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchCheckoutPublishableKey(
  backendURL = hostedBackendURL
): Promise<string> {
  const result = await request(backendURL, 'publishable_key?merchant=us_tax');
  if (
    typeof result.publishable_key !== 'string' ||
    !result.publishable_key.startsWith('pk_test_')
  ) {
    throw new Error('The Checkout playground requires a test publishable key.');
  }
  return result.publishable_key;
}

export async function createCheckoutSession(
  requestParams: object,
  backendURL = hostedBackendURL
): Promise<string> {
  const result = await request(backendURL, 'create_checkout_session', {
    merchant: 'us_tax',
    stripe_version: '2026-08-26.preview',
    request_params: requestParams,
  });
  if (typeof result.client_secret !== 'string') {
    throw new Error(
      'The backend did not return a Checkout Session client secret.'
    );
  }
  return result.client_secret;
}

export async function createCheckoutCustomer(
  requestParams: object,
  backendURL = hostedBackendURL
): Promise<string> {
  const result = await request(backendURL, 'create_customer', {
    merchant: 'us_tax',
    request_params: requestParams,
  });
  if (typeof result.id !== 'string') {
    throw new Error('The backend did not return a Customer ID.');
  }
  return result.id;
}
