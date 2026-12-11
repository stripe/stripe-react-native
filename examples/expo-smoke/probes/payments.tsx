import React from 'react';
import { Text, TurboModuleRegistry, View } from 'react-native';
import { confirmPayment } from '@stripe/react-native-payments';

export default function App() {
  const payments = TurboModuleRegistry.getEnforcing('StripePayments');

  return (
    <View>
      <Text>{typeof confirmPayment}</Text>
      <Text>{`payments module: ${payments ? 'obtained' : 'missing'}`}</Text>
    </View>
  );
}
