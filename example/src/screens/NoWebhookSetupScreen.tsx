import { useStripeClient } from '@stripe/react-native-core';
import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import {
  CardField,
  SetupIntent,
  retrieveSetupIntent,
  useCreatePaymentMethod,
  useHandleNextActionForSetup,
} from '@stripe/react-native-payments';
import { createAndConfirmSetupIntent } from '../api/backend';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function NoWebhookSetupScreenForm() {
  const [loading, setLoading] = useState(false);
  const client = useStripeClient();
  const { createPaymentMethod } = useCreatePaymentMethod();
  const { handleNextActionForSetup } = useHandleNextActionForSetup();

  const handleSetupPress = async () => {
    setLoading(true);
    // 1. Gather customer billing information (ex. email)
    const billingDetails: BillingDetails = {
      email: 'email@stripe.com',
      phone: '+48888000888',
      address: {
        city: 'Houston',
        country: 'US',
        line1: '1459  Circle Drive',
        line2: 'Texas',
        postalCode: '77063',
      },
    }; // mocked data for tests

    // 2. Create payment method
    let paymentMethod;
    try {
      paymentMethod = await createPaymentMethod({
        paymentMethodType: 'Card',
        paymentMethodData: { billingDetails },
      });
    } catch (error) {
      showError(error);
      setLoading(false);
      return;
    }

    try {
      // 3. Create and confirm the SetupIntent on the server.
      const returnURL = 'com.stripe.react.native://stripe-redirect';
      const clientSecret = await createAndConfirmSetupIntent(
        paymentMethod.id,
        returnURL
      );

      // 4. The backend returns only the client secret. Check the status before
      // asking the SDK to handle any required authentication.
      if (!client) {
        setLoading(false);
        return;
      }
      const intent = await retrieveSetupIntent(client, clientSecret);
      const result =
        intent.status === SetupIntent.Status.RequiresAction
          ? await handleNextActionForSetup(clientSecret, returnURL)
          : intent;

      if (result.status === SetupIntent.Status.Succeeded) {
        Alert.alert('Success', 'The setup was confirmed successfully!');
      } else {
        Alert.alert('Setup status', result.status);
      }
    } catch (failure) {
      showError(failure);
    } finally {
      setLoading(false);
    }
  };

  const cardStyle = {
    borderWidth: 4,
    borderColor: '#A020F0',
    borderRadius: 10,
    textColor: '#0000ff',
    placeholderColor: '#FFC0CB',
    textErrorColor: 'red',
    cursorColor: '#ffff00',
  };

  return (
    <>
      <CardField
        autofocus
        onCardChange={(cardDetails) => {
          console.log('cardDetails', cardDetails);
        }}
        onFocus={(focusedField) => {
          console.log('focusedField', focusedField);
        }}
        style={styles.cardField}
        postalCodeEnabled={false}
        cardStyle={cardStyle}
      />

      <Button
        variant="primary"
        onPress={handleSetupPress}
        title="Setup Payment Method"
        accessibilityLabel="Setup Payment Method"
        loading={loading}
      />
    </>
  );
}

export default function NoWebhookSetupScreen() {
  return (
    <PaymentScreen>
      <NoWebhookSetupScreenForm />
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  cardField: {
    width: '100%',
    height: 50,
    marginBottom: 20,
  },
});
