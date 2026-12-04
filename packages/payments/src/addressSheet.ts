import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type {
  AddressSheetController,
  AddressSheetLifecycle,
  AddressSheetResult,
  CollectAddressResult,
  CreateAddressSheetOptions,
  PresentAddressSheetOptions,
} from './types/addressSheet';

const DESTROYED = 'This Address Sheet has been destroyed.';

type NativeSdk = {
  presentAddressSheet(
    params: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  dismissAddressSheet(): Promise<void>;
};

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object';
}

function hasError(result: unknown): boolean {
  return isRecord(result) && result.error != null;
}

function toAddressSheetResult(result: unknown): AddressSheetResult {
  if (hasError(result)) {
    const error = stripeErrorFromNative(result);
    if (error.code === 'Canceled') {
      return { status: 'canceled' };
    }
    return { status: 'failed', error };
  }
  if (isRecord(result) && isRecord(result.result)) {
    return {
      status: 'completed',
      address: result.result as CollectAddressResult,
    };
  }
  return { status: 'canceled' };
}

function createParams(
  options: CreateAddressSheetOptions
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (options.appearance != null) {
    params.appearance = options.appearance;
  }
  if (options.defaultValues != null) {
    params.defaultValues = options.defaultValues;
  }
  if (options.additionalFields != null) {
    params.additionalFields = options.additionalFields;
  }
  if (options.allowedCountries != null) {
    params.allowedCountries = options.allowedCountries;
  }
  if (options.autocompleteCountries != null) {
    params.autocompleteCountries = options.autocompleteCountries;
  }
  if (options.primaryButtonTitle != null) {
    params.primaryButtonTitle = options.primaryButtonTitle;
  }
  if (options.sheetTitle != null) {
    params.sheetTitle = options.sheetTitle;
  }
  return params;
}

function presentParams(
  options: PresentAddressSheetOptions | undefined
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (options?.defaultValues != null) {
    params.defaultValues = options.defaultValues;
  }
  if (Platform.OS === 'ios' && options?.iosPresentationStyle != null) {
    params.presentationStyle = options.iosPresentationStyle;
  }
  if (Platform.OS === 'ios' && options?.iosAnimationStyle != null) {
    params.animationStyle = options.iosAnimationStyle;
  }
  return params;
}

function mergedPresentParams(
  createOptions: CreateAddressSheetOptions,
  presentOptions: PresentAddressSheetOptions | undefined
): Record<string, unknown> {
  return { ...createParams(createOptions), ...presentParams(presentOptions) };
}

async function callNative<T>(call: (sdk: NativeSdk) => Promise<T>): Promise<T> {
  try {
    return await call(nativeSdk());
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function createController(
  client: StripeClient,
  options: CreateAddressSheetOptions
): AddressSheetController {
  let status: AddressSheetLifecycle = 'ready';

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
          sdk.presentAddressSheet(
            mergedPresentParams(options, presentOptions),
            resolveClientArgs(client)
          )
        );
        return toAddressSheetResult(result);
      } finally {
        if (status === 'presenting') {
          status = 'ready';
        }
      }
    },
    destroy: async () => {
      if (status === 'destroyed') {
        return;
      }
      status = 'destroyed';
      await callNative((sdk) => sdk.dismissAddressSheet());
    },
  };
}

export async function createAddressSheet(
  client: StripeClient,
  options: CreateAddressSheetOptions
): Promise<AddressSheetController> {
  return createController(client, options);
}
