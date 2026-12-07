import type { StripeClient } from '@stripe/react-native-core';
import type { Result as PaymentMethod } from './paymentMethod';
import type { IntentConfiguration } from './paymentSheet';
import type {
  ApplePayBaseParams,
  ApplePayConfirmParams,
  CartSummaryItem,
  GooglePayBaseParams,
  ShippingContact,
  ShippingMethod,
} from './platformPay';

export type PlatformPayLifecycle = 'ready' | 'presenting' | 'destroyed';

export type PlatformPayResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

export type PlatformPayUpdateOptions = {
  cartItems?: CartSummaryItem[];
  shippingMethods?: ShippingMethod[];
};

export type PresentPlatformPayOptions = {
  applePay?: Partial<ApplePayBaseParams & ApplePayConfirmParams>;
  googlePay?: Partial<GooglePayBaseParams>;
};

export type CreatePlatformPayOptions = {
  intent?: IntentConfiguration;
  paymentIntentClientSecret?: string;
  setupIntentClientSecret?: string;
  returnURL?: string;
  applePay?: ApplePayBaseParams & ApplePayConfirmParams;
  googlePay?: GooglePayBaseParams;
};

export type PlatformPayController = {
  readonly status: PlatformPayLifecycle;
  isSupported(): Promise<boolean>;
  present(options?: PresentPlatformPayOptions): Promise<PlatformPayResult>;
  update(patch: PlatformPayUpdateOptions): Promise<void>;
  dismiss(): Promise<void>;
  openSetup(): Promise<void>;
  destroy(): Promise<void>;
};

export type PlatformPayPaymentMethod = {
  paymentMethod: PaymentMethod;
  shippingContact?: ShippingContact;
};

export type UsePlatformPayOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreatePlatformPayOptions>;
};

export type PlatformPayHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';

export type UsePlatformPayResult = {
  supported: boolean | null;
  status: PlatformPayHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  dismiss: () => Promise<void>;
  openSetup: () => Promise<void>;
  present: (options?: PresentPlatformPayOptions) => Promise<PlatformPayResult>;
  update: (patch: PlatformPayUpdateOptions) => Promise<void>;
  controller: PlatformPayController | null;
};

export type PlatformPayButtonType =
  | 'pay'
  | 'default'
  | 'buy'
  | 'book'
  | 'checkout'
  | 'donate'
  | 'order'
  | 'subscribe'
  | 'setUp'
  | 'inStore'
  | 'reload'
  | 'addMoney'
  | 'topUp'
  | 'rent'
  | 'support'
  | 'contribute'
  | 'tip'
  | 'continue'
  | 'googlePayMark';

export type PlatformPayButtonAppearance =
  | 'black'
  | 'white'
  | 'whiteOutline'
  | 'automatic';
