import {
  FailedError,
  resolveClientArgs,
  type StripeClient,
  type StripeError,
} from '@stripe/react-native-core';

/**
 * Preview. Options for creating or updating a Payment Method Messaging controller.
 *
 * @beta
 */
export interface CreatePaymentMethodMessagingOptions {
  /** Amount intended to be collected, in the smallest currency unit. */
  amount: number;
  /** Three-letter ISO currency code, in lowercase. */
  currency: string;
  /** Language code used to localize the message. */
  locale?: string;
  /** Two-letter country code of the customer's location. */
  country?: string;
  /** Payment methods to request messaging for. */
  paymentMethodTypes?: string[];
}

/**
 * Preview. Status of a Payment Method Messaging controller.
 *
 * @beta
 */
export type PaymentMethodMessagingControllerStatus =
  | 'loading'
  | 'loaded'
  | 'no_content'
  | 'destroyed';

/**
 * Preview. Controller for Payment Method Messaging. Mount `PaymentMethodMessagingElement` with this controller to load messaging. Native results set `status` and `error`. Reading `status` or `error` does not subscribe the caller to later changes. `update` makes a mounted element load messaging again, even with the same options. `destroy` unmounts the element.
 *
 * @beta
 */
export interface PaymentMethodMessagingController {
  readonly status: PaymentMethodMessagingControllerStatus;
  readonly error: StripeError | null;
  update(options: CreatePaymentMethodMessagingOptions): Promise<void>;
  destroy(): Promise<void>;
}

const DESTROYED = 'This payment method messaging controller was destroyed.';
const CONFIGURE_FAILED = 'Failed to configure payment method messaging element';
const MISSING_CLIENT = 'A StripeClient is required.';

type Listener = () => void;

type Session = {
  id: number;
  options: CreatePaymentMethodMessagingOptions;
  client: ReturnType<typeof resolveClientArgs>;
  status: PaymentMethodMessagingControllerStatus;
  error: StripeError | null;
  generation: number;
  destroyed: boolean;
  listeners: Set<Listener>;
};

type MessagingBinding = {
  readonly id: number;
  readonly generation: number;
  readonly options: CreatePaymentMethodMessagingOptions;
  readonly client: ReturnType<typeof resolveClientArgs>;
  subscribe(listener: Listener): () => void;
  applyNativeResult(
    result: {
      status?: string;
      message?: string;
      code?: string;
      stripeErrorCode?: string;
    },
    generation: number
  ): void;
};

const bindings = new WeakMap<
  PaymentMethodMessagingController,
  MessagingBinding
>();

let nextSessionId = 1;

function notify(session: Session): void {
  session.listeners.forEach((listener) => listener());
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

function errorFromNative(result: {
  message?: string;
  code?: string;
  stripeErrorCode?: string;
}): StripeError {
  const message =
    typeof result.message === 'string' && result.message !== ''
      ? result.message
      : CONFIGURE_FAILED;
  const details: { nativeErrorCode?: string; stripeErrorCode?: string } = {};
  if (typeof result.code === 'string' && result.code !== '') {
    details.nativeErrorCode = result.code;
  }
  if (
    typeof result.stripeErrorCode === 'string' &&
    result.stripeErrorCode !== ''
  ) {
    details.stripeErrorCode = result.stripeErrorCode;
  }
  return new FailedError(message, details);
}

function applyOptions(
  session: Session,
  options: CreatePaymentMethodMessagingOptions
): void {
  session.options = copyOptions(options);
  session.generation += 1;
  session.status = 'loading';
  session.error = null;
  notify(session);
}

function createBinding(session: Session): MessagingBinding {
  return {
    get id() {
      return session.id;
    },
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
    applyNativeResult(result, generation) {
      if (session.destroyed || generation !== session.generation) {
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

/**
 * Returns the binding a mounted `PaymentMethodMessagingElement` uses for this controller.
 */
export function messagingBinding(
  element: PaymentMethodMessagingController | null
): MessagingBinding | null {
  if (element == null) {
    return null;
  }
  return bindings.get(element) ?? null;
}

/**
 * Preview. Creates a Payment Method Messaging controller. Creating a controller does not install the client. The element runs on the client passed in. On iOS that is the call's client, even when nothing is installed. On Android install that client first; a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. Mount `PaymentMethodMessagingElement` with the controller to send its options to native code.
 *
 * @beta
 */
export async function createPaymentMethodMessaging(
  client: StripeClient,
  options: CreatePaymentMethodMessagingOptions
): Promise<PaymentMethodMessagingController> {
  if ((client as StripeClient | null | undefined) == null) {
    throw new FailedError(MISSING_CLIENT);
  }

  const session: Session = {
    id: nextSessionId,
    options: copyOptions(options),
    client: resolveClientArgs(client),
    status: 'loading',
    error: null,
    generation: 0,
    destroyed: false,
    listeners: new Set(),
  };
  nextSessionId += 1;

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
