import React from 'react';
import {
  requireNativeComponent,
  type NativeSyntheticEvent,
} from 'react-native';
import {
  StripeError,
  resolveClientArgs,
  stripeErrorFromNative,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import type { AddressDetails } from './types/common';
import type { CollectAddressResult } from './types/addressSheet';

export type AddressSheetProps = {
  visible: boolean;
  presentationStyle?:
    | 'fullscreen'
    | 'popover'
    | 'pageSheet'
    | 'formSheet'
    | 'automatic'
    | 'overFullScreen';
  animationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
  appearance?: Record<string, unknown>;
  defaultValues?: AddressDetails;
  additionalFields?: {
    phoneNumber?: 'hidden' | 'optional' | 'required';
    checkboxLabel?: string;
  };
  allowedCountries?: string[];
  autocompleteCountries?: string[];
  primaryButtonTitle?: string;
  sheetTitle?: string;
  client?: StripeClient;
  onSubmit: (result: CollectAddressResult) => void;
  onError: (error: StripeError) => void;
};

const NativeAddressSheetView = requireNativeComponent<{
  visible: boolean;
  presentationStyle?: AddressSheetProps['presentationStyle'];
  animationStyle?: AddressSheetProps['animationStyle'];
  appearance?: AddressSheetProps['appearance'];
  defaultValues?: AddressDetails;
  additionalFields?: AddressSheetProps['additionalFields'];
  allowedCountries?: string[];
  autocompleteCountries?: string[];
  primaryButtonTitle?: string;
  sheetTitle?: string;
  client?: ReturnType<typeof resolveClientArgs> | null;
  onSubmitAction?: (
    event: NativeSyntheticEvent<{ result: CollectAddressResult }>
  ) => void;
  onErrorAction?: (
    event: NativeSyntheticEvent<{ error: Record<string, unknown> }>
  ) => void;
}>('AddressSheetView');

export function AddressSheet({
  visible,
  presentationStyle,
  animationStyle,
  appearance,
  defaultValues,
  additionalFields,
  allowedCountries,
  autocompleteCountries,
  primaryButtonTitle,
  sheetTitle,
  client,
  onSubmit,
  onError,
}: AddressSheetProps) {
  const contextClient = useStripeClient();
  const resolved = client ?? contextClient ?? null;

  return (
    <NativeAddressSheetView
      visible={visible}
      presentationStyle={presentationStyle}
      animationStyle={animationStyle}
      appearance={appearance}
      defaultValues={defaultValues}
      additionalFields={additionalFields}
      allowedCountries={allowedCountries}
      autocompleteCountries={autocompleteCountries}
      primaryButtonTitle={primaryButtonTitle}
      sheetTitle={sheetTitle}
      client={resolved == null ? null : resolveClientArgs(resolved)}
      onSubmitAction={(event) => {
        onSubmit(event.nativeEvent.result);
      }}
      onErrorAction={(event) => {
        const error = stripeErrorFromNative(event.nativeEvent.error);
        if (error instanceof StripeError) {
          onError(error);
        }
      }}
    />
  );
}
