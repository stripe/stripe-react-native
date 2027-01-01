import type {
  CheckoutController,
  CheckoutCurrencySelectorElement,
  CheckoutExpressCheckoutElement,
  CheckoutPaymentElement,
} from './types';

type Listener = () => void;

type CheckoutBinding = {
  readonly controllerId: string;
  readonly destroyed: boolean;
  subscribe(listener: Listener): () => void;
};

type BindingState = {
  controller: CheckoutController;
  controllerId: string;
  listeners: Set<Listener>;
  binding: CheckoutBinding;
};

const controllers = new WeakMap<CheckoutController, BindingState>();
const paymentElements = new WeakMap<
  CheckoutPaymentElement,
  CheckoutController
>();
const currencySelectorElements = new WeakMap<
  CheckoutCurrencySelectorElement,
  CheckoutController
>();
const expressCheckoutElements = new WeakMap<
  CheckoutExpressCheckoutElement,
  CheckoutController
>();

function notify(state: BindingState): void {
  state.listeners.forEach((listener) => listener());
}

function createBinding(state: BindingState): CheckoutBinding {
  return {
    get controllerId() {
      return state.controllerId;
    },
    get destroyed() {
      return state.controller.status === 'destroyed';
    },
    subscribe(listener) {
      state.listeners.add(listener);
      return () => {
        state.listeners.delete(listener);
      };
    },
  };
}

/** Records the native id a Checkout view uses for this controller. */
export function attachCheckoutBinding(
  controller: CheckoutController,
  ids: {
    controllerId: string;
    paymentElement: CheckoutPaymentElement | null;
    currencySelectorElement: CheckoutCurrencySelectorElement | null;
    expressCheckoutElement: CheckoutExpressCheckoutElement | null;
  }
): void {
  const state: BindingState = {
    controller,
    controllerId: ids.controllerId,
    listeners: new Set(),
    binding: null as unknown as CheckoutBinding,
  };
  state.binding = createBinding(state);
  controllers.set(controller, state);
  if (ids.paymentElement != null) {
    paymentElements.set(ids.paymentElement, controller);
  }
  if (ids.currencySelectorElement != null) {
    currencySelectorElements.set(ids.currencySelectorElement, controller);
  }
  if (ids.expressCheckoutElement != null) {
    expressCheckoutElements.set(ids.expressCheckoutElement, controller);
  }
}

/** Tells React that this controller's session, status, or lifetime changed. */
export function notifyCheckoutBinding(controller: CheckoutController): void {
  const state = controllers.get(controller);
  if (state != null) {
    notify(state);
  }
}

function bindingFor(
  controller: CheckoutController | undefined
): CheckoutBinding | null {
  if (controller == null) {
    return null;
  }
  return controllers.get(controller)?.binding ?? null;
}

/**
 * Returns the binding a mounted Checkout view or `useCheckout` uses for this
 * controller. Not exported from the package.
 */
export function checkoutBinding(
  controller: CheckoutController | null
): CheckoutBinding | null {
  return bindingFor(controller ?? undefined);
}

/** Returns the binding for a Payment Element or Currency Selector Element. */
export function checkoutElementBinding(
  element: CheckoutPaymentElement | CheckoutCurrencySelectorElement | null
): CheckoutBinding | null {
  if (element == null) {
    return null;
  }
  return bindingFor(
    paymentElements.get(element as CheckoutPaymentElement) ??
      currencySelectorElements.get(element as CheckoutCurrencySelectorElement)
  );
}

/** Returns the binding for an Express Checkout Element. */
export function checkoutExpressElementBinding(
  element: CheckoutExpressCheckoutElement | null
): CheckoutBinding | null {
  if (element == null) {
    return null;
  }
  return bindingFor(expressCheckoutElements.get(element));
}
