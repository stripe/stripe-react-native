import type { NativeSyntheticEvent } from 'react-native';
import NativeStripeIssuingAddToWalletButton from './specs/NativeStripeIssuingAddToWalletButton';

export type NativeComplete = Readonly<{
  status?: string;
  error?: { code?: string; message?: string } | null;
}>;

export const NativeAddToWalletButton = NativeStripeIssuingAddToWalletButton;

export type NativeAddToWalletCompleteEvent =
  NativeSyntheticEvent<NativeComplete>;
