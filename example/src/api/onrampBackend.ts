import { ONRAMP_API_URL } from '../Config';

interface OnrampConfig {
  publishable_key: string;
  supported_modes: ('test' | 'live')[];
  livemode: boolean;
  link_sso_enabled: boolean;
}

interface CreateAuthIntentResponse {
  auth_intent_id: string;
  flow_token: string;
}

interface CompleteAuthIntentResponse {
  session_token: string;
}

interface CreateLinkAuthTokenResponse {
  link_auth_token_client_secret: string;
  expires_in: number;
}

interface CustomerWallet {
  id: string;
  network: string;
  walletAddress: string;
  verifiedOwnership: boolean;
}

interface CustomerWalletsResponse {
  data: CustomerWallet[];
}

interface CustomerWalletApiResponse {
  id: string;
  network: string;
  wallet_address: string;
  verified_ownership: boolean;
}

interface CreateOnrampSessionRequest {
  payment_token: string;
  source_amount: number;
  source_currency: string;
  destination_currency: string;
  destination_network: string;
  wallet_address: string;
  crypto_customer_id: string;
  settlement_speed: 'instant' | 'standard';
}

interface OnrampSessionResponse {
  id: string;
  client_secret: string;
}

interface ApiError {
  code: string;
  message: string;
}

type ApiResult<T> =
  | { success: true; data: T }
  | { success: false; error: ApiError };

export class OnrampBackend {
  private baseUrl: string;

  constructor(baseUrl: string = ONRAMP_API_URL) {
    this.baseUrl = baseUrl;
  }

  private async makeRequest<T>(
    endpoint: string,
    requestBody: any,
    options: {
      useTimeout?: boolean;
      bearerToken?: string;
      transformResponse?: (data: any) => T;
      method?: 'GET' | 'POST';
    } = {}
  ): Promise<ApiResult<T>> {
    const {
      useTimeout = false,
      bearerToken,
      transformResponse,
      method = 'POST',
    } = options;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (bearerToken) {
        headers.Authorization = `Bearer ${bearerToken}`;
      }

      let controller: AbortController | undefined;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      if (useTimeout) {
        controller = new AbortController();
        timeoutId = setTimeout(() => controller!.abort(), 60000); // 60 seconds timeout
      }

      const fetchOptions: RequestInit & { headers: Record<string, string> } = {
        method,
        headers,
        ...(controller && { signal: controller.signal }),
      } as any;

      if (method !== 'GET') {
        (fetchOptions as any).body = JSON.stringify(requestBody);
      }

      const response = await fetch(`${this.baseUrl}${endpoint}`, fetchOptions);

      if (timeoutId) {
        clearTimeout(timeoutId);
      }

      const responseData = await response.json();

      if (!response.ok) {
        console.error(
          `[OnrampBackend] Request to ${endpoint} failed:`,
          response.status,
          responseData
        );
        return {
          success: false,
          error: {
            code: responseData.error?.code ?? `HTTP_${response.status}`,
            message:
              responseData.error?.message ??
              `HTTP ${response.status}: ${response.statusText}`,
          },
        };
      }

      const transformedData = transformResponse
        ? transformResponse(responseData)
        : responseData;

      return {
        success: true,
        data: transformedData,
      };
    } catch (error) {
      console.error(
        `[OnrampBackend] Error making request to ${endpoint}:`,
        error
      );

      if (error instanceof Error && error.name === 'AbortError') {
        return {
          success: false,
          error: {
            code: 'TIMEOUT_ERROR',
            message: 'Request timed out after 60 seconds',
          },
        };
      }

      return {
        success: false,
        error: {
          code: 'NETWORK_ERROR',
          message:
            error instanceof Error ? error.message : 'Network error occurred',
        },
      };
    }
  }

  /** Retrieves the publishable key and Link capabilities for the example's test mode. */
  async getConfig(): Promise<ApiResult<OnrampConfig>> {
    return this.makeRequest('/config?livemode=false', null, { method: 'GET' });
  }

  /** Creates a Link auth intent. Only the auth intent ID is passed to the SDK. */
  async createAuthIntent(
    email: string,
    livemode: boolean
  ): Promise<ApiResult<CreateAuthIntentResponse>> {
    return this.makeRequest('/link/auth_intent', { email, livemode });
  }

  /** Exchanges the flow token and the consenting CryptoCustomer ID for a backend session. */
  async completeAuthIntent(
    flowToken: string,
    cryptoCustomerId: string
  ): Promise<ApiResult<CompleteAuthIntentResponse>> {
    return this.makeRequest(
      '/link/auth_intent/complete',
      { crypto_customer_id: cryptoCustomerId },
      { bearerToken: flowToken }
    );
  }

  /** Creates a Link Auth Token client secret for explicit returning-user sign-in. */
  async createLinkAuthToken(
    sessionToken: string
  ): Promise<ApiResult<CreateLinkAuthTokenResponse>> {
    return this.makeRequest(
      '/link/auth_token',
      {},
      { bearerToken: sessionToken }
    );
  }

  /**
   * Creates an onramp session for crypto purchase
   * @param paymentToken Payment token from collectPaymentMethod
   * @param walletAddress Destination wallet address
   * @param cryptoCustomerId Customer ID from authentication
   * @param sessionToken Authorization token
   * @param destinationNetwork Destination network (e.g., "ethereum", "solana", "bitcoin")
   * @param sourceAmount Amount denominated in the selected source currency
   * @param sourceCurrency Source currency (e.g., "usd" or "eur")
   * @param destinationCurrency Destination currency (e.g., "eth", "sol", "btc")
   */
  async createOnrampSession(
    paymentToken: string,
    walletAddress: string,
    cryptoCustomerId: string,
    sessionToken: string,
    destinationNetwork: string,
    sourceAmount: number,
    sourceCurrency: string,
    destinationCurrency: string,
    settlementSpeed: 'instant' | 'standard' = 'instant'
  ): Promise<ApiResult<OnrampSessionResponse>> {
    const requestBody: CreateOnrampSessionRequest = {
      payment_token: paymentToken,
      source_amount: sourceAmount,
      source_currency: sourceCurrency,
      destination_currency: destinationCurrency,
      destination_network: destinationNetwork,
      wallet_address: walletAddress,
      crypto_customer_id: cryptoCustomerId,
      settlement_speed: settlementSpeed,
    };

    return this.makeRequest<OnrampSessionResponse>(
      '/onramp/sessions',
      requestBody,
      {
        useTimeout: true,
        bearerToken: sessionToken,
        transformResponse: (data) => ({
          id: data.id,
          client_secret: data.client_secret,
        }),
      }
    );
  }

  /**
   * Performs checkout for an existing onramp session
   * @param cosId Crypto onramp session ID
   * @param sessionToken Authorization token
   */
  async checkout(
    cosId: string,
    sessionToken: string
  ): Promise<ApiResult<OnrampSessionResponse>> {
    return this.makeRequest<OnrampSessionResponse>(
      `/onramp/sessions/${encodeURIComponent(cosId)}/checkout`,
      {},
      { useTimeout: true, bearerToken: sessionToken }
    );
  }

  /**
   * Retrieves the registered wallets for the currently authenticated user
   * @param cryptoCustomerId Customer ID from authentication
   * @param sessionToken Authorization token
   */
  async fetchCustomerWallets(
    cryptoCustomerId: string,
    sessionToken: string
  ): Promise<ApiResult<CustomerWalletsResponse>> {
    return this.makeRequest<CustomerWalletsResponse>(
      `/customers/${encodeURIComponent(cryptoCustomerId)}/wallets?limit=50`,
      null,
      {
        bearerToken: sessionToken,
        method: 'GET',
        transformResponse: (data) => ({
          data: data.data.map((wallet: CustomerWalletApiResponse) => ({
            id: wallet.id,
            network: wallet.network,
            walletAddress: wallet.wallet_address,
            verifiedOwnership: wallet.verified_ownership,
          })),
        }),
      }
    );
  }
}

