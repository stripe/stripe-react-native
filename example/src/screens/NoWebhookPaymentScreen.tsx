import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import {
  CardField,
  PaymentIntent,
  useCreatePaymentMethod,
  useHandleNextAction,
} from '@stripe/react-native-payments';
import { confirmOnServer, createPaymentIntent } from '../api/backend';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function NoWebhookPaymentScreenForm() {
  const [loading, setLoading] = useState(false);
  const { createPaymentMethod } = useCreatePaymentMethod();
  const { handleNextAction } = useHandleNextAction();

  const confirmIntent = async (clientSecret: string) => {
    // Call API to confirm intent
    const { status, error } = await confirmOnServer({ clientSecret });

    if (error) {
      // Error during confirming Intent
      Alert.alert('Error', error);
    } else if (status === 'succeeded') {
      Alert.alert('Success', 'The payment was confirmed successfully!');
    }
  };

  const handlePayPress = async () => {
    setLoading(true);
    try {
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
        return;
      }

      // 3. call API to create a PaymentIntent and confirm it on the server
      const { clientSecret, error: createError } = await createPaymentIntent({
        currency: 'usd', // mocked data
        items: ['id-1'],
        manualConfirmation: true,
      });
      const { status, error: confirmError } = createError
        ? { status: undefined, error: createError }
        : await confirmOnServer({
            clientSecret,
            paymentMethodId: paymentMethod.id,
            useStripeSdk: true,
          });
      const requiresAction = status === 'requires_action';

      if (confirmError) {
        // Error during creating or confirming Intent
        Alert.alert('Error', confirmError);
        return;
      }

      if (clientSecret && !requiresAction) {
        // Payment succedeed
        Alert.alert('Success', 'The payment was confirmed successfully!');
      }

      if (clientSecret && requiresAction) {
        // 4. if payment requires action calling handleNextAction
        try {
          const paymentIntent = await handleNextAction(
            clientSecret,
            'com.stripe.react.native://stripe-redirect'
          );

          if (
            paymentIntent.status === PaymentIntent.Status.RequiresConfirmation
          ) {
            // 5. Call API to confirm intent
            await confirmIntent(clientSecret);
          } else {
            // Payment succedeed
            Alert.alert('Success', 'The payment was confirmed successfully!');
          }
        } catch (nextActionError) {
          showError(nextActionError);
        }
      }
    } catch (error) {
      showError(error);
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
        onPress={handlePayPress}
        title="Pay"
        accessibilityLabel="Pay"
        loading={loading}
      />
    </>
  );
}

export default function NoWebhookPaymentScreen() {
  return (
    <PaymentScreen>
      <NoWebhookPaymentScreenForm />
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
