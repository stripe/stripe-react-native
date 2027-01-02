import type { IntentConfiguration } from '../types/paymentSheet';

/** Native intent map: `onConfirm` stays in JavaScript, and `confirmWith` becomes a handler flag. */
export function nativeIntentConfiguration(
  intent: IntentConfiguration
): Record<string, unknown> {
  const { confirmWith, ...intentRest } = intent;
  const intentConfiguration: Record<string, unknown> = { ...intentRest };
  delete intentConfiguration.onConfirm;
  if (confirmWith === 'confirmationToken') {
    intentConfiguration.confirmationTokenConfirmHandler = true;
  } else {
    intentConfiguration.confirmHandler = true;
  }
  return intentConfiguration;
}
