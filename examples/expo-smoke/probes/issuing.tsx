import React, { useEffect, useState } from 'react';
import { Text, TurboModuleRegistry, View } from 'react-native';
import type { TurboModule } from 'react-native';
import { canAddCardToWallet } from '@stripe/react-native-issuing';

interface IssuingModule extends TurboModule {
  canAddCardToWallet(params: Object): Promise<Object>;
}

export default function App() {
  const [ready, setReady] = useState('pending');

  useEffect(() => {
    const registered = TurboModuleRegistry.get<IssuingModule>('StripeIssuing');
    setReady(registered == null ? 'missing' : typeof canAddCardToWallet);
  }, []);

  return (
    <View>
      <Text>{`issuing canAddCardToWallet: ${ready}`}</Text>
    </View>
  );
}
