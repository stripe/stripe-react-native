import React from 'react';
import { Text, View } from 'react-native';
import { CardField, useStripe } from '@stripe/stripe-react-native';

function Probe() {
  const { initPaymentSheet } = useStripe();
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
      <Text>{`initPaymentSheet: ${typeof initPaymentSheet}`}</Text>
      <CardField postalCodeEnabled={false} style={{ height: 50 }} />
    </View>
  );
}

export default function App() {
  return <Probe />;
}
