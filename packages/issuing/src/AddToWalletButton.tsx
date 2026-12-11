import React, { useCallback } from 'react';
import type { AccessibilityProps, StyleProp, ViewStyle } from 'react-native';
import {
  resolveClientArgs,
  stripeErrorFromNative,
} from '@stripe/react-native-core';
import type { AddToWalletController } from './createAddToWallet';
import {
  NativeAddToWalletButton,
  type NativeAddToWalletCompleteEvent,
  type NativeComplete,
} from './nativeButton';
import type { UseAddToWalletResult } from './useAddToWallet';
import type { AddToWalletResult, AndroidDisplayMode, IosTheme } from './types';

/**
 *  Add to wallet button component props
 */
export type AddToWalletButtonProps = AccessibilityProps & {
  /** The controller from `createAddToWallet`, or the result of `useAddToWallet`. The button renders nothing until it is ready. */
  addToWallet: UseAddToWalletResult | AddToWalletController;
  /** iOS only. Sets the Apple Wallet button style. If the button is placed over a dark background, set this to 'dark', otherwise set to 'light'. Defaults to 'light'. */
  iosTheme?: IosTheme;
  /** Android only. The Google Pay Provision Button display mode. Defaults to 'primary'. */
  androidDisplayMode?: AndroidDisplayMode;
  style?: StyleProp<ViewStyle>;
  /** Called when the flow completes. If `status` is 'completed', then the card was successfully added to the user's native wallet. */
  onComplete: (result: AddToWalletResult) => void;
};

function complete(event: NativeComplete): AddToWalletResult {
  if (event.status === 'completed') {
    return { status: 'completed' };
  }
  if (event.status === 'canceled') {
    return { status: 'canceled' };
  }
  return {
    status: 'failed',
    error: stripeErrorFromNative(event.error ?? event),
  };
}

/**
 *  Add to wallet button
 *
 * @example
 * ```ts
 *  <AddToWalletButton
 *    addToWallet={addToWallet}
 *    style={styles.myButtonStyle}
 *    iosTheme="light"
 *    onComplete={(result) => {
 *      Alert.alert(
 *        result.status === 'failed' ? result.error.message : result.status
 *      );
 *    }}
 *  />
 * ```
 * @category ReactComponents
 */
export function AddToWalletButton({
  addToWallet,
  iosTheme = 'light',
  androidDisplayMode = 'primary',
  style,
  onComplete,
  ...accessibility
}: AddToWalletButtonProps) {
  const onCompleteAction = useCallback(
    (event: NativeAddToWalletCompleteEvent) => {
      onComplete(complete(event.nativeEvent));
    },
    [onComplete]
  );
  if (addToWallet.status !== 'ready' || addToWallet.client == null) {
    return null;
  }
  return (
    <NativeAddToWalletButton
      {...accessibility}
      style={style}
      iosTheme={iosTheme}
      androidDisplayMode={androidDisplayMode}
      testEnv={addToWallet.testEnv ?? false}
      isBounceProvisioned={addToWallet.isBounceProvisioned ?? false}
      client={resolveClientArgs(addToWallet.client)}
      cardDetails={addToWallet.cardDetails}
      ephemeralKey={addToWallet.ephemeralKey}
      token={addToWallet.details?.token ?? null}
      onCompleteAction={onCompleteAction}
    />
  );
}
