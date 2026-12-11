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
const MISSING_CLIENT = 'createCustomerSheet requires a StripeClient.';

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
  customerAdapterCallbackFailed(
    callback: string,
    message: string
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

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}

function settleAdapter<T>(
  read: () => Promise<T>,
  succeed: (value: T) => Promise<void>,
  fail: (message: string) => Promise<void>,
  isDestroyed: () => boolean
): void {
  void (async () => {
    let value: T;
    try {
      value = await read();
    } catch (caught) {
      if (isDestroyed()) {
        return;
      }
      try {
        await fail(errorText(caught));
      } catch {
        return;
      }
      return;
    }
    if (isDestroyed()) {
      return;
    }
    try {
      await succeed(value);
    } catch {
      return;
    }
  })();
}

function bindListeners(
  sdk: NativeSdk,
  options: CreateCustomerSheetOptions,
  isDestroyed: () => boolean
): EmitterSubscription[] {
  const emitter = sheetEmitter();
  const subscriptions: EmitterSubscription[] = [];
  const adapter: CustomerAdapter | undefined =
    'customerAdapter' in options ? options.customerAdapter : undefined;
  if (adapter?.fetchPaymentMethods) {
    const fetchPaymentMethods = adapter.fetchPaymentMethods;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.fetchPaymentMethods, () => {
        settleAdapter(
          () => fetchPaymentMethods(),
          (paymentMethods) =>
            sdk.customerAdapterFetchPaymentMethodsCallback(paymentMethods),
          (message) =>
            sdk.customerAdapterCallbackFailed('fetchPaymentMethods', message),
          isDestroyed
        );
      })
    );
  }
  if (adapter?.attachPaymentMethod) {
    const attachPaymentMethod = adapter.attachPaymentMethod;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.attachPaymentMethod, (payload) => {
        settleAdapter(
          () => attachPaymentMethod(String(payload.paymentMethodId)),
          (paymentMethod) =>
            sdk.customerAdapterAttachPaymentMethodCallback(paymentMethod),
          (message) =>
            sdk.customerAdapterCallbackFailed('attachPaymentMethod', message),
          isDestroyed
        );
      })
    );
  }
  if (adapter?.detachPaymentMethod) {
    const detachPaymentMethod = adapter.detachPaymentMethod;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.detachPaymentMethod, (payload) => {
        settleAdapter(
          () => detachPaymentMethod(String(payload.paymentMethodId)),
          (paymentMethod) =>
            sdk.customerAdapterDetachPaymentMethodCallback(paymentMethod),
          (message) =>
            sdk.customerAdapterCallbackFailed('detachPaymentMethod', message),
          isDestroyed
        );
      })
    );
  }
  if (adapter?.setSelectedPaymentOption) {
    const setSelectedPaymentOption = adapter.setSelectedPaymentOption;
    subscriptions.push(
      emitter.addListener(
        ADAPTER_EVENTS.setSelectedPaymentOption,
        (payload) => {
          settleAdapter(
            async () => {
              const paymentOption =
                payload.paymentOption == null
                  ? null
                  : String(payload.paymentOption);
              await setSelectedPaymentOption(paymentOption);
            },
            () => sdk.customerAdapterSetSelectedPaymentOptionCallback(),
            (message) =>
              sdk.customerAdapterCallbackFailed(
                'setSelectedPaymentOption',
                message
              ),
            isDestroyed
          );
        }
      )
    );
  }
  if (adapter?.fetchSelectedPaymentOption) {
    const fetchSelectedPaymentOption = adapter.fetchSelectedPaymentOption;
    subscriptions.push(
      emitter.addListener(ADAPTER_EVENTS.fetchSelectedPaymentOption, () => {
        settleAdapter(
          () => fetchSelectedPaymentOption(),
          (paymentOption) =>
            sdk.customerAdapterFetchSelectedPaymentOptionCallback(
              paymentOption
            ),
          (message) =>
            sdk.customerAdapterCallbackFailed(
              'fetchSelectedPaymentOption',
              message
            ),
          isDestroyed
        );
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
          settleAdapter(
            () => setupIntentClientSecretForCustomerAttach(),
            (clientSecret) =>
              sdk.customerAdapterSetupIntentClientSecretForCustomerAttachCallback(
                clientSecret
              ),
            (message) =>
              sdk.customerAdapterCallbackFailed(
                'setupIntentClientSecretForCustomerAttach',
                message
              ),
            isDestroyed
          );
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
          settleAdapter(
            () => provider.provideSetupIntentClientSecret(),
            (clientSecret) =>
              sdk.clientSecretProviderSetupIntentClientSecretCallback(
                clientSecret
              ),
            (message) =>
              sdk.customerAdapterCallbackFailed(
                'setupIntentClientSecret',
                message
              ),
            isDestroyed
          );
        }
      )
    );
    subscriptions.push(
      emitter.addListener(
        'onCustomerSessionProviderCustomerSessionClientSecret',
        (payload) => {
          void (async () => {
            if (isDestroyed()) {
              return;
            }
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
              if (isDestroyed()) {
                return;
              }
              response = {
                requestId,
                customerId: secret.customerId,
                clientSecret: secret.clientSecret,
              };
            } catch (caught) {
              if (isDestroyed()) {
                return;
              }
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

let live: CustomerSheetController | null = null;

function createController(
  options: CreateCustomerSheetOptions
): CustomerSheetController {
  if (live) {
    void live.destroy();
  }
  let status: CustomerSheetLifecycle = 'ready';
  const destroyed = { current: false };
  let subscriptions = bindListeners(
    nativeSdk(),
    options,
    () => destroyed.current
  );

  function clearListeners(): void {
    subscriptions.forEach((subscription) => subscription.remove());
    subscriptions = [];
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  const controller: CustomerSheetController = {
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
      destroyed.current = true;
      status = 'destroyed';
      clearListeners();
      if (live === controller) {
        live = null;
      }
    },
  };
  live = controller;
  return controller;
}

export async function createCustomerSheet(
  client: StripeClient,
  options: CreateCustomerSheetOptions
): Promise<CustomerSheetController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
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
