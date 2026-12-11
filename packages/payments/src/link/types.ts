import type {
  StripeClient,
  StripeError,
  StripeErrorPayload,
  StripeWebUnsupportedError,
} from '@stripe/react-native-core';
import type { LinkAppearance } from '../types/linkAppearance';
import type { Result as PaymentMethodResult } from '../types/paymentMethod';

export type { LinkAppearance };

/** Preview. May be removed. */
export type LinkPaymentMethodType = 'card' | 'bankAccount';

/** Preview. May be removed. */
export type LinkBillingDetailsCollectionConfiguration = {
  name?: 'automatic' | 'never' | 'always';
  phone?: 'automatic' | 'never' | 'always';
  email?: 'automatic' | 'never' | 'always';
  address?: 'automatic' | 'never' | 'full';
  attachDefaultsToPaymentMethod?: boolean;
};

/** Preview. May be removed. */
export type LinkControllerConfiguration = {
  merchantDisplayName: string;
  email?: string;
  phoneNumber?: string;
  supportedPaymentMethodTypes?: LinkPaymentMethodType[];
  paymentMethodTypes?: string[];
  allowLogout?: boolean;
  billingDetailsCollectionConfiguration?: LinkBillingDetailsCollectionConfiguration;
  appearance?: LinkAppearance;
};

/** Preview. May be removed. */
export type LinkPaymentMethodPreview = {
  icon: string;
  label: string;
  sublabel?: string;
};

type LinkControllerFailure = StripeErrorPayload<
  'Failed' | 'Canceled' | 'Unknown'
>;

/** Preview. May be removed. */
export type LinkControllerInitResult =
  | { error?: undefined }
  | { error: LinkControllerFailure };

/** Preview. May be removed. */
export type LinkControllerConfirmSetupIntentResult = LinkControllerInitResult;

/** Preview. May be removed. */
export type LinkControllerPresentResult =
  | {
      paymentMethod: PaymentMethodResult;
      paymentMethodPreview?: LinkPaymentMethodPreview;
      error?: undefined;
    }
  | {
      paymentMethod?: undefined;
      paymentMethodPreview?: undefined;
      error: LinkControllerFailure;
    };

/** Preview. May be removed. */
export type LinkPresentResult =
  | {
      status: 'completed';
      paymentMethod: PaymentMethodResult;
      paymentMethodPreview?: LinkPaymentMethodPreview;
    }
  | { status: 'canceled' }
  | { status: 'failed'; error: StripeError | StripeWebUnsupportedError };

/** Preview. May be removed. */
export type LinkConfirmResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: StripeError | StripeWebUnsupportedError };

/** Preview. May be removed. */
export type LinkController = {
  present(): Promise<LinkPresentResult>;
  confirmSetupIntent(clientSecret: string): Promise<LinkConfirmResult>;
  destroy(): Promise<void>;
};

/** Preview. May be removed. */
export type LinkControllerHookStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Preview. May be removed. */
export type UseLinkControllerOptions = {
  getConfiguration: () => Promise<LinkControllerConfiguration>;
  client?: StripeClient;
};

/** Preview. May be removed. */
export type UseLinkControllerResult = {
  status: LinkControllerHookStatus;
  error: Error | null;
  present: () => Promise<LinkPresentResult>;
  confirmSetupIntent: (clientSecret: string) => Promise<LinkConfirmResult>;
};
