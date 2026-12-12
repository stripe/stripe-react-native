import React, { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StripeConnectProvider } from '@stripe/react-native-connect';
import { useStripeClient } from '@stripe/react-native-core';
import { useSettings } from '../contexts/SettingsContext';
import { createAPIClient } from '../api/StripeConnectAPI';
import { APPEARANCE_PRESETS } from '../constants/appearancePresets';
import { Colors } from '../constants/colors';
import { getCustomFont } from '../fonts/preloadedFonts';

interface Props {
  children?: React.ReactNode;
}

const ConnectScreen: React.FC<Props> = ({ children }) => {
  const {
    publishableKey,
    selectedMerchant,
    backendUrl,
    appearancePreset,
    requireStripeSignIn,
  } = useSettings();

  const client = useStripeClient();
  const customFont = getCustomFont();

  const getClientSecret = useCallback(async () => {
    const apiClient = createAPIClient(backendUrl);
    const response = await apiClient.accountSession(
      selectedMerchant?.merchant_id,
      undefined,
      requireStripeSignIn
    );
    return response.client_secret;
  }, [backendUrl, selectedMerchant?.merchant_id, requireStripeSignIn]);

  // app/_layout.tsx swaps the StripeClientProvider client to this key one
  // render after it arrives. Wait for it so Connect.js never loads with the
  // placeholder key.
  if (!publishableKey || client?.publishableKey !== publishableKey) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const appearanceVariables = APPEARANCE_PRESETS[appearancePreset] || {};

  // A new merchant, backend, or sign-in setting needs a new account session,
  // so the key remounts the components.
  return (
    <StripeConnectProvider
      key={[
        publishableKey,
        backendUrl,
        selectedMerchant?.merchant_id,
        requireStripeSignIn,
        customFont?.family,
      ].join('|')}
      getClientSecret={getClientSecret}
      appearance={{ variables: appearanceVariables }}
      fonts={customFont ? [customFont] : undefined}
    >
      <SafeAreaView
        style={[
          styles.container,
          // Fills the bottom inset to match the component's appearance
          {
            backgroundColor:
              appearanceVariables.colorBackground ?? Colors.background.primary,
          },
        ]}
        edges={['bottom']}
      >
        {children}
      </SafeAreaView>
    </StripeConnectProvider>
  );
};

export default ConnectScreen;

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background.primary,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background.primary,
  },
});
