import React from 'react';
import { Text, View } from 'react-native';
import {
  ANDROID_MIN_SDK,
  IOS_DEPLOYMENT_TARGET,
} from '@stripe/react-native-core';

export default function App() {
  return (
    <View>
      <Text>{`android minSdk ${ANDROID_MIN_SDK}, iOS ${IOS_DEPLOYMENT_TARGET}`}</Text>
    </View>
  );
}
