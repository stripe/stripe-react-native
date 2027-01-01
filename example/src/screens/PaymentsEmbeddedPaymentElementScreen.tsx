import { useStripeClient } from '@stripe/react-native-core';
import {
  EmbeddedPaymentElementView,
  useEmbeddedPaymentElement,
} from '@stripe/react-native-payments';
import { PaymentSheet } from '@stripe/stripe-react-native';
import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';

function PaymentsEmbeddedForm({ amount }: { amount: number }) {
  const client = useStripeClient();
  const [resultText, setResultText] = useState('none');
  const element = useEmbeddedPaymentElement({
    client: client ?? undefined,
    getConfiguration: async () => ({
      merchantDisplayName: 'Example Inc.',
      returnURL: 'com.stripe.react.native://stripe-redirect',
      defaultBillingDetails: {
        name: 'Jane Doe',
        address: { country: 'US', postalCode: '94102' },
      },
      intent: {
        mode: {
          type: 'payment',
          amount,
          currencyCode: 'USD',
          captureMethod: PaymentSheet.CaptureMethod.Automatic,
        },
        onConfirm: async () => {
          const { clientSecret, error } =
            await backend.createPaymentIntentForPaymentSheet({});
          if (error || !clientSecret) {
            return {
              error: {
                code: 'Failed',
                message: error ?? 'The server did not return a client secret.',
              },
            };
          }
          return { clientSecret };
        },
      },
    }),
  });

  const pay = async () => {
    const result = await element.confirm();
    if (result.status === 'failed') {
      setResultText(`pay:failed:${result.error.message}`);
      return;
    }
    setResultText(`pay:${result.status}`);
  };

  const changeAmount = async () => {
    const result = await element.update({
      mode: {
        type: 'payment',
        amount: 6099,
        currencyCode: 'USD',
        captureMethod: PaymentSheet.CaptureMethod.Automatic,
      },
    });
    setResultText(`update:${result}`);
  };

  return (
    <>
      <Text testID="payments_embedded_result">{resultText}</Text>
      <Text testID="payments_embedded_status">{element.status}</Text>
      {element.error ? <Text>{element.error.message}</Text> : null}
      <EmbeddedPaymentElementView element={element} />
      <Button variant="primary" title="Pay" onPress={pay} />
      <Button variant="primary" title="Change amount" onPress={changeAmount} />
      <Button
        variant="primary"
        title="Reload"
        onPress={() => {
          element.reload().catch((error) => {
            Alert.alert('Reload failed', String(error));
          });
        }}
      />
    </>
  );
}

export default function PaymentsEmbeddedPaymentElementScreen() {
  const [amount] = useState(5099);
  const [second, setSecond] = useState(false);
  return (
    <PaymentScreen>
      <PaymentsEmbeddedForm
        key={second ? 'second' : 'first'}
        amount={second ? 1234 : amount}
      />
      <Button
        variant="primary"
        title="Open second"
        onPress={() => setSecond(true)}
      />
      <Button
        variant="primary"
        title="Back to first"
        onPress={() => setSecond(false)}
      />
    </PaymentScreen>
  );
}
