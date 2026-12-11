import React from 'react';
import { Text, View } from 'react-native';
import { createOnramp, useOnramp } from '@stripe/react-native-onramp';

export default function App() {
  return (
    <View>
      <Text>{typeof createOnramp}</Text>
      <Text>{typeof useOnramp}</Text>
    </View>
  );
}
