import React from 'react';
import {
  StripeError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import NativeAddressSheetView from './specs/NativeAddressSheet';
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
      client={client == null ? null : resolveClientArgs(client)}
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
