import React from 'react';
import {
  Platform,
  StyleSheet,
  TouchableOpacity,
  type TouchableOpacityProps,
} from 'react-native';
import { FailedError } from '@stripe/react-native-core';
import NativeApplePayButton from './specs/NativeApplePayButton';
import NativeGooglePayButton from './specs/NativeGooglePayButton';
import type {
  PlatformPayButtonAppearance,
  PlatformPayButtonType,
  PlatformPayResult,
  UsePlatformPayResult,
} from './types/platformPayApi';

const BUTTON_TYPE: Record<PlatformPayButtonType, number> = {
  default: 0,
  buy: 1,
  setUp: 2,
  inStore: 3,
  donate: 4,
  checkout: 5,
  book: 6,
  subscribe: 7,
  reload: 8,
  addMoney: 9,
  topUp: 10,
  order: 11,
  rent: 12,
  support: 13,
  contribute: 14,
  tip: 15,
  continue: 16,
  pay: 0,
  googlePayMark: 0,
};

const APPEARANCE: Record<PlatformPayButtonAppearance, number> = {
  white: 0,
  whiteOutline: 1,
  black: 2,
  automatic: 3,
};

function nativeButtonType(type: PlatformPayButtonType): number {
  if (Platform.OS === 'android' && type === 'pay') {
    return 1000;
  }
  if (Platform.OS === 'android' && type === 'googlePayMark') {
    return 1001;
  }
  return BUTTON_TYPE[type];
}

export type PlatformPayButtonProps = Omit<
  TouchableOpacityProps,
  'onPress' | 'style' | 'disabled'
> & {
  platformPay: Pick<UsePlatformPayResult, 'present'>;
  type?: PlatformPayButtonType;
  appearance?: PlatformPayButtonAppearance;
  borderRadius?: number;
  disabled?: boolean;
  onComplete?: (result: PlatformPayResult) => void;
  style?: TouchableOpacityProps['style'];
};

/**
 * Native branded wallet button. Pressing it calls `platformPay.present()` and
 * reports the result on `onComplete`. The native button views need an explicit
 * height in `style`.
 */
export function PlatformPayButton({
  platformPay,
  type = 'pay',
  appearance = 'automatic',
  borderRadius,
  disabled,
  onComplete,
  style,
  ...rest
}: PlatformPayButtonProps) {
  const onPress = () => {
    void platformPay.present().then(
      (result) => {
        if (onComplete) {
          onComplete(result);
        }
      },
      (caught: unknown) => {
        if (!onComplete) {
          return;
        }
        const error =
          caught instanceof FailedError
            ? caught
            : new FailedError(
                caught instanceof Error
                  ? caught.message
                  : 'The operation failed'
              );
        onComplete({ status: 'failed', error });
      }
    );
  };
  const nativeType = nativeButtonType(type);
  const nativeAppearance = APPEARANCE[appearance];
  const nativeStyle = styles.nativeButton;

  return (
    <TouchableOpacity
      {...rest}
      disabled={disabled}
      activeOpacity={disabled ? 0.3 : 1}
      onPress={onPress}
      style={[disabled ? styles.disabled : styles.ready, style]}
    >
      {Platform.OS === 'ios' ? (
        <NativeApplePayButton
          type={nativeType}
          buttonStyle={nativeAppearance}
          buttonBorderRadius={borderRadius}
          disabled={disabled === true}
          style={nativeStyle}
          testID="platform-pay-native"
        />
      ) : (
        <NativeGooglePayButton
          type={nativeType}
          appearance={nativeAppearance}
          borderRadius={borderRadius}
          style={nativeStyle}
          testID="platform-pay-native"
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  disabled: {
    flex: 0,
    opacity: 0.4,
  },
  ready: {
    flex: 0,
  },
  nativeButton: { flex: 1 },
});
