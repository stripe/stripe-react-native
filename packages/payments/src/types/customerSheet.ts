import type { StripeClient } from '@stripe/react-native-core';
import type { BillingDetails } from './common';
import type { CardBrand, Result as PaymentMethodResult } from './paymentMethod';
import type { PaymentOptionDisplayData } from './paymentSheet';

export type CustomerAdapter = {
  fetchPaymentMethods?(): Promise<Array<Record<string, unknown>>>;
  attachPaymentMethod?(
    paymentMethodId: string
  ): Promise<Record<string, unknown>>;
  detachPaymentMethod?(
    paymentMethodId: string
  ): Promise<Record<string, unknown>>;
  setSelectedPaymentOption?(paymentOption: string | null): Promise<void>;
  fetchSelectedPaymentOption?(): Promise<string | null>;
  setupIntentClientSecretForCustomerAttach?(): Promise<string>;
};

export type CustomerSessionClientSecret = {
  customerId: string;
  clientSecret: string;
};

export type ClientSecretProvider = {
  provideSetupIntentClientSecret(): Promise<string>;
  provideCustomerSessionClientSecret(): Promise<CustomerSessionClientSecret>;
};

export type CustomerSheetIntentConfiguration = {
  paymentMethodTypes?: string[];
  onBehalfOf?: string;
};

type CustomerSheetSharedOptions = {
  merchantDisplayName?: string;
  returnURL?: string;
  applePayEnabled?: boolean;
  googlePayEnabled?: boolean;
  appearance?: Record<string, unknown>;
  defaultBillingDetails?: BillingDetails;
  billingDetailsCollectionConfiguration?: Record<string, unknown>;
  /** iOS only. */
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  headerTextForSelectionScreen?: string;
  /** iOS only. */
  removeSavedPaymentMethodMessage?: string;
  /** Android only. */
  paymentMethodOrder?: string[];
  preferredNetworks?: CardBrand[];
  /** Preview. May be removed. */
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
  cardBrandAcceptance?: Record<string, unknown>;
  opensCardScannerAutomatically?: boolean;
};

type LegacyCustomerSheetOptions = CustomerSheetSharedOptions & {
  customerId: string;
  customerEphemeralKeySecret: string;
  setupIntentClientSecret?: string;
  customerAdapter?: CustomerAdapter;
  intentConfiguration?: never;
  clientSecretProvider?: never;
};

type CustomerSessionSheetOptions = CustomerSheetSharedOptions & {
  intentConfiguration: CustomerSheetIntentConfiguration;
  clientSecretProvider: ClientSecretProvider;
  customerId?: never;
  customerEphemeralKeySecret?: never;
  setupIntentClientSecret?: never;
  customerAdapter?: never;
};

export type CreateCustomerSheetOptions =
  | LegacyCustomerSheetOptions
  | CustomerSessionSheetOptions;

export type PresentCustomerSheetOptions = {
  timeout?: number;
  /** iOS only. Ignored on Android. */
  iosPresentationStyle?:
    | 'fullscreen'
    | 'popover'
    | 'pageSheet'
    | 'formSheet'
    | 'automatic'
    | 'overFullScreen';
  /** iOS only. Ignored on Android. */
  iosAnimationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
};

export type CustomerSheetResult =
  | {
      status: 'selected';
      paymentOption: PaymentOptionDisplayData;
      paymentMethod?: PaymentMethodResult;
    }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

export type CustomerSheetLifecycle = 'ready' | 'presenting' | 'destroyed';

export type CustomerSheetController = {
  readonly status: CustomerSheetLifecycle;
  present(options?: PresentCustomerSheetOptions): Promise<CustomerSheetResult>;
  retrievePaymentOptionSelection(): Promise<CustomerSheetResult>;
  destroy(): Promise<void>;
};

export type UseCustomerSheetOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreateCustomerSheetOptions>;
};

export type CustomerSheetHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';
