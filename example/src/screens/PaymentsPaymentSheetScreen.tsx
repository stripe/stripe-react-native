import { useStripeClient } from '@stripe/react-native-core';
import {
  createPaymentSheet,
  useFlowController,
  type PaymentSheetController,
} from '@stripe/react-native-payments';
import { PaymentSheet } from '@stripe/stripe-react-native';
import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';

const intentOptions = {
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
      type: 'payment' as const,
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
            code: 'Failed' as const,
            message: error ?? 'The server did not return a client secret.',
          },
        };
      }
      return { clientSecret };
    },
  },
};

function PaymentsPaymentSheetForm() {
  const client = useStripeClient();
  const [sheet, setSheet] = useState<PaymentSheetController | null>(null);
  const [resultText, setResultText] = useState('none');

  const load = async () => {
    if (!client) {
      return;
    }
    try {
      const next = await createPaymentSheet(client, intentOptions);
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

function PaymentsFlowControllerForm() {
  const flow = useFlowController({
    getConfiguration: async () => intentOptions,
  });
  const [resultText, setResultText] = useState<string>(flow.status);

  const present = async () => {
    const result = await flow.present();
    if (result.status === 'failed') {
      setResultText(`flow:present:failed:${result.error.message}`);
      return;
    }
    setResultText(`flow:present:${result.status}`);
  };

  const confirm = async () => {
    const result = await flow.confirm();
    if (result.status === 'failed') {
      setResultText(`flow:confirm:failed:${result.error.message}`);
      return;
    }
    setResultText(`flow:confirm:${result.status}`);
  };

  return (
    <>
      <Text testID="payments_flow_controller_status">{flow.status}</Text>
      <Text testID="payments_flow_controller_result">{resultText}</Text>
      <Text testID="payments_flow_controller_option">
        {flow.paymentOption?.label ?? 'none'}
      </Text>
      <Button
        variant="primary"
        title="Choose payment method"
        onPress={present}
      />
      <Button variant="primary" title="Confirm" onPress={confirm} />
      <Button
        variant="primary"
        title="Reload"
        onPress={() => {
          flow.reload().catch(() => undefined);
        }}
      />
    </>
  );
}

export default function PaymentsPaymentSheetScreen() {
  return (
    <PaymentScreen>
      <PaymentsPaymentSheetForm />
      <PaymentsFlowControllerForm />
    </PaymentScreen>
  );
}
