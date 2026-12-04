import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
  type StripeError,
  type StripeWebUnsupportedError,
} from '@stripe/react-native-core';
import type {
  LinkConfirmResult,
  LinkController,
  LinkControllerConfiguration,
  LinkPaymentMethodPreview,
  LinkPresentResult,
} from './types';
import type { Result as PaymentMethodResult } from '../types/paymentMethod';

const DESTROYED = 'This Link controller was destroyed.';
const MISSING_MERCHANT = 'merchantDisplayName is required.';

type NativeSdk = {
  initLinkController(
    params: LinkControllerConfiguration,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  presentLinkController(): Promise<unknown>;
  confirmLinkControllerSetupIntent(params: {
    clientSecret: string;
  }): Promise<unknown>;
};

type LiveController = LinkController & { destroyed: boolean };

let live: LiveController | null = null;

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

type LinkFailure = StripeError | StripeWebUnsupportedError;

function failureStatus(
  result: unknown
): { status: 'canceled' } | { status: 'failed'; error: LinkFailure } | null {
  if (!isRecord(result) || result.error == null) {
    return null;
  }
  const error = stripeErrorFromNative(result);
  if (error.code === 'Canceled') {
    return { status: 'canceled' };
  }
  return { status: 'failed', error };
}

function presentResult(result: unknown): LinkPresentResult {
  const failure = failureStatus(result);
  if (failure) {
    return failure;
  }
  if (isRecord(result) && isRecord(result.paymentMethod)) {
    const completed: LinkPresentResult = {
      status: 'completed',
      paymentMethod: result.paymentMethod as unknown as PaymentMethodResult,
    };
    if (isRecord(result.paymentMethodPreview)) {
      return {
        ...completed,
        paymentMethodPreview:
          result.paymentMethodPreview as LinkPaymentMethodPreview,
      };
    }
    return completed;
  }
  return { status: 'failed', error: stripeErrorFromNative(result) };
}

function confirmResult(result: unknown): LinkConfirmResult {
  const failure = failureStatus(result);
  if (failure) {
    return failure;
  }
  if (isRecord(result)) {
    return { status: 'completed' };
  }
  return { status: 'failed', error: stripeErrorFromNative(result) };
}

function failed(error: unknown): { status: 'failed'; error: LinkFailure } {
  return { status: 'failed', error: stripeErrorFromNative(error) };
}

function markDestroyed(controller: LiveController): void {
  controller.destroyed = true;
  if (live === controller) {
    live = null;
  }
}

function createHandle(): LiveController {
  const controller: LiveController = {
    destroyed: false,
    present: async () => {
      if (controller.destroyed) {
        return failed(new FailedError(DESTROYED));
      }
      try {
        return presentResult(await nativeSdk().presentLinkController());
      } catch (error) {
        return failed(error);
      }
    },
    confirmSetupIntent: async (clientSecret) => {
      if (controller.destroyed) {
        return failed(new FailedError(DESTROYED));
      }
      try {
        return confirmResult(
          await nativeSdk().confirmLinkControllerSetupIntent({ clientSecret })
        );
      } catch (error) {
        return failed(error);
      }
    },
    destroy: async () => {
      markDestroyed(controller);
    },
  };
  return controller;
}

/** Preview. May be removed. */
export async function createLinkController(
  client: StripeClient,
  configuration: LinkControllerConfiguration
): Promise<LinkController> {
  if (
    configuration.merchantDisplayName == null ||
    configuration.merchantDisplayName === ''
  ) {
    throw new FailedError(MISSING_MERCHANT);
  }
  if (live) {
    markDestroyed(live);
  }
  try {
    const result = await nativeSdk().initLinkController(
      configuration,
      resolveClientArgs(client)
    );
    if (!isRecord(result) || result.error != null) {
      throw stripeErrorFromNative(result);
    }
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  const controller = createHandle();
  live = controller;
  return controller;
}
