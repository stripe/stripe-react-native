import React, { useEffect, useState } from 'react';
import { Text, TurboModuleRegistry, View } from 'react-native';
import type { TurboModule } from 'react-native';
import { confirmPayment } from '@stripe/react-native-payments';

interface PaymentsModule extends TurboModule {
  isAvailable(): Promise<boolean>;
}

export default function App() {
  const [available, setAvailable] = useState('pending');

  useEffect(() => {
    TurboModuleRegistry.getEnforcing<PaymentsModule>('StripePayments')
      .isAvailable()
      .then(
        (value) => setAvailable(String(value)),
        (error) => setAvailable(`threw ${String(error)}`)
      );
  }, []);

  return (
    <View>
      <Text>{typeof confirmPayment}</Text>
      <Text>{`payments isAvailable: ${available}`}</Text>
    </View>
  );
}
