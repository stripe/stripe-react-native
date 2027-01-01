import type { StripeError } from '@stripe/react-native-core';
import type { IntentConfiguration, PaymentMethodEvent } from './paymentSheet';
import type {
  ApplePayBaseParams,
  ApplePayConfirmParams,
  ApplePayOrderTrackingHandler,
  ApplePayShippingHandlers,
  GooglePayBaseParams,
} from './platformPay';

export type PlatformPayLifecycle = 'ready' | 'presenting' | 'destroyed';

export type PlatformPayResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: StripeError };

/**
 * Deferred intent for Platform Pay. `onConfirm` receives a payment method.
 * Confirmation tokens are not accepted: Apple Pay's SDK has no tokens.
 */
export type PlatformPayIntent = {
  mode: IntentConfiguration['mode'];
  onConfirm: (
    event: PaymentMethodEvent
  ) =>
    | { clientSecret: string }
    | { error: { message?: string; localizedMessage?: string | null } }
    | Promise<
        | { clientSecret: string }
        | { error: { message?: string; localizedMessage?: string | null } }
      >;
};

export type CreatePlatformPayOptions = {
  intent: PlatformPayIntent;
  applePay?: ApplePayBaseParams &
    ApplePayConfirmParams &
    ApplePayShippingHandlers &
    ApplePayOrderTrackingHandler;
  googlePay?: GooglePayBaseParams;
};

export type PresentPlatformPayOptions = {
  applePay?: Partial<ApplePayBaseParams>;
  googlePay?: Partial<GooglePayBaseParams>;
};

export type PlatformPayController = {
  readonly status: PlatformPayLifecycle;
  isSupported(): Promise<boolean>;
  present(options?: PresentPlatformPayOptions): Promise<PlatformPayResult>;
  dismiss(): Promise<void>;
  openSetup(): Promise<void>;
  destroy(): Promise<void>;
};

export type UsePlatformPayOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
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
