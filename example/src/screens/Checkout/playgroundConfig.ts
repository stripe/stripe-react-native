import type { CheckoutElements } from '@stripe/stripe-react-native/src/types/CheckoutElements';
import { hostedBackendURL } from './backend';

export type PaymentElementMode = 'sheet' | 'view';
export type ExpressButtonTheme =
  | 'default'
  | CheckoutElements.ExpressCheckoutElementConfiguration.ButtonTheme;
export type ExpressBorderRadius = 'default' | '0' | '12' | '24';
export type ExpressLayoutLimit = 'default' | '1' | '2';
export type Currency = 'usd' | 'eur' | 'gbp' | 'cad' | 'aud' | 'jpy';
export type CustomerType = 'guest' | 'new' | 'returning';
export type EmailSource = 'none' | 'checkoutSession' | 'customer' | 'local';
export type CartScenario = 'standard' | 'zeroAmount';
export type BillingAddressCollection = 'automatic' | 'required';
export type DefaultShippingAddressOption = 'none' | 'usTestAddress' | 'custom';
export type BackendOption = 'hosted' | 'localhost' | 'manual';
export type AdaptivePricingCountry =
  | 'none'
  | 'US'
  | 'FR'
  | 'DE'
  | 'JP'
  | 'GB'
  | 'BR';

export type ShippingAddressDraft = {
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type PlaygroundSettings = {
  paymentElementMode: PaymentElementMode;
  expressCheckoutEnabled: boolean;
  expressButtonTheme: ExpressButtonTheme;
  expressBorderRadius: ExpressBorderRadius;
  expressMaxRows: ExpressLayoutLimit;
  expressMaxColumns: ExpressLayoutLimit;
  currency: Currency;
  customerType: CustomerType;
  backendOption: BackendOption;
  backendURL: string;
  emailSource: EmailSource;
  email: string;
  cartScenario: CartScenario;
  collectShippingAddress: boolean;
  defaultShippingAddressOption: DefaultShippingAddressOption;
  customShippingAddress: ShippingAddressDraft;
  billingAddressCollection: BillingAddressCollection;
  automaticPaymentMethods: boolean;
  automaticTax: boolean;
  paymentMethodSave: boolean;
  paymentMethodRemove: boolean;
  linkMode: 'automatic' | 'never';
  applePayEnabled: boolean;
  paymentElementApplePayEnabled: boolean;
  adaptivePricingCountry: AdaptivePricingCountry;
  paymentMethodTypes: string[];
};

export type CheckoutCartParams = {
  clientSecret: string;
  settings: PlaygroundSettings;
};

export const checkoutPlaygroundSettingsKey =
  'CheckoutPlaygroundSettings.reactNative';

export const usTestAddress: ShippingAddressDraft = {
  name: 'Jenny Rosen',
  line1: '510 Townsend St',
  line2: '',
  city: 'San Francisco',
  state: 'CA',
  postalCode: '94103',
  country: 'US',
};

export const defaultPlaygroundSettings: PlaygroundSettings = {
  paymentElementMode: 'sheet',
  expressCheckoutEnabled: false,
  expressButtonTheme: 'default',
  expressBorderRadius: 'default',
  expressMaxRows: 'default',
  expressMaxColumns: 'default',
  currency: 'usd',
  customerType: 'guest',
  backendOption: 'hosted',
  backendURL: hostedBackendURL,
  emailSource: 'checkoutSession',
  email: 'jenny@example.com',
  cartScenario: 'standard',
  collectShippingAddress: true,
  defaultShippingAddressOption: 'none',
  customShippingAddress: usTestAddress,
  billingAddressCollection: 'automatic',
  automaticPaymentMethods: false,
  automaticTax: true,
  paymentMethodSave: true,
  paymentMethodRemove: true,
  linkMode: 'automatic',
  applePayEnabled: true,
  paymentElementApplePayEnabled: true,
  adaptivePricingCountry: 'none',
  paymentMethodTypes: ['card'],
};

// Resolve presets on load as well as on selection, so a saved URL can't pin
// Hosted to a backend from an older build. Only Manual owns its URL.
export const backendURLForOption = (
  option: BackendOption = defaultPlaygroundSettings.backendOption,
  currentURL = hostedBackendURL
): string => {
  switch (option) {
    case 'hosted':
      return hostedBackendURL;
    case 'localhost':
      return 'http://127.0.0.1:8081';
    case 'manual':
      return currentURL;
  }
};

export function resolvedEmail(settings: PlaygroundSettings): string | null {
  if (settings.emailSource === 'none') {
    return null;
  }
  if (
    settings.adaptivePricingCountry !== 'none' &&
    (settings.emailSource === 'checkoutSession' ||
      settings.emailSource === 'customer')
  ) {
    return `test+location_${settings.adaptivePricingCountry}@example.com`;
  }
  const email = settings.email.trim();
  return email || null;
}

export function validateSettings(settings: PlaygroundSettings): string | null {
  if (
    settings.emailSource === 'checkoutSession' &&
    settings.customerType !== 'guest'
  ) {
    return 'Checkout Session server email requires Guest. Choose Guest or a different email source.';
  }
  if (
    settings.emailSource === 'customer' &&
    settings.customerType === 'guest'
  ) {
    return 'Customer server email requires a New or Returning customer.';
  }
  if (
    settings.adaptivePricingCountry !== 'none' &&
    !['checkoutSession', 'customer'].includes(settings.emailSource)
  ) {
    return 'Adaptive Pricing location requires a server email source.';
  }
  if (
    ['checkoutSession', 'customer'].includes(settings.emailSource) &&
    !resolvedEmail(settings)
  ) {
    return 'Enter a server email, or choose None for no email.';
  }
  if (
    !settings.automaticPaymentMethods &&
    settings.paymentMethodTypes.length === 0
  ) {
    return 'Select at least one payment method.';
  }
  if (!/^https?:\/\/[^\s]+$/i.test(settings.backendURL)) {
    return 'Enter a valid backend URL.';
  }
  return null;
}

const lineItems = (settings: PlaygroundSettings) =>
  settings.cartScenario === 'zeroAmount'
    ? [{ name: 'Free T-Shirt', unitAmount: 0, quantity: 1 }]
    : [
        { name: 'Classic T-Shirt', unitAmount: 3500, quantity: 2 },
        { name: 'Zip-Up Hoodie', unitAmount: 5000, quantity: 1 },
      ];

export function buildSessionParameters(
  settings: PlaygroundSettings,
  customerID?: string
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    ui_mode: 'mobile_elements',
    currency: settings.currency,
    items: [
      {
        type: 'one_time_price',
        one_time_price: {
          items: lineItems(settings).map((item) => ({
            price_data: {
              currency: settings.currency,
              unit_amount: item.unitAmount,
              product_data: {
                name: item.name,
                tax_code: 'txcd_99999999',
              },
              tax_behavior: 'exclusive',
            },
            quantity: item.quantity,
          })),
        },
      },
    ],
  };

  if (!settings.automaticPaymentMethods) {
    params.allowed_payment_method_types = [
      ...settings.paymentMethodTypes,
    ].sort();
  }
  if (settings.automaticTax) {
    params.automatic_tax = { enabled: true };
    params.invoice_creation = { enabled: true };
  }
  if (settings.billingAddressCollection === 'required') {
    params.billing_address_collection = 'required';
  }
  if (settings.collectShippingAddress) {
    params.shipping_address_collection = {
      allowed_countries: ['US', 'CA', 'IE', 'GB'],
    };
  }
  if (settings.adaptivePricingCountry !== 'none') {
    params.adaptive_pricing = { enabled: true };
  }
  if (customerID) {
    params.customer = customerID;
    if (settings.automaticTax) {
      params.customer_update = {
        ...(settings.billingAddressCollection === 'required'
          ? { address: 'auto' }
          : {}),
        ...(settings.collectShippingAddress ? { shipping: 'auto' } : {}),
      };
    }
  } else {
    if (settings.emailSource === 'checkoutSession') {
      params.customer_email = resolvedEmail(settings);
    }
    if (settings.paymentMethodSave) {
      params.customer_creation = 'always';
    }
  }
  if (customerID || settings.paymentMethodSave) {
    params.saved_payment_method_options = {
      payment_method_save: settings.paymentMethodSave ? 'enabled' : 'disabled',
      payment_method_remove: settings.paymentMethodRemove
        ? 'enabled'
        : 'disabled',
    };
  }
  return params;
}

