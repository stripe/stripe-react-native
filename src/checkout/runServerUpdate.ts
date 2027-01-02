import { addPaymentsListener } from '../events';
import NativeStripePayments from '../nativeStripePayments';
import { createCheckoutBridgeId } from './CheckoutControllerEventEmitter';

/** Runs the merchant callback when native is ready to update this session. */
export async function runServerUpdate(
  controllerId: string,
  serverUpdate: () => Promise<void>
): Promise<void> {
  const operationId = createCheckoutBridgeId();
  let active = true;
  let requested = false;
  // Whether the merchant's callback failed, which then fails the native operation.
  let serverUpdateFailed = false;
  let rejectCompletion!: (error: unknown) => void;
  const completionFailure = new Promise<never>((_, reject) => {
    rejectCompletion = reject;
  });
  const complete = async (error: string | null) => {
    if (active) {
      await NativeStripePayments.completeCheckoutServerUpdate(
        controllerId,
        operationId,
        error
      );
    }
  };
  const subscription = addPaymentsListener(
    'checkoutServerUpdateRequested',
    (event) => {
      if (
        !active ||
        event.controllerId !== controllerId ||
        event.operationId !== operationId ||
        requested
      ) {
        return;
      }
      requested = true;
      Promise.resolve()
        .then(serverUpdate)
        .then(
          () => complete(null),
          (error: unknown) => {
            serverUpdateFailed = true;
            return complete(
              error instanceof Error ? error.message : String(error)
            );
          }
        )
        .catch(rejectCompletion);
    }
  );
  try {
    await Promise.race([
      NativeStripePayments.runCheckoutServerUpdate(controllerId, operationId),
      completionFailure,
    ]);
  } catch (error) {
    if (serverUpdateFailed) {
      // Native Checkout reports the merchant's failure with a generic customer-facing message.
      // Merchants can't provide a localized message for their own errors, so omit it and let them
      // choose what to display.
      const userInfo = (
        error as { userInfo?: Record<string, unknown> | null } | null
      )?.userInfo;
      if (userInfo) {
        delete userInfo.localizedMessage;
      }
    }
    throw error;
  } finally {
    active = false;
    subscription.remove();
  }
}
