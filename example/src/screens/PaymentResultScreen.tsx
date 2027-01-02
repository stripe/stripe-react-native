import { useStripeClient } from '@stripe/react-native-core';
import React from 'react';
import {
  PaymentIntent,
  retrievePaymentIntent,
} from '@stripe/react-native-payments';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../App';
import PaymentScreen from '../components/PaymentScreen';
import { showError } from '../showError';

type ScreenRouteProp = RouteProp<RootStackParamList, 'PaymentResultScreen'>;

type Props = {
  route: ScreenRouteProp;
};

function PaymentResultScreenForm({ route }: Props) {
  const [result, setResult] = useState<string>();
  const [paymentIntentResult, setPaymentIntentResult] =
    useState<PaymentIntent.Result>();
  const client = useStripeClient();

  const retrievePaymentIntentObject = useCallback(
    async (clientSecret: string) => {
      if (!client) {
        return;
      }
      try {
        const paymentIntent = await retrievePaymentIntent(client, clientSecret);
        setPaymentIntentResult(paymentIntent);
        setResult(JSON.stringify(paymentIntent, null, 2));
      } catch (error) {
        showError(error);
      }
    },
    [client]
  );

  useEffect(() => {
    const { url } = route.params;
    const paymentIntentClientSecret = /payment_intent_client_secret=[^&]*/.exec(
      url
    );

    if (paymentIntentClientSecret?.[1]) {
      retrievePaymentIntentObject(paymentIntentClientSecret[1]);
    } else {
      setResult(url);
    }
  }, [retrievePaymentIntentObject, route]);

  return (
    <>
      {paymentIntentResult && (
        <Text style={styles.text}>
          Payment intent status: {paymentIntentResult?.status}
        </Text>
      )}

      <Text>{result}</Text>
    </>
  );
}

export default function PaymentResultScreen({ route }: Props) {
  return (
    <PaymentScreen>
      <PaymentResultScreenForm route={route} />
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  text: {
    fontSize: 18,
    fontWeight: '700',
    paddingBottom: 20,
  },
});
