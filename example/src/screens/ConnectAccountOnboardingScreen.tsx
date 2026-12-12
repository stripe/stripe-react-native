import { useNavigation } from '@react-navigation/native';
import { AccountOnboarding } from '@stripe/react-native-connect';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { colors } from '../colors';
import Button from '../components/Button';
import ConnectScreen from './ConnectScreen';

export default function ConnectAccountOnboardingScreen() {
  const navigation = useNavigation();
  const [visible, setVisible] = useState(false);

  const handleOnboardingExit = useCallback(() => {
    console.log('AccountOnboarding onExit');
    setVisible(false);
    navigation.navigate('ConnectAccountOnboardingScreen');
  }, [navigation]);

  return (
    <ConnectScreen>
      <View style={styles.container}>
        <Button
          variant="primary"
          title="Show Onboarding"
          onPress={() => setVisible(true)}
        />

        <AccountOnboarding
          title="Connect Account Onboarding"
          open={visible}
          onExit={handleOnboardingExit}
          onLoadError={(err) => {
            Alert.alert('Error', err.error.message);
          }}
        />
      </View>
    </ConnectScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
    paddingTop: 20,
    paddingHorizontal: 16,
  },
});
