import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
  type EmitterSubscription,
} from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type {
  ClientSecretProvider,
  CreateCustomerSheetOptions,
  CustomerAdapter,
  CustomerSheetController,
  CustomerSheetLifecycle,
  CustomerSheetResult,
  PresentCustomerSheetOptions,
} from './types/customerSheet';
import type { Result as PaymentMethodResult } from './types/paymentMethod';
import type { PaymentOptionDisplayData } from './types/paymentSheet';

const DESTROYED = 'This Customer Sheet has been destroyed.';

type NativeSdk = {
  initCustomerSheet(
    params: Record<string, unknown>,
    customerAdapterOverrides: Record<string, boolean>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  presentCustomerSheet(options: Record<string, unknown>): Promise<unknown>;
  retrieveCustomerSheetPaymentOptionSelection(): Promise<unknown>;
  customerAdapterFetchPaymentMethodsCallback(
    paymentMethods: Array<Record<string, unknown>>
  ): Promise<void>;
  customerAdapterAttachPaymentMethodCallback(
    paymentMethod: Record<string, unknown>
  ): Promise<void>;
  customerAdapterDetachPaymentMethodCallback(
    paymentMethod: Record<string, unknown>
  ): Promise<void>;
  customerAdapterSetSelectedPaymentOptionCallback(): Promise<void>;
  customerAdapterFetchSelectedPaymentOptionCallback(
    paymentOption: string | null
  ): Promise<void>;
  customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
    clientSecret: string
  ): Promise<void>;
  clientSecretProviderSetupIntentClientSecretCallback(
    setupIntentClientSecret: string
  ): Promise<void>;
  clientSecretProviderCustomerSessionClientSecretCallback(response: {
    requestId: string;
    customerId?: string;
    clientSecret?: string;
    error?: string;
  }): Promise<void>;
};

const ADAPTER_EVENTS = {
  fetchPaymentMethods: 'onCustomerAdapterFetchPaymentMethodsCallback',
  attachPaymentMethod: 'onCustomerAdapterAttachPaymentMethodCallback',
  detachPaymentMethod: 'onCustomerAdapterDetachPaymentMethodCallback',
  setSelectedPaymentOption: 'onCustomerAdapterSetSelectedPaymentOptionCallback',
  fetchSelectedPaymentOption:
    'onCustomerAdapterFetchSelectedPaymentOptionCallback',
  setupIntentClientSecretForCustomerAttach:
    'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback',
} as const;

let iosSheetEmitter: InstanceType<typeof NativeEventEmitter> | null = null;

function sheetEmitter(): {
  addListener(
    event: string,
    handler: (payload: Record<string, unknown>) => void
  ): EmitterSubscription;
} {
  if (Platform.OS === 'ios') {
    if (iosSheetEmitter == null) {
      iosSheetEmitter = new NativeEventEmitter(
        TurboModuleRegistry.getEnforcing('StripePayments') as never
      );
    }
    return iosSheetEmitter as unknown as ReturnType<typeof sheetEmitter>;
  }
  return DeviceEventEmitter;
}

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function hasError(result: unknown): boolean {
  return (
    result != null &&
    typeof result === 'object' &&
    'error' in result &&
    (result as { error?: unknown }).error != null
  );
}

