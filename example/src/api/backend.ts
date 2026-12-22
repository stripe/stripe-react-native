import { API_URL } from '../Config';

// The example's calls to the demo backend (see Config.ts). The backend acts as
// one of several test merchants and creates the Stripe objects a screen needs.

// The default merchant is a US one. Payment methods it can't accept use the
// merchant of a country that can.
const MERCHANT_BY_PAYMENT_METHOD: Record<string, string> = {
  au_becs_debit: 'AU',
  paypal: 'GB',
  twint: 'GB',
  revolut_pay: 'GB',
  pay_by_bank: 'GB',
  alma: 'FR',
  billie: 'FR',
  grabpay: 'SG',
};

export function merchantFor(paymentMethod?: string): string {
  return MERCHANT_BY_PAYMENT_METHOD[paymentMethod ?? ''] ?? 'US';
}

const ITEM_PRICES: Record<string, number> = {
  'id-1': 1400,
  'id-2': 2000,
  'id-3': 3000,
  'id-4': 4000,
  'id-5': 5000,
};

// In your app, compute the amount on your server so the client can't change it.
function orderAmount(items: string[] = ['id-1']): number {
  return items.reduce((total, id) => total + (ITEM_PRICES[id] ?? 0), 0);
}

// The backend normally returns JSON, including `{ error: string }` on failure.
async function post(path: string, body: object = {}): Promise<any> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // The playground's confirm_intent route sends failures as plain text.
  if (
    !response.ok &&
    !response.headers.get('content-type')?.includes('application/json')
  ) {
    return { error: (await response.text()) || `HTTP ${response.status}` };
  }
  return await response.json();
}

export async function fetchMerchantPublishableKey(
  paymentMethod?: string
): Promise<string> {
  const response = await fetch(
    `${API_URL}/playground/publishable_key?merchant=${merchantFor(paymentMethod)}`
  );
  const { publishable_key } = await response.json();
  return publishable_key;
}

type IntentParams = {
  email?: string;
  // An existing customer's ID. Without one, the intent gets a new customer.
  customer?: string;
  currency?: string;
  items?: string[];
  payment_method_types?: string[];
  // Leaves the PaymentIntent for the server to confirm (see confirmOnServer).
  manualConfirmation?: boolean;
};

type IntentResult = {
  clientSecret: string;
  // The customer the intent belongs to.
  customer: string;
  error?: string;
};

async function createIntent(
  mode: 'payment' | 'setup',
  {
    email,
    customer,
    currency,
    items,
    payment_method_types,
    manualConfirmation,
  }: IntentParams
): Promise<IntentResult> {
  const types = payment_method_types?.length ? payment_method_types : ['card'];
  const result = await post('/playground/checkout', {
    merchant: merchantFor(types[0]),
    mode,
    currency,
    amount: orderAmount(items),
    customer: customer ?? 'new',
    customer_email: email,
    customer_key_type: 'none',
    supported_payment_methods: types,
    use_manual_confirmation: manualConfirmation,
  });
  return {
    clientSecret: result.intentClientSecret,
    customer: result.customerId,
    error: result.error,
  };
}

export function createPaymentIntent(params: IntentParams) {
  return createIntent('payment', params);
}

export function createSetupIntent(params: IntentParams) {
  return createIntent('setup', params);
}

export async function createAndConfirmSetupIntent(
  paymentMethodId: string,
  returnURL: string
): Promise<string> {
  const { clientSecret, error } = await createSetupIntent({});
  if (error || !clientSecret) {
    throw new Error(error || 'The backend did not create a SetupIntent.');
  }

  // Unlike confirm_on_server (PaymentIntents only), this route supports setup.
  const result = await post('/playground/confirm_intent', {
    mode: 'setup',
    client_secret: clientSecret,
    payment_method_id: paymentMethodId,
    return_url: returnURL,
  });
  if (result.error || !result.client_secret) {
    throw new Error(
      result.error || 'The backend did not confirm the SetupIntent.'
    );
  }
  return result.client_secret;
}

// What PaymentSheet and the Embedded Payment Element start from: a new
// customer, the key that lets the SDK read its saved payment methods
// ('customer_session' or 'legacy_ephemeral_key'), and a PaymentIntent or, for
// `setup`, a SetupIntent.
export async function fetchPaymentSheetParams(
  customerKeyType: string,
  mode: 'payment' | 'setup' = 'payment'
): Promise<{
  paymentIntent: string;
  setupIntent: string;
  customer: string;
  ephemeralKey?: string;
  customerSessionClientSecret?: string;
  error?: string;
}> {
  const result = await post('/playground/checkout', {
    mode,
    currency: 'usd',
    amount: 1099,
    automatic_payment_methods: true,
    customer: 'new',
    ...(customerKeyType === 'customer_session'
      ? {
          customer_key_type: 'customer_session',
          customer_session_payment_method_save: 'enabled',
          customer_session_payment_method_remove: 'enabled',
          customer_session_payment_method_redisplay: 'enabled',
          customer_session_payment_method_allow_redisplay_filters: [
            'unspecified',
            'limited',
            'always',
          ],
        }
      : { customer_key_type: 'legacy' }),
  });
  return {
    paymentIntent: result.intentClientSecret,
    setupIntent: result.intentClientSecret,
    customer: result.customerId,
    ephemeralKey: result.customerEphemeralKeySecret,
    customerSessionClientSecret: result.customerSessionClientSecret,
    error: result.error,
  };
}

