import { API_URL } from '../../Config';

export const hostedBackendURL = `${API_URL}/playground`;

const CHECKOUT_GET_ATTEMPTS = 5;
const CHECKOUT_GET_RETRY_DELAY_MS = 500;

function logCheckoutFetchAttempt(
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

function waitBeforeCheckoutRetry(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, CHECKOUT_GET_RETRY_DELAY_MS);
  });
}

function shouldRetryIdempotentGet(
  attempt: number,
  maxAttempts: number,
  response: Response | undefined
): boolean {
  if (attempt >= maxAttempts) {
    return false;
  }
  if (response && response.status >= 400 && response.status < 500) {
    return false;
  }
  return true;
}

export async function request(
  backendURL: string,
  path: string,
  body?: object
): Promise<Record<string, unknown>> {
  const url = `${backendURL}/${path}`;
  const retryable = body === undefined;
  const maxAttempts = retryable ? CHECKOUT_GET_ATTEMPTS : 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: Awaited<ReturnType<typeof fetch>> | undefined;
    let loggedUnparsedBody = false;
    try {
      response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

      let result: Record<string, unknown>;
      try {
        result = (await response.json()) as Record<string, unknown>;
      } catch (e) {
        loggedUnparsedBody = true;
        logCheckoutFetchAttempt(url, attempt, e, response.status);
        if (!shouldRetryIdempotentGet(attempt, maxAttempts, response)) {
          throw e;
        }
        lastError = e;
        await waitBeforeCheckoutRetry();
        continue;
      }

      if (!response.ok) {
        const error = new Error(
          typeof result.error === 'string'
            ? result.error
            : JSON.stringify(result)
        );
        if (!shouldRetryIdempotentGet(attempt, maxAttempts, response)) {
          throw error;
        }
        lastError = error;
        logCheckoutFetchAttempt(url, attempt, error, response.status);
        await waitBeforeCheckoutRetry();
        continue;
      }
      return result;
    } catch (e) {
      lastError = e;
      if (!loggedUnparsedBody) {
        logCheckoutFetchAttempt(url, attempt, e, response?.status);
      }
      if (!shouldRetryIdempotentGet(attempt, maxAttempts, response)) {
        throw e instanceof Error ? e : new Error(String(e));
      }
      if (attempt < maxAttempts) {
        await waitBeforeCheckoutRetry();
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
