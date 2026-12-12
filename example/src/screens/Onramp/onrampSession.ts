import {
  createOnramp,
  type CreateOnrampOptions,
  type OnrampSession,
} from '@stripe/react-native-onramp';
import type { StripeClient } from '@stripe/react-native-core';

let configured: { client: StripeClient; options: CreateOnrampOptions } | null =
  null;
let current: OnrampSession | null = null;

/** Creates the Onramp session the Onramp screens share. */
export async function configureOnrampSession(
  client: StripeClient,
  options: CreateOnrampOptions
): Promise<void> {
  configured = null;
  current = await createOnramp(client, options);
  configured = { client, options };
}

/** The shared session. `logOut` destroys it, so this creates it again. */
export async function onrampSession(): Promise<OnrampSession> {
  if (current?.status === 'ready') {
    return current;
  }
  if (configured == null) {
    throw new Error('Configure Onramp on the Home screen first.');
  }
  current = await createOnramp(configured.client, configured.options);
  return current;
}
