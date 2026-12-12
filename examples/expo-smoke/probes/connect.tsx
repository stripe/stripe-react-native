import React from 'react';
import { Text, View } from 'react-native';
import {
  AccountOnboarding,
  NavigationBar,
  PaymentDetails,
  Payments,
  Payouts,
  StripeConnectProvider,
} from '@stripe/react-native-connect';

export default function App() {
  return (
    <View>
      <Text>{typeof StripeConnectProvider}</Text>
      <Text>{typeof AccountOnboarding}</Text>
      <Text>{typeof Payments}</Text>
      <Text>{typeof Payouts}</Text>
      <Text>{typeof PaymentDetails}</Text>
      <Text>{typeof NavigationBar}</Text>
    </View>
  );
}
