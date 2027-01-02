import { StripeError } from '@stripe/react-native-core';
import { Alert } from 'react-native';

export function showError(error: unknown) {
  if (error instanceof StripeError) {
    Alert.alert(`Error code: ${error.code}`, error.message);
    return;
  }
  Alert.alert('Error', error instanceof Error ? error.message : String(error));
}