const defaultClient = new OnrampBackend();

export const getConfig = () => defaultClient.getConfig();

export const createAuthIntent = (email: string, livemode: boolean) =>
  defaultClient.createAuthIntent(email, livemode);

export const completeAuthIntent = (
  flowToken: string,
  cryptoCustomerId: string
) => defaultClient.completeAuthIntent(flowToken, cryptoCustomerId);

export const createOnrampSession = async (
  paymentToken: string,
  walletAddress: string,
  cryptoCustomerId: string,
  sessionToken: string,
  destinationNetwork: string,
  sourceAmount: number,
  sourceCurrency: string,
  destinationCurrency: string,
  settlementSpeed: 'instant' | 'standard' = 'instant'
): Promise<ApiResult<OnrampSessionResponse>> => {
  return defaultClient.createOnrampSession(
    paymentToken,
    walletAddress,
    cryptoCustomerId,
    sessionToken,
    destinationNetwork,
    sourceAmount,
    sourceCurrency,
    destinationCurrency,
    settlementSpeed
  );
};

export const createLinkAuthToken = async (
  sessionToken: string
): Promise<ApiResult<CreateLinkAuthTokenResponse>> => {
  return defaultClient.createLinkAuthToken(sessionToken);
};

export const checkout = async (
  cosId: string,
  sessionToken: string
): Promise<ApiResult<OnrampSessionResponse>> => {
  return defaultClient.checkout(cosId, sessionToken);
};

export const fetchCustomerWallets = async (
  cryptoCustomerId: string,
  sessionToken: string
): Promise<ApiResult<CustomerWalletsResponse>> => {
  return defaultClient.fetchCustomerWallets(cryptoCustomerId, sessionToken);
};

export type {
  OnrampConfig,
  CreateAuthIntentResponse,
  CompleteAuthIntentResponse,
  CreateLinkAuthTokenResponse,
  CustomerWallet,
  CustomerWalletsResponse,
  CreateOnrampSessionRequest,
  OnrampSessionResponse,
  ApiError,
  ApiResult,
};

export default OnrampBackend;
