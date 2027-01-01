import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
  type StripeError,
  type StripeWebUnsupportedError,
} from '@stripe/react-native-core';
import type { LinkAppearance } from './types/linkAppearance';
import type { Result as PaymentMethodResult } from './types/paymentMethod';

type NativeLinkSdk = {
  initLinkController(
    params: LinkControllerConfiguration,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  presentLinkController(): Promise<unknown>;
  confirmLinkControllerSetupIntent(
    params: {
      clientSecret: string;
    },
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  destroyLinkController(): Promise<void>;
};

const DESTROYED = 'This Link controller was destroyed.';
const MISSING_MERCHANT = 'merchantDisplayName is required.';
const MISSING_CLIENT = 'A StripeClient is required.';

/**
 * Preview. Payment method types supported by the Link flow.
 *
 * @beta
 */
export type LinkPaymentMethodType = 'card' | 'bankAccount';

/**
 * Preview. Configuration for `createLinkController`.
 *
 * @beta
 */
export type LinkControllerConfiguration = {
  /** Your customer-facing business name, displayed in Link UI. */
  merchantDisplayName: string;
  /** The customer's email address used for Link consumer lookup. */
  email?: string;
  /** Customer phone number in E.164 format to prefill during signup. */
  phoneNumber?: string;
  /** Payment method types to support in the Link sheet. If omitted, all available types are shown. */
  supportedPaymentMethodTypes?: LinkPaymentMethodType[];
  /** Payment method type strings to use when creating the SetupIntent. If omitted, types are chosen automatically. */
  paymentMethodTypes?: string[];
  /** Whether to allow the user to log out. Defaults to true. */
  allowLogout?: boolean;
  /** Controls which billing fields are collected in the Link sheet. */
  billingDetailsCollectionConfiguration?: LinkBillingDetailsCollectionConfiguration;
  /** Customize the appearance of the Link UI. */
  appearance?: LinkAppearance;
};

/**
 * Preview. Billing fields collected in the Link sheet.
 *
 * @beta
 */
export type LinkBillingDetailsCollectionConfiguration = {
  name?: 'automatic' | 'never' | 'always';
  phone?: 'automatic' | 'never' | 'always';
  email?: 'automatic' | 'never' | 'always';
  address?: 'automatic' | 'never' | 'full';
  attachDefaultsToPaymentMethod?: boolean;
};

/**
 * Preview. A preview of the payment method the user selected in Link.
 * Intended for display in the host app's checkout UI after the flow completes.
 *
 * @beta
 */
export type LinkPaymentMethodPreview = {
  /**
   * Payment method icon as a data URI PNG string (e.g., "data:image/png;base64,...").
   * Suitable for rendering directly in a React Native `<Image source={{ uri: icon }}>` component.
   * Android may omit this when the icon cannot be encoded.
   */
  icon?: string;
  /** The Link label to render in your screen. */
  label: string;
  /** Details about the selected Link payment method. This will typically render the display name of the payment method followed by the last four digits, e.g. `Visa Credit •••• 4242`. */
  sublabel?: string;
};

type LinkFailure = StripeError | StripeWebUnsupportedError;

/**
 * Preview. Result of `LinkController.present()`.
 *
 * @beta
 */
export type LinkPresentResult =
  | {
      status: 'completed';
      paymentMethod: PaymentMethodResult;
      paymentMethodPreview?: LinkPaymentMethodPreview;
    }
  | { status: 'canceled' }
  | { status: 'failed'; error: LinkFailure };

/**
 * Preview. Result of `LinkController.confirmSetupIntent()`.
 *
 * @beta
 */
export type LinkConfirmResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: LinkFailure };

/**
 * Preview. Controller returned by `createLinkController`.
 *
 * @beta
 */
export type LinkController = {
  present(): Promise<LinkPresentResult>;
  confirmSetupIntent(clientSecret: string): Promise<LinkConfirmResult>;
  destroy(): Promise<void>;
};

type LiveController = LinkController & {
  destroyed: boolean;
  client: StripeClient;
};

let live: LiveController | null = null;

function nativeSdk(): NativeLinkSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeLinkSdk;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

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

function createHandle(client: StripeClient): LiveController {
  const controller: LiveController = {
    destroyed: false,
    client,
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
          await nativeSdk().confirmLinkControllerSetupIntent(
            { clientSecret },
            resolveClientArgs(controller.client)
          )
        );
      } catch (error) {
        return failed(error);
      }
    },
    destroy: async () => {
      const wasLive = live === controller;
      markDestroyed(controller);
      if (wasLive) {
        await nativeSdk().destroyLinkController();
      }
    },
  };
  return controller;
}

/**
 * Preview. Configures Link on the client passed in and returns a controller.
 * The call does not install that client. Throws if configuration fails. One
 * controller is live: creating another destroys the previous one, across
 * clients. `present` runs on the client the controller was made with.
 * `confirmSetupIntent` needs that same client to be the installed one, because
 * the native SDKs confirm with the installed client. A different client fails
 * with `stripeErrorCode: 'client_mismatch'`. Nothing installed fails with the
 * missing-init error. `destroy` releases the native controller when this
 * handle is still the live one, and answers an open present or confirm.
 * Destroying an old controller does not release a newer one. Use this API or
 * the root Link Controller functions, not both: they share one native
 * controller. Calls on a controller replaced by another `createLinkController`
 * call resolve `failed`. This API is in preview and may change without
 * notice. It has no effect unless the Stripe account is enrolled in the
 * preview.
 *
 * @param client Stripe client instance.
 * @param configuration Link Controller configuration.
 * @returns The live Link controller.
 * @throws {StripeError} If the client is missing or configuration fails.
 * @beta
 */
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
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  let result: unknown;
  try {
    result = await nativeSdk().initLinkController(
      configuration,
      resolveClientArgs(client)
    );
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  if (!isRecord(result) || result.error != null) {
    throw stripeErrorFromNative(result);
  }
  if (live) {
    markDestroyed(live);
  }
  const controller = createHandle(client);
  live = controller;
  return controller;
}
