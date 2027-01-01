import { useStripeClient } from '@stripe/react-native-core';
import {
  createPaymentSheet,
  type PaymentSheetController,
} from '@stripe/react-native-payments';
import { PaymentSheet } from '@stripe/stripe-react-native';
import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';

function PaymentsPaymentSheetForm() {
  const client = useStripeClient();
  const [sheet, setSheet] = useState<PaymentSheetController | null>(null);
  const [resultText, setResultText] = useState('none');

  const load = async () => {
    if (!client) {
      return;
    }
    try {
      const next = await createPaymentSheet(client, {
        merchantDisplayName: 'Example Inc.',
        primaryButtonLabel: 'purchase!',
        returnURL: 'com.stripe.react.native://stripe-redirect',
        defaultBillingDetails: {
          name: 'Jane Doe',
          address: {
            country: 'US',
            postalCode: '94102',
          },
        },
        intent: {
          mode: {
            type: 'payment',
            amount: 5099,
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
                  message:
                    error ?? 'The server did not return a client secret.',
                },
              };
            }
            return { clientSecret };
          },
        },
      });
      setSheet(next);
      setResultText('loaded');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'The operation failed';
      setResultText(`load:failed`);
      Alert.alert('Failed', message);
    }
  };

  const present = async () => {
    if (!sheet) {
      setResultText('present:failed');
      return;
    }
    const result = await sheet.present();
    if (result.status === 'failed') {
      setResultText(`present:failed:${result.error.message}`);
      return;
    }
    setResultText(`present:${result.status}`);
  };

  const destroy = async () => {
    await sheet?.destroy();
    setResultText('destroyed');
  };

  return (
    <>
      <Text testID="payments_payment_sheet_result">{resultText}</Text>
      <Button variant="primary" title="Load" onPress={load} />
      <Button variant="primary" title="Present" onPress={present} />
      <Button variant="primary" title="Destroy" onPress={destroy} />
    </>
  );
}

export default function PaymentsPaymentSheetScreen() {
  return (
    <PaymentScreen>
      <PaymentsPaymentSheetForm />
    </PaymentScreen>
  );
}
