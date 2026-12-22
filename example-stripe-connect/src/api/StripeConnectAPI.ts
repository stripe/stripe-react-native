/**
 * API client for StripeConnect Example
 * Based on API_DOCUMENTATION.md
 */

// ============================================================================
// Response Types
// ============================================================================

export interface AppInfoResponse {
  publishable_key: string;
  available_merchants: MerchantInfo[];
}

export interface MerchantInfo {
  display_name: string | null;
  merchant_id: string;
}

export interface AccountSessionResponse {
  client_secret: string;
}

export interface AccountRequirementsResponse {
  disabled_reason: string | null;
  currently_due: string[];
  past_due: string[];
  pending_verification: string[];
}

export interface APIErrorResponse {
  error: string;
}

// ============================================================================
// Error Types
// ============================================================================

export type APIError =
  | FailedToParseError
  | InvalidURLError
  | NetworkError
  | ResponseError
  | UnknownError;

export interface FailedToParseError {
  type: 'failedToParse';
  message: string;
  underlyingError: Error;
}

export interface InvalidURLError {
  type: 'invalidURL';
  message: 'Invalid url';
}

export interface NetworkError {
  type: 'networkError';
  message: string;
  underlyingError: Error;
}

export interface ResponseError {
  type: 'responseError';
  response: APIErrorResponse;
}

export interface UnknownError {
  type: 'unknown';
  message: string;
  underlyingError: Error;
}

// ============================================================================
// API Client
// ============================================================================

export class StripeConnectAPI {
  constructor(private baseURL: string) {}

  /**
   * Get application info including publishable key and merchants
   * @param baseURL - Optional override for the base URL
   */
  async appInfo(baseURL?: string): Promise<AppInfoResponse> {
    return this.request(`${baseURL || this.baseURL}/app_info`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
  }

  /**
   * Create an account session for a merchant
   * @param merchantId - Optional merchant ID to create session for
   * @param baseURL - Optional override for the base URL
   * @param requireStripeUserAuthentication - Asks the backend to keep Stripe user authentication on
   */
  async accountSession(
    merchantId?: string,
    baseURL?: string,
    requireStripeUserAuthentication?: boolean
  ): Promise<AccountSessionResponse> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (merchantId) {
      headers.account = merchantId;
    }

    return this.request(`${baseURL || this.baseURL}/account_session`, {
      method: 'POST',
      headers,
      body: requireStripeUserAuthentication
        ? JSON.stringify({
            accountId: merchantId,
            requireStripeUserAuthentication: true,
          })
        : undefined,
    });
  }

  /**
   * Get a merchant's live requirements, which the notification banner screen shows under the banner
   * @param merchantId - The merchant ID to get requirements for
   */
  async accountRequirements(
    merchantId: string
  ): Promise<AccountRequirementsResponse> {
    return this.request(`${this.baseURL}/account_requirements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: merchantId }),
    });
  }

  private async request<T>(url: string, init: RequestInit): Promise<T> {
    try {
      const response = await fetch(url, init);

      if (!response.ok) {
        let errorResponse: APIErrorResponse;
        try {
          errorResponse = await response.json();
        } catch {
          errorResponse = {
            error: `HTTP ${response.status}: ${response.statusText}`,
          };
        }
        throw {
          type: 'responseError',
          response: errorResponse,
        } as ResponseError;
      }

      return await response.json();
    } catch (error) {
      if ((error as APIError).type === 'responseError') {
        throw error;
      }

      if (error instanceof TypeError) {
        throw {
          type: 'networkError',
          message: error.message,
          underlyingError: error,
        } as NetworkError;
      }

      throw {
        type: 'unknown',
        message: error instanceof Error ? error.message : 'Unknown error',
        underlyingError:
          error instanceof Error ? error : new Error(String(error)),
      } as UnknownError;
    }
  }
}

/**
 * Default API client instance
 * Uses the default backend URL from constants
 */
export const createAPIClient = (baseURL: string): StripeConnectAPI => {
  // Each route starts with a slash. Avoid redirecting POSTs through /connect//.
  return new StripeConnectAPI(baseURL.replace(/\/+$/, ''));
};
