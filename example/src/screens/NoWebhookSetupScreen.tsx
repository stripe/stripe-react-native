import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { CardField, useStripe } from '@stripe/stripe-react-native';
import { createAndConfirmSetupIntent } from '../api/backend';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { BillingDetails, SetupIntent } from '@stripe/stripe-react-native';

export default function NoWebhookSetupScreen() {
  const [loading, setLoading] = useState(false);
  const { createPaymentMethod, retrieveSetupIntent, handleNextActionForSetup } =
    useStripe();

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
    const { paymentMethod, error } = await createPaymentMethod({
      paymentMethodType: 'Card',
      paymentMethodData: { billingDetails },
    });

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
      setLoading(false);
      return;
    }
    if (!paymentMethod) {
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
      const intent = await retrieveSetupIntent(clientSecret);
      const result =
        intent.setupIntent?.status === SetupIntent.Status.RequiresAction
          ? await handleNextActionForSetup(clientSecret, returnURL)
          : intent;

      if (result.error) {
        Alert.alert(`Error code: ${result.error.code}`, result.error.message);
      } else if (result.setupIntent.status === SetupIntent.Status.Succeeded) {
        Alert.alert('Success', 'The setup was confirmed successfully!');
      } else {
        Alert.alert('Setup status', result.setupIntent.status);
      }
    } catch (failure) {
      Alert.alert(
        'Error',
        failure instanceof Error ? failure.message : String(failure)
      );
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
    <PaymentScreen>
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
