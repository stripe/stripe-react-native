import { useLinkController } from '@stripe/react-native-payments';
import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';

const BASE_URL =
  'https://link-mobile-sdk-demo-backends.vercelapp.stripe.dev/link-controller-preview-demo';

async function createSetupIntent(): Promise<string> {
  const customerRes = await fetch(`${BASE_URL}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'jenny@example.com' }),
  });
  if (!customerRes.ok) {
    throw new Error(`POST /customers failed: ${customerRes.status}`);
  }
  const { customerId } = await customerRes.json();
  const setupRes = await fetch(`${BASE_URL}/setup-intents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerId }),
  });
  if (!setupRes.ok) {
    throw new Error(`POST /setup-intents failed: ${setupRes.status}`);
  }
  const { clientSecret } = await setupRes.json();
  return clientSecret;
}

function PaymentsLinkControllerForm() {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const getConfiguration = useCallback(
    async () => ({
      merchantDisplayName: 'Example, Inc.',
      email: 'jenny@example.com',
    }),
    []
  );
  const { status, error, present, confirmSetupIntent } = useLinkController({
    getConfiguration,
  });

  return (
    <View>
      <Text>Status: {status}</Text>
      {error ? <Text>{error.message}</Text> : null}
      <Button
        variant="primary"
        title="Present Link"
        disabled={status !== 'ready'}
        onPress={async () => {
          const result = await present();
          if (result.status === 'canceled') {
            setStatusMessage('Canceled.');
            return;
          }
          if (result.status === 'failed') {
            setStatusMessage(result.error.message);
            return;
          }
          setStatusMessage(`Payment method: ${result.paymentMethod.id}`);
        }}
      />
      <Button
        variant="primary"
        title="Confirm SetupIntent"
        disabled={status !== 'ready'}
        onPress={async () => {
          try {
            const clientSecret = await createSetupIntent();
            const result = await confirmSetupIntent(clientSecret);
            if (result.status === 'canceled') {
              setStatusMessage('Canceled.');
              return;
            }
            if (result.status === 'failed') {
              setStatusMessage(result.error.message);
              return;
            }
            setStatusMessage('SetupIntent confirmed.');
          } catch (e: unknown) {
            setStatusMessage(e instanceof Error ? e.message : String(e));
          }
        }}
      />
      {statusMessage ? <Text>{statusMessage}</Text> : null}
    </View>
  );
}

export default function PaymentsLinkControllerScreen() {
  return (
    <PaymentScreen>
      <PaymentsLinkControllerForm />
    </PaymentScreen>
  );
}