// The PaymentIntent a deferred-intent screen creates once the customer has
// chosen how to pay. The SDK confirms it with the payment method.
export async function createPaymentIntentForPaymentSheet(params: {
  customerId?: string;
  // Per payment method type, such as { card: 'off_session' }.
  setupFutureUsage?: Record<string, string>;
}): Promise<{ clientSecret: string; error?: string }> {
  const result = await post('/playground/checkout', {
    mode: 'payment',
    currency: 'usd',
    amount: 5099,
    automatic_payment_methods: true,
    customer: params.customerId,
    customer_key_type: 'none',
    payment_method_options_setup_future_usage: params.setupFutureUsage,
  });
  return { clientSecret: result.intentClientSecret, error: result.error };
}

// Confirms a PaymentIntent on the server, as an integration that finalizes
// payments there does: with a payment method, or with none to confirm again
// after handleNextAction.
export function confirmOnServer(params: {
  clientSecret: string;
  paymentMethodId?: string;
  cvcToken?: string;
  offSession?: boolean;
  useStripeSdk?: boolean;
}): Promise<{ status?: string; error?: string }> {
  return post('/playground/confirm_on_server', {
    client_secret: params.clientSecret,
    payment_method_id: params.paymentMethodId,
    cvc_token: params.cvcToken,
    off_session: params.offSession,
    use_stripe_sdk: params.useStripeSdk,
  });
}

// ===== CustomerSheet

export async function fetchCustomerSheetParams(): Promise<{
  customer: string;
  ephemeralKeySecret: string;
  setupIntent: string;
}> {
  const { customerId, customerEphemeralKeySecret } = await post(
    '/playground/customer_ephemeral_key',
    { customer_type: 'new' }
  );
  return {
    customer: customerId,
    ephemeralKeySecret: customerEphemeralKeySecret,
    setupIntent: customerId && (await createCustomerSetupIntent(customerId)),
  };
}

// A CustomerSession for CustomerSheet, for `customerId` or a new customer.
export async function createCustomerSheetSession(
  customerId?: string
): Promise<{ customer: string; customerSessionClientSecret: string }> {
  const result = await post('/playground/customer_ephemeral_key', {
    customer_type: customerId ?? 'new',
    customer_key_type: 'customer_session',
    customer_session_payment_method_remove: 'enabled',
  });
  return {
    customer: result.customerId,
    customerSessionClientSecret: result.customerSessionClientSecret,
  };
}

export async function createCustomerSetupIntent(
  customerId: string
): Promise<string> {
  const { client_secret } = await post('/playground/create_setup_intent', {
    customer_id: customerId,
    payment_method_types: ['card'],
  });
  return client_secret;
}

// Each answers with Stripe's own JSON, which is what a CustomerAdapter returns.

export async function listPaymentMethods(customerId: string): Promise<any[]> {
  const { data } = await post('/playground/list_payment_methods', {
    customer_id: customerId,
  });
  return data ?? [];
}

export function attachPaymentMethod(
  paymentMethodId: string,
  customerId: string
): Promise<any> {
  return post('/playground/attach_payment_method', {
    payment_method_id: paymentMethodId,
    request_params: { customer: customerId },
  });
}

export function detachPaymentMethod(paymentMethodId: string): Promise<any> {
  return post('/playground/detach_payment_method', {
    payment_method_id: paymentMethodId,
  });
}

// ===== Financial Connections

export async function createFinancialConnectionsSession(): Promise<{
  clientSecret: string;
  error?: string;
}> {
  const { client_secret, error } = await post(
    '/playground/financial_connections_session'
  );
  return { clientSecret: client_secret, error };
}

// ===== Connect

// The Connect screens act as the backend's Connect platform, on the first of
// its connected accounts.
export async function fetchConnectAppInfo(): Promise<{
  publishableKey: string;
  account: string;
}> {
  const response = await fetch(`${API_URL}/connect/app_info`);
  const { publishable_key, available_merchants } = await response.json();
  return {
    publishableKey: publishable_key,
    account: available_merchants[0].merchant_id,
  };
}

export async function createAccountSession(account: string): Promise<string> {
  const response = await fetch(`${API_URL}/connect/account_session`, {
    method: 'POST',
    headers: { account },
  });
  const { client_secret } = await response.json();
  return client_secret;
}