/**
 * The Apple Pay merchant identifier is shared by every Checkout element. Omitting it
 * turns Apple Pay off for all of them.
 */
export function playgroundMerchantIdentifier(
  settings: PlaygroundSettings
): string | undefined {
  return settings.applePayEnabled
    ? 'merchant.com.stripe.react.native'
    : undefined;
}

export function checkoutConfiguration(
  params: CheckoutCartParams,
  onResult?: (result: CheckoutElements.Result) => void
): CheckoutElements.CreateOptions {
  const { clientSecret, settings } = params;
  const address =
    settings.defaultShippingAddressOption === 'usTestAddress'
      ? usTestAddress
      : settings.customShippingAddress;
  const defaults: CheckoutElements.Defaults = {};
  if (settings.emailSource === 'local') {
    defaults.email = resolvedEmail(settings) ?? undefined;
  }
  if (settings.defaultShippingAddressOption !== 'none') {
    defaults.shippingDetails = {
      name: address.name,
      address: {
        country: address.country,
        line1: address.line1,
        line2: address.line2 || undefined,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
      },
    };
  }
  return {
    clientSecret,
    returnURL: 'com.stripe.react.native://safepay',
    merchantDisplayName: 'Stripe Shop',
    defaults,
    paymentElement: {
      applePay: {
        display: settings.paymentElementApplePayEnabled ? 'automatic' : 'never',
      },
      link: { display: settings.linkMode },
    },
    ...(settings.adaptivePricingCountry !== 'none'
      ? { currencySelectorElement: {} }
      : {}),
    ...(settings.collectShippingAddress ? { shippingAddressElement: {} } : {}),
    ...(settings.expressCheckoutEnabled && onResult
      ? {
          expressCheckoutElement: {
            link: { display: settings.linkMode },
            appearance: {
              ...(settings.expressButtonTheme !== 'default'
                ? { buttonTheme: settings.expressButtonTheme }
                : {}),
              ...(settings.expressBorderRadius !== 'default'
                ? { borderRadius: Number(settings.expressBorderRadius) }
                : {}),
              buttonLayout: {
                ...(settings.expressMaxRows !== 'default'
                  ? { maxRows: Number(settings.expressMaxRows) }
                  : {}),
                ...(settings.expressMaxColumns !== 'default'
                  ? { maxColumns: Number(settings.expressMaxColumns) }
                  : {}),
              },
            },
            onResult,
          },
        }
      : {}),
  };
}
