import { Alert } from 'react-native';
import {
  SETUP_FETCH_ATTEMPTS,
  fetchPublishableKey,
  waitBeforeSetupRetry,
} from '../helpers';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
}));

jest.mock('../Config', () => ({
  API_URL: 'https://example.test',
}));

describe('fetchPublishableKey', () => {
  const originalFetch = global.fetch;
  const originalRandom = Math.random;

  const keyUrl = 'https://example.test/stripe-key?paymentMethod=card';

  // The example global type has no setTimeout, so spyOn's method argument is
  // `never`. Cast the object and the spy still restores with the other mocks.
  function installImmediateTimeout(onCall?: (ms?: number) => void): void {
    jest
      .spyOn(global as any, 'setTimeout')
      .mockImplementation((...args: unknown[]) => {
        const fn = args[0];
        const ms = args[1];
        if (typeof fn === 'function') {
          fn();
        }
        onCall?.(typeof ms === 'number' ? ms : undefined);
        return 0;
      });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    Math.random = () => 0.5;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    installImmediateTimeout();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    Math.random = originalRandom;
    jest.restoreAllMocks();
  });

  function jsonResponse(body: unknown, status = 200): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as unknown as Response;
  }

  it('returns the publishable key on the first successful response', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(jsonResponse({ publishableKey: 'pk_test_ok' }));

    await expect(fetchPublishableKey('card')).resolves.toBe('pk_test_ok');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(keyUrl);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('retries after a network failure and returns the later key', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(jsonResponse({ publishableKey: 'pk_test_retry' }));

    await expect(fetchPublishableKey()).resolves.toBe('pk_test_retry');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(
      'https://example.test/stripe-key?paymentMethod=undefined',
      1,
      'TypeError'
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it('retries on HTTP errors and missing publishableKey', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'blip' }, 503))
      .mockResolvedValueOnce(jsonResponse({ publishableKey: '' }))
      .mockResolvedValueOnce(jsonResponse({ publishableKey: 'pk_test_third' }));

    await expect(fetchPublishableKey('card')).resolves.toBe('pk_test_third');
    expect(global.fetch).toHaveBeenCalledTimes(3);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenNthCalledWith(1, keyUrl, 1, 'Error', 503);
    expect(console.warn).toHaveBeenNthCalledWith(2, keyUrl, 2, 'Error', 200);
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('alerts only after all attempts fail and returns null', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('Network request failed'));

    await expect(fetchPublishableKey('card')).resolves.toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(SETUP_FETCH_ATTEMPTS);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Unable to fetch publishable key. Is your server running?'
    );
    expect(console.warn).toHaveBeenCalledWith(
      'Unable to fetch publishable key. Is your server running?'
    );
    expect(console.error).not.toHaveBeenCalled();
  });

  it('retries after json() rejects and returns the later key', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      } as unknown as Response)
      .mockResolvedValueOnce(jsonResponse({ publishableKey: 'pk_test_json' }));

    await expect(fetchPublishableKey('card')).resolves.toBe('pk_test_json');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(keyUrl, 1, 'SyntaxError', 200);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('retries when publishableKey is not a string and returns the later key', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ publishableKey: 12345 }))
      .mockResolvedValueOnce(
        jsonResponse({ publishableKey: 'pk_test_number' })
      );

    await expect(fetchPublishableKey('card')).resolves.toBe('pk_test_number');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(keyUrl, 1, 'Error', 200);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('logs a non-Error rejection by name only', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValueOnce('{"error":"secret-body"}')
      .mockResolvedValueOnce(jsonResponse({ publishableKey: 'pk_test_named' }));

    await expect(fetchPublishableKey('card')).resolves.toBe('pk_test_named');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith(keyUrl, 1, 'Error');
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it('waitBeforeSetupRetry grows with attempt index', async () => {
    const delays: number[] = [];
    installImmediateTimeout((ms) => {
      delays.push(ms ?? 0);
    });

    await waitBeforeSetupRetry(1);
    await waitBeforeSetupRetry(2);
    await waitBeforeSetupRetry(3);
    await waitBeforeSetupRetry(4);

    expect(delays).toEqual([500, 1000, 2000, 8000]);
  });

  it('waitBeforeSetupRetry clamps the attempt and applies jitter', async () => {
    const delays: number[] = [];
    installImmediateTimeout((ms) => {
      delays.push(ms ?? 0);
    });

    Math.random = () => 0;
    await waitBeforeSetupRetry(0);
    await waitBeforeSetupRetry(3);
    Math.random = () => 1;
    await waitBeforeSetupRetry(5);

    expect(delays).toEqual([400, 1600, 9600]);
  });
});
