import React from 'react';
import { Text, TurboModuleRegistry, View } from 'react-native';
import { collectFinancialConnectionsAccounts } from '@stripe/react-native-financial-connections';

export default function App() {
  const financialConnections = TurboModuleRegistry.getEnforcing(
    'StripeFinancialConnections'
  );

  return (
    <View>
      <Text>{typeof collectFinancialConnectionsAccounts}</Text>
      <Text>{`financial connections module: ${financialConnections ? 'obtained' : 'missing'}`}</Text>
    </View>
  );
}
