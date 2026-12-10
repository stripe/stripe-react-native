import { Payments } from '@stripe/react-native-connect';
import ConnectScreen from './ConnectScreen';
import { Alert } from 'react-native';

export default function ConnectPaymentsListScreen() {
  return (
    <ConnectScreen>
      <Payments
        style={{ paddingVertical: 16 }}
        onLoadError={(err) => {
          Alert.alert('Error', err.error.message);
        }}
      />
    </ConnectScreen>
  );
}