function toCustomerSheetResult(result: unknown): CustomerSheetResult {
  if (hasError(result)) {
    const error = stripeErrorFromNative(result);
    if (error.code === 'Canceled') {
      return { status: 'canceled' };
    }
    return { status: 'failed', error };
  }
  if (result != null && typeof result === 'object') {
    const record = result as {
      paymentOption?: PaymentOptionDisplayData;
      paymentMethod?: PaymentMethodResult;
    };
    if (record.paymentOption) {
      if (record.paymentMethod) {
        return {
          status: 'selected',
          paymentOption: record.paymentOption,
          paymentMethod: record.paymentMethod,
        };
      }
      return { status: 'selected', paymentOption: record.paymentOption };
    }
  }
  return { status: 'canceled' };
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
  adapter: CustomerAdapter | undefined
): Record<string, boolean> {
  if (adapter == null) {
    return {};
  }
  return {
    fetchPaymentMethods: typeof adapter.fetchPaymentMethods === 'function',
    attachPaymentMethod: typeof adapter.attachPaymentMethod === 'function',
    detachPaymentMethod: typeof adapter.detachPaymentMethod === 'function',
    setSelectedPaymentOption:
      typeof adapter.setSelectedPaymentOption === 'function',
    fetchSelectedPaymentOption:
      typeof adapter.fetchSelectedPaymentOption === 'function',
    setupIntentClientSecretForCustomerAttach:
      typeof adapter.setupIntentClientSecretForCustomerAttach === 'function',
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

function bindListeners(
  sdk: NativeSdk,
  options: CreateCustomerSheetOptions
): EmitterSubscription[] {
  const emitter = sheetEmitter();
  const subscriptions: EmitterSubscription[] = [];
  const adapter: CustomerAdapter | undefined =
    'customerAdapter' in options ? options.customerAdapter : undefined;
  if (adapter?.fetchPaymentMethods) {
    const fetchPaymentMethods = adapter.fetchPaymentMethods;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.fetchPaymentMethods, () => {
        void (async () => {
          const paymentMethods = await fetchPaymentMethods();
          await sdk.customerAdapterFetchPaymentMethodsCallback(paymentMethods);
        })();
      })
    );
  }
  if (adapter?.attachPaymentMethod) {
    const attachPaymentMethod = adapter.attachPaymentMethod;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.attachPaymentMethod, (payload) => {
        void (async () => {
          const paymentMethod = await attachPaymentMethod(
            String(payload.paymentMethodId)
          );
          await sdk.customerAdapterAttachPaymentMethodCallback(paymentMethod);
        })();
      })
    );
  }
  if (adapter?.detachPaymentMethod) {
    const detachPaymentMethod = adapter.detachPaymentMethod;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.detachPaymentMethod, (payload) => {
        void (async () => {
          const paymentMethod = await detachPaymentMethod(
            String(payload.paymentMethodId)
          );
          await sdk.customerAdapterDetachPaymentMethodCallback(paymentMethod);
        })();
      })
    );
  }
  if (adapter?.setSelectedPaymentOption) {
    const setSelectedPaymentOption = adapter.setSelectedPaymentOption;
    subscriptions.push(
      emitter.addListener(
        ADAPTER_EVENTS.setSelectedPaymentOption,
        (payload) => {
          void (async () => {
            const paymentOption =
              payload.paymentOption == null
                ? null
                : String(payload.paymentOption);
            await setSelectedPaymentOption(paymentOption);
            await sdk.customerAdapterSetSelectedPaymentOptionCallback();
          })();
        }
      )
    );
  }
  if (adapter?.fetchSelectedPaymentOption) {
    const fetchSelectedPaymentOption = adapter.fetchSelectedPaymentOption;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.fetchSelectedPaymentOption, () => {
        void (async () => {
          const paymentOption = await fetchSelectedPaymentOption();
          await sdk.customerAdapterFetchSelectedPaymentOptionCallback(
            paymentOption
          );
        })();
      })
    );
  }
  if (adapter?.setupIntentClientSecretForCustomerAttach) {
    const setupIntentClientSecretForCustomerAttach =
      adapter.setupIntentClientSecretForCustomerAttach;
    subscriptions.push(
      emitter.addListener(
        ADAPTER_EVENTS.setupIntentClientSecretForCustomerAttach,
        () => {
          void (async () => {
            const clientSecret =
              await setupIntentClientSecretForCustomerAttach();
            await sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
              clientSecret
            );
          })();
        }
      )
    );
  }

  const provider: ClientSecretProvider | undefined =
    'clientSecretProvider' in options
      ? options.clientSecretProvider
      : undefined;
  if (provider) {
    subscriptions.push(
      emitter.addListener(
        'onCustomerSessionProviderSetupIntentClientSecret',
        () => {
          void (async () => {
            const clientSecret =
              await provider.provideSetupIntentClientSecret();
            await sdk.clientSecretProviderSetupIntentClientSecretCallback(
              clientSecret
            );
          })();
        }
      )
    );
    subscriptions.push(
      emitter.addListener(
        'onCustomerSessionProviderCustomerSessionClientSecret',
        (payload) => {
          void (async () => {
            const requestId = String(payload.requestId);
            let response: {
              requestId: string;
              customerId?: string;
              clientSecret?: string;
              error?: string;
            };
            try {
              const secret =
                await provider.provideCustomerSessionClientSecret();
              response = {
                requestId,
                customerId: secret.customerId,
                clientSecret: secret.clientSecret,
              };
            } catch (caught) {
              response = {
                requestId,
                error:
                  caught instanceof Error ? caught.message : String(caught),
              };
            }
            await sdk.clientSecretProviderCustomerSessionClientSecretCallback(
              response
            );
          })();
        }
      )
    );
  }
  return subscriptions;
}

async function callNative<T>(call: (sdk: NativeSdk) => Promise<T>): Promise<T> {
  try {
    return await call(nativeSdk());
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function createController(
  options: CreateCustomerSheetOptions
): CustomerSheetController {
  let status: CustomerSheetLifecycle = 'ready';
  let subscriptions = bindListeners(nativeSdk(), options);

  function clearListeners(): void {
    subscriptions.forEach((subscription) => subscription.remove());
    subscriptions = [];
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  return {
    get status() {
      return status;
    },
    present: async (presentOptions?) => {
      requireLive();
      status = 'presenting';
      try {
        const result = await callNative((sdk) =>
          sdk.presentCustomerSheet(presentParams(presentOptions))
        );
        return toCustomerSheetResult(result);
      } finally {
        if (status === 'presenting') {
          status = 'ready';
        }
      }
    },
    retrievePaymentOptionSelection: async () => {
      requireLive();
      const result = await callNative((sdk) =>
        sdk.retrieveCustomerSheetPaymentOptionSelection()
      );
      return toCustomerSheetResult(result);
    },
    destroy: async () => {
      if (status === 'destroyed') {
        return;
      }
      status = 'destroyed';
      clearListeners();
    },
  };
}

export async function createCustomerSheet(
  client: StripeClient,
  options: CreateCustomerSheetOptions
): Promise<CustomerSheetController> {
  const result = await callNative((sdk) =>
    sdk.initCustomerSheet(
      nativeInitParams(options),
      adapterOverrides(
        'customerAdapter' in options ? options.customerAdapter : undefined
      ),
      resolveClientArgs(client)
    )
  );
  if (hasError(result)) {
    throw stripeErrorFromNative(result);
  }
  return createController(options);
}
