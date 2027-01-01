import { useStripeClient } from '@stripe/react-native-core';
import { useCustomerSheet } from '@stripe/react-native-payments';
import React, { useCallback, useState } from 'react';
import { Alert, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';

function PaymentsCustomerSheetForm() {
  const client = useStripeClient();
  const [resultText, setResultText] = useState('none');
  const getConfiguration = useCallback(async () => {
    const params = await backend.fetchCustomerSheetParams();
    if (!params.setupIntent || !params.ephemeralKeySecret || !params.customer) {
      throw new Error('The server did not return Customer Sheet secrets.');
    }
    return {
      setupIntentClientSecret: params.setupIntent,
      customerEphemeralKeySecret: params.ephemeralKeySecret,
      customerId: params.customer,
      returnURL: 'com.stripe.react.native://stripe-redirect',
      merchantDisplayName: 'React Native Test Merchant',
      headerTextForSelectionScreen: 'Welcome to customer sheet!',
      defaultBillingDetails: {
        name: 'Jane Doe',
        email: 'foo@bar.com',
        phone: '561-555-5555',
        address: {
          city: 'San Francisco',
          country: 'US',
          line1: '510 Townsend St.',
          line2: '123 Street',
          postalCode: '94102',
          state: 'California',
        },
      },
    };
  }, []);

  const { status, error, present, retrievePaymentOptionSelection, reload } =
    useCustomerSheet({
      client: client ?? undefined,
      getConfiguration,
    });

  const showResult = (label: string, result: { status: string }) => {
    setResultText(`${label}:${result.status}`);
  };

  return (
    <>
      <Text testID="payments_customer_sheet_status">{status}</Text>
      <Text testID="payments_customer_sheet_result">{resultText}</Text>
      {error ? <Text>{error.message}</Text> : null}
      <Button
        variant="primary"
        title="Edit payment methods"
        disabled={status !== 'ready'}
        onPress={async () => {
          const result = await present();
          showResult('present', result);
          if (result.status === 'failed') {
            Alert.alert(result.error.code, result.error.message);
          }
        }}
      />
      <Button
        variant="primary"
        title="Retrieve selection"
        disabled={status !== 'ready'}
        onPress={async () => {
          const result = await retrievePaymentOptionSelection();
          showResult('retrieve', result);
        }}
      />
      <Button
        variant="primary"
        title="Reload"
        onPress={async () => {
          try {
            await reload();
            setResultText('reloaded');
          } catch (caught) {
            const message =
              caught instanceof Error ? caught.message : 'Reload failed';
            Alert.alert('Failed', message);
          }
        }}
      />
    </>
  );
}

export default function PaymentsCustomerSheetScreen() {
  return (
    <PaymentScreen>
      <PaymentsCustomerSheetForm />
    </PaymentScreen>
  );
}
