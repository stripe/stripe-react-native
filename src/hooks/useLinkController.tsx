import { useState, useCallback } from 'react';
import { useLegacyHookClientGuard } from '../legacyClientGuard';
import {
  initLinkController,
  presentLinkController,
  confirmLinkControllerSetupIntent,
} from '../functions';
import type { LinkController } from '../types';

/**
 * `useLinkController` hook.
 *
 * Provides `initLinkController` and `presentLinkController` methods with a shared
 * `loading` state. Call `initLinkController` once when your checkout screen loads,
 * then `presentLinkController` when the customer taps your Link button.
 *
 * @PrivatePreview This API is in private preview and may change without notice.
 */
export function useLinkController() {
  const [loading, setLoading] = useState(false);
  const { guard, check } = useLegacyHookClientGuard();

  const init = useCallback(
    async (
      params: LinkController.Configuration
    ): Promise<LinkController.InitResult> => {
      const mismatch = check();
      if (mismatch) {
        return { error: mismatch } as LinkController.InitResult;
      }
      setLoading(true);
      const result = await guard(() => initLinkController(params));
      setLoading(false);
      return result;
    },
    [check, guard]
  );

  const present =
    useCallback(async (): Promise<LinkController.PresentResult> => {
      const mismatch = check();
      if (mismatch) {
        return { error: mismatch } as LinkController.PresentResult;
      }
      setLoading(true);
      const result = await guard(() => presentLinkController());
      setLoading(false);
      return result;
    }, [check, guard]);

  const confirmSetupIntent = useCallback(
    async (
      clientSecret: string
    ): Promise<LinkController.ConfirmSetupIntentResult> => {
      const mismatch = check();
      if (mismatch) {
        return { error: mismatch } as LinkController.ConfirmSetupIntentResult;
      }
      setLoading(true);
      const result = await guard(() =>
        confirmLinkControllerSetupIntent(clientSecret)
      );
      setLoading(false);
      return result;
    },
    [check, guard]
  );

  return {
    /** Whether an operation is currently in progress. */
    loading,
    /**
     * Initializes the LinkController with the provided configuration.
     * Must be called before `presentLinkController`.
     *
     * @PrivatePreview
     */
    initLinkController: init,
    /**
     * Presents the Link flow. Must be called after `initLinkController`.
     *
     * @PrivatePreview
     */
    presentLinkController: present,
    /**
     * Confirms a SetupIntent using the payment method from the most recent
     * `presentLinkController` call. Must be called after a successful presentation.
     *
     * @PrivatePreview
     */
    confirmLinkControllerSetupIntent: confirmSetupIntent,
  };
}
