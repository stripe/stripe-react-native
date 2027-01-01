import { TurboModuleRegistry, type EventSubscription } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
  type StripeError,
} from '@stripe/react-native-core';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import { addCustomerSheetListener } from './customerSheetEvents';
import type {
  CreateCustomerSheetOptions,
  CustomerAdapter,
  CustomerSheetControllerStatus,
  CustomerSheetResult,
  PresentCustomerSheetOptions,
} from './types/customerSheet';
import type { PaymentSheet } from '@stripe/stripe-react-native';
import type { Result as PaymentMethodResult } from './types/paymentMethod';

const DESTROYED = 'This Customer Sheet controller was destroyed.';
const MISSING_CLIENT = 'A StripeClient is required.';
const PRESENTING = 'A Customer Sheet presentation is already in progress.';

type NativeCustomerSheet = {
  initCustomerSheet(
    params: Record<string, unknown>,
    customerAdapterOverrides: Record<string, boolean>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  presentCustomerSheet(params: Record<string, unknown>): Promise<unknown>;
  retrieveCustomerSheetPaymentOptionSelection(): Promise<unknown>;
  customerSheetRequestCallback(
    response: Record<string, unknown>
  ): Promise<void>;
  clientSecretProviderCustomerSessionClientSecretCallback(
    response: Record<string, unknown>
  ): Promise<void>;
};

export type CustomerSheetController = {
  readonly status: CustomerSheetControllerStatus;
  present(options?: PresentCustomerSheetOptions): Promise<CustomerSheetResult>;
  retrievePaymentOptionSelection(): Promise<CustomerSheetResult>;
  destroy(): Promise<void>;
};

type LiveController = CustomerSheetController & {
  destroyed: boolean;
  status: CustomerSheetControllerStatus;
  subscriptions: EventSubscription[];
};

let live: LiveController | null = null;

function nativeSdk(): NativeCustomerSheet {
  return TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
    'StripePayments'
  ) as unknown as NativeCustomerSheet;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function failed(error: unknown): { status: 'failed'; error: StripeError } {
  const mapped = stripeErrorFromNative(error);
  if ('code' in mapped && mapped.code !== 'WebUnsupported') {
    return { status: 'failed', error: mapped as StripeError };
  }
  return {
    status: 'failed',
    error: new FailedError(mapped.message),
  };
}

function nativeErrorCode(result: unknown): string | undefined {
  if (!isRecord(result) || !isRecord(result.error)) {
    return undefined;
  }
  return typeof result.error.code === 'string' ? result.error.code : undefined;
}

function sheetResult(result: unknown): CustomerSheetResult {
  const code = nativeErrorCode(result);
  if (code === 'Canceled') {
    return { status: 'canceled' };
  }
  if (code != null) {
    return failed(result);
  }
  if (isRecord(result) && isRecord(result.paymentOption)) {
    const selected: CustomerSheetResult = {
      status: 'selected',
      paymentOption:
        result.paymentOption as unknown as PaymentSheet.PaymentOption,
    };
    if (isRecord(result.paymentMethod)) {
      return {
        ...selected,
        paymentMethod: result.paymentMethod as unknown as PaymentMethodResult,
      };
    }
    return selected;
  }
  return { status: 'canceled' };
}

function requestError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nativeInitParams(
  options: CreateCustomerSheetOptions
): Record<string, unknown> {
  const params: Record<string, unknown> = { ...options };
  delete params.customerAdapter;
  delete params.clientSecretProvider;
  return params;
}

function adapterOverrides(
  customerAdapter: CustomerAdapter | undefined
): Record<string, boolean> {
  if (customerAdapter == null) {
    return {};
  }
  return {
    fetchPaymentMethods: !!customerAdapter.fetchPaymentMethods,
    attachPaymentMethod: !!customerAdapter.attachPaymentMethod,
    detachPaymentMethod: !!customerAdapter.detachPaymentMethod,
    setSelectedPaymentOption: !!customerAdapter.setSelectedPaymentOption,
    fetchSelectedPaymentOption: !!customerAdapter.fetchSelectedPaymentOption,
    setupIntentClientSecretForCustomerAttach:
      !!customerAdapter.setupIntentClientSecretForCustomerAttach,
  };
}

function presentParams(
  options: PresentCustomerSheetOptions | undefined
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (options?.timeout != null) {
    params.timeout = options.timeout;
  }
  if (options?.iosPresentationStyle != null) {
    params.presentationStyle = options.iosPresentationStyle;
  }
  if (options?.iosAnimationStyle != null) {
    params.animationStyle = options.iosAnimationStyle;
  }
  return params;
}

async function answerRequest(
  requestId: string,
  run: () => Promise<Record<string, unknown>>
): Promise<void> {
  let response: Record<string, unknown>;
  try {
    response = { requestId, ...(await run()) };
  } catch (error) {
    response = { requestId, error: requestError(error) };
  }
  await nativeSdk().customerSheetRequestCallback(response);
}

function attachListeners(
  options: CreateCustomerSheetOptions
): EventSubscription[] {
  const subscriptions: EventSubscription[] = [];
  const adapter = options.customerAdapter;
  if (adapter) {
    if (adapter.fetchPaymentMethods) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterFetchPaymentMethodsCallback',
          async ({ requestId }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.fetchPaymentMethods) {
                return {
                  paymentMethods: await adapter.fetchPaymentMethods(),
                };
              }
              throw new Error(
                'Tried to call `fetchPaymentMethods` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
    if (adapter.attachPaymentMethod) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterAttachPaymentMethodCallback',
          async ({ requestId, paymentMethodId }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.attachPaymentMethod) {
                return {
                  paymentMethod: await adapter.attachPaymentMethod(
                    String(paymentMethodId)
                  ),
                };
              }
              throw new Error(
                'Tried to call `attachPaymentMethod` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
    if (adapter.detachPaymentMethod) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterDetachPaymentMethodCallback',
          async ({ requestId, paymentMethodId }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.detachPaymentMethod) {
                return {
                  paymentMethod: await adapter.detachPaymentMethod(
                    String(paymentMethodId)
                  ),
                };
              }
              throw new Error(
                'Tried to call `detachPaymentMethod` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
    if (adapter.setSelectedPaymentOption) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterSetSelectedPaymentOptionCallback',
          async ({ requestId, paymentOption }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.setSelectedPaymentOption) {
                await adapter.setSelectedPaymentOption(
                  (paymentOption as string | null) ?? null
                );
                return {};
              }
              throw new Error(
                'Tried to call `setSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
    if (adapter.fetchSelectedPaymentOption) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterFetchSelectedPaymentOptionCallback',
          async ({ requestId }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.fetchSelectedPaymentOption) {
                return {
                  paymentOption: await adapter.fetchSelectedPaymentOption(),
                };
              }
              throw new Error(
                'Tried to call `fetchSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
    if (adapter.setupIntentClientSecretForCustomerAttach) {
      subscriptions.push(
        addCustomerSheetListener(
          'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback',
          async ({ requestId }) => {
            await answerRequest(String(requestId), async () => {
              if (adapter.setupIntentClientSecretForCustomerAttach) {
                return {
                  clientSecret:
                    await adapter.setupIntentClientSecretForCustomerAttach(),
                };
              }
              throw new Error(
                'Tried to call `setupIntentClientSecretForCustomerAttach` on your CustomerAdapter, but no matching method was found.'
              );
            });
          }
        )
      );
    }
  }

  const provider = options.clientSecretProvider;
  if (provider) {
    subscriptions.push(
      addCustomerSheetListener(
        'onCustomerSessionProviderSetupIntentClientSecret',
        async ({ requestId }) => {
          await answerRequest(String(requestId), async () => ({
            clientSecret: await provider.provideSetupIntentClientSecret(),
          }));
        }
      )
    );
    subscriptions.push(
      addCustomerSheetListener(
        'onCustomerSessionProviderCustomerSessionClientSecret',
        async ({ requestId }) => {
          let response: Record<string, unknown>;
          try {
            const { customerId, clientSecret } =
              await provider.provideCustomerSessionClientSecret();
            response = { requestId, customerId, clientSecret };
          } catch (error) {
            response = { requestId, error: requestError(error) };
          }
          await nativeSdk().clientSecretProviderCustomerSessionClientSecretCallback(
            response
          );
        }
      )
    );
  }
  return subscriptions;
}

function markDestroyed(controller: LiveController): void {
  controller.destroyed = true;
  controller.status = 'destroyed';
  controller.subscriptions.forEach((subscription) => subscription.remove());
  controller.subscriptions = [];
  if (live === controller) {
    live = null;
  }
}

/**
 * Creates a Customer Sheet and returns a controller. The call runs on the
 * client passed in and does not install that client. On iOS the sheet uses
 * that client's `STPAPIClient`. iOS still looks up card numbers with the
 * installed client. US bank account linking needs that client to be the
 * installed one.
 * On Android, install that client first and keep it installed while you use
 * the sheet; a client that differs from the installed one fails with
 * `stripeErrorCode: 'client_mismatch'`.
 * Throws if configuration fails. One controller is live: creating another
 * marks the previous one destroyed. `destroy` marks this JavaScript controller
 * destroyed. It removes its adapter listeners after any open presentation
 * finishes. The native Customer Sheet
 * methods have no destroy call, so the native sheet stays until the next
 * create that succeeds, until the module is invalidated, or, on
 * Android, until the host activity is destroyed.
 *
 * `retrievePaymentOptionSelection()` with nothing saved returns
 * `{ status: 'canceled' }`.
 *
 * @param client Stripe client instance.
 * @param options Customer Sheet configuration.
 * @returns The live Customer Sheet controller.
 * @throws {StripeError} If the client is missing or configuration fails.
 */
export async function createCustomerSheet(
  client: StripeClient,
  options: CreateCustomerSheetOptions
): Promise<CustomerSheetController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  let result: unknown;
  try {
    result = await nativeSdk().initCustomerSheet(
      nativeInitParams(options),
      adapterOverrides(options.customerAdapter),
      resolveClientArgs(client)
    );
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  if (isRecord(result) && result.error != null) {
    throw stripeErrorFromNative(result);
  }
  if (live) {
    markDestroyed(live);
  }
  const subscriptions = attachListeners(options);
  const controller: LiveController = {
    destroyed: false,
    status: 'ready',
    subscriptions,
    present: async (presentOptions) => {
      if (controller.destroyed) {
        return failed(new FailedError(DESTROYED));
      }
      if (controller.status === 'presenting') {
        return failed(new FailedError(PRESENTING));
      }
      controller.status = 'presenting';
      try {
        return sheetResult(
          await nativeSdk().presentCustomerSheet(presentParams(presentOptions))
        );
      } catch (error) {
        return failed(error);
      } finally {
        if (controller.destroyed) {
          controller.subscriptions.forEach((subscription) =>
            subscription.remove()
          );
          controller.subscriptions = [];
          if (live === controller) {
            live = null;
          }
        } else {
          controller.status = 'ready';
        }
      }
    },
    retrievePaymentOptionSelection: async () => {
      if (controller.destroyed) {
        return failed(new FailedError(DESTROYED));
      }
      try {
        return sheetResult(
          await nativeSdk().retrieveCustomerSheetPaymentOptionSelection()
        );
      } catch (error) {
        return failed(error);
      }
    },
    destroy: async () => {
      if (controller.destroyed) {
        return;
      }
      if (controller.status === 'presenting') {
        controller.destroyed = true;
        controller.status = 'destroyed';
        return;
      }
      markDestroyed(controller);
    },
  };
  live = controller;
  return controller;
}

export type {
  ClientSecretProvider,
  CreateCustomerSheetOptions,
  CustomerAdapter,
  CustomerPaymentOption,
  CustomerSessionClientSecret,
  CustomerSheetControllerStatus,
  CustomerSheetIntentConfiguration,
  CustomerSheetResult,
  PresentCustomerSheetOptions,
} from './types/customerSheet';
