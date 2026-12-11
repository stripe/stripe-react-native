import {
  CanceledError,
  FailedError,
  StripeError,
  TimeoutError,
  UnknownError,
  resolveClientArgs,
  type StripeClient,
  type StripeErrorDetails,
} from '@stripe/react-native-core';

/** Preview. May be removed. */
export enum PaymentMethodMessagingElementStyle {
  Flat = 'flat',
  Dark = 'dark',
  Light = 'light',
  Automatic = 'automatic',
}

/** Preview. May be removed. */
export type PaymentMethodMessagingThemedColor =
  | string
  | { light?: string; dark?: string };

/** Preview. May be removed. */
export interface PaymentMethodMessagingElementFont {
  family?: string;
  size?: number;
}

/** Preview. May be removed. */
export interface PaymentMethodMessagingElementAppearance {
  font?: PaymentMethodMessagingElementFont;
  textColor?: PaymentMethodMessagingThemedColor;
  linkTextColor?: PaymentMethodMessagingThemedColor;
  style?: PaymentMethodMessagingElementStyle;
}

/** Preview. May be removed. */
export interface CreatePaymentMethodMessagingOptions {
  amount: number;
  currency: string;
  locale?: string;
  country?: string;
  paymentMethodTypes?: string[];
}

/** Preview. May be removed. */
export type PaymentMethodMessagingControllerStatus =
  | 'loading'
  | 'loaded'
  | 'no_content'
  | 'destroyed';

/** Preview. May be removed. */
export type PaymentMethodMessagingHookStatus =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'no_content'
  | 'error';

/** Preview. May be removed. */
export interface PaymentMethodMessagingController {
  readonly status: PaymentMethodMessagingControllerStatus;
  readonly error: StripeError | null;
  update(options: CreatePaymentMethodMessagingOptions): Promise<void>;
  destroy(): Promise<void>;
}

const AMOUNT_INTEGER = 'amount must be an integer';
const DESTROYED = 'This payment method messaging controller was destroyed.';
const CONFIGURE_FAILED = 'Failed to configure payment method messaging element';
const MISSING_CLIENT = 'A StripeClient is required.';

type Listener = () => void;

type Session = {
  options: CreatePaymentMethodMessagingOptions;
  client: ReturnType<typeof resolveClientArgs> | null;
  status: PaymentMethodMessagingControllerStatus;
  error: StripeError | null;
  generation: number;
  destroyed: boolean;
  listeners: Set<Listener>;
};

type MessagingBinding = {
  readonly generation: number;
  readonly options: CreatePaymentMethodMessagingOptions;
  readonly client: ReturnType<typeof resolveClientArgs> | null;
  subscribe(listener: Listener): () => void;
  applyNativeResult(result: {
    status?: string;
    message?: string;
    code?: string;
    stripeErrorCode?: string;
  }): void;
};

const bindings = new WeakMap<
  PaymentMethodMessagingController,
  MessagingBinding
>();

function notify(session: Session): void {
  session.listeners.forEach((listener) => listener());
}

function integerAmount(amount: number): boolean {
  return typeof amount === 'number' && Number.isInteger(amount);
}

function copyOptions(
  options: CreatePaymentMethodMessagingOptions
): CreatePaymentMethodMessagingOptions {
  const copy: CreatePaymentMethodMessagingOptions = {
    amount: options.amount,
    currency: options.currency,
  };
  if (options.locale != null) {
    copy.locale = options.locale;
  }
  if (options.country != null) {
    copy.country = options.country;
  }
  if (options.paymentMethodTypes != null) {
    copy.paymentMethodTypes = options.paymentMethodTypes.slice();
  }
  return copy;
}

function stripeDetails(
  stripeErrorCode: string | undefined
): StripeErrorDetails {
  if (typeof stripeErrorCode === 'string' && stripeErrorCode !== '') {
    return { stripeErrorCode };
  }
  return {};
}

function messagingError(
  message: string,
  code: string | undefined,
  stripeErrorCode: string | undefined
): StripeError {
  const details = stripeDetails(stripeErrorCode);
  switch (code) {
    case 'Canceled':
      return new CanceledError(message, details);
    case 'Timeout':
      return new TimeoutError(message, details);
    case 'Unknown':
      return new UnknownError(message, details);
    default:
      return new FailedError(message, details);
  }
}

function amountError(): StripeError {
  return new FailedError(AMOUNT_INTEGER);
}

function errorFromNative(result: {
  message?: string;
  code?: string;
  stripeErrorCode?: string;
}): StripeError {
  const message =
    typeof result.message === 'string' && result.message !== ''
      ? result.message
      : CONFIGURE_FAILED;
  return messagingError(message, result.code, result.stripeErrorCode);
}

function rejectAmount(session: Session): void {
  session.status = 'loading';
  session.error = amountError();
  notify(session);
}

function applyOptions(
  session: Session,
  options: CreatePaymentMethodMessagingOptions
): void {
  session.options = copyOptions(options);
  session.generation += 1;
  if (!integerAmount(options.amount)) {
    rejectAmount(session);
    return;
  }
  session.status = 'loading';
  session.error = null;
  notify(session);
}

function createBinding(session: Session): MessagingBinding {
  return {
    get generation() {
      return session.generation;
    },
    get options() {
      return session.options;
    },
    get client() {
      return session.client;
    },
    subscribe(listener) {
      session.listeners.add(listener);
      return () => {
        session.listeners.delete(listener);
      };
    },
    applyNativeResult(result) {
      if (session.destroyed) {
        return;
      }
      if (result.status === 'loaded') {
        session.status = 'loaded';
        session.error = null;
      } else if (result.status === 'no_content') {
        session.status = 'no_content';
        session.error = null;
      } else if (result.status === 'loading') {
        session.status = 'loading';
        session.error = null;
      } else {
        session.status = 'loading';
        session.error = errorFromNative(result);
      }
      notify(session);
    },
  };
}

/** Preview. May be removed. */
export function messagingBinding(
  element:
    | PaymentMethodMessagingController
    | {
        controller: PaymentMethodMessagingController | null;
        reload: () => Promise<void>;
      }
    | null
): MessagingBinding | null {
  if (element == null) {
    return null;
  }
  if ('reload' in element) {
    if (element.controller == null) {
      return null;
    }
    return bindings.get(element.controller) ?? null;
  }
  return bindings.get(element) ?? null;
}

/** Preview. May be removed. */
export async function createPaymentMethodMessaging(
  client: StripeClient,
  options: CreatePaymentMethodMessagingOptions
): Promise<PaymentMethodMessagingController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  const session: Session = {
    options: copyOptions(options),
    client: resolveClientArgs(client),
    status: 'loading',
    error: null,
    generation: 0,
    destroyed: false,
    listeners: new Set(),
  };
  if (!integerAmount(options.amount)) {
    session.error = amountError();
  }

  const controller: PaymentMethodMessagingController = {
    get status() {
      return session.status;
    },
    get error() {
      return session.error;
    },
    async update(next) {
      if (session.destroyed) {
        throw new FailedError(DESTROYED);
      }
      applyOptions(session, next);
    },
    async destroy() {
      if (session.destroyed) {
        return;
      }
      session.destroyed = true;
      session.status = 'destroyed';
      session.error = null;
      notify(session);
    },
  };
  bindings.set(controller, createBinding(session));
  return controller;
}
