import React from 'react';
import { AccessibilityProps } from 'react-native';
import {
  StripeError,
  resolveClientArgs,
  stripeErrorFromNative,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import type { AddressDetails } from './types/common';
import type * as PaymentSheet from './types/paymentSheetTypes';
import NativeAddressSheet from './specs/NativeAddressSheet';

/**
 *  Props
 */
export interface AddressSheetProps extends AccessibilityProps {
  /** Defaults to the client from `StripeClientProvider`. Without either, the sheet uses the installed client. */
  client?: StripeClient;
  /** Whether the sheet is visible. */
  visible: boolean;
  /** Controls how the modal is presented (after animation). iOS only. Defaults to `popover`. See https://developer.apple.com/documentation/uikit/uimodalpresentationstyle for more info. */
  presentationStyle?:
    | 'fullscreen'
    | 'popover'
    | 'pageSheet'
    | 'formSheet'
    | 'automatic'
    | 'overFullScreen';
  /** Controls how the modal animates. iOS only. */
  animationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
  /** Configuration for the look and feel of the UI. */
  appearance?: PaymentSheet.AppearanceParams;
  /** The values to prepopulate the sheet's fields with. */
  defaultValues?: AddressDetails;
  /** Configuration for additional fields besides the physical address */
  additionalFields?: {
    /** Determines whether the phone number is hidden, required, or optional. Defaults to hidden. */
    phoneNumber?: 'hidden' | 'optional' | 'required';
    /** The label of a checkbox displayed below other fields. If null or undefined, the checkbox is not displayed. */
    checkboxLabel?: string;
  };
  /** A list of two-letter country codes representing countries the customers can select. If the list is empty (the default), we display all countries. */
  allowedCountries?: Array<string>;
  /** A list of two-letter country codes representing countries that support address autocomplete. Defaults to a list of countries that Stripe has audited to ensure a good autocomplete experience. */
  autocompleteCountries?: Array<string>;
  /** The title of the primary button displayed at the bottom of the screen. Defaults to "Save Address". */
  primaryButtonTitle?: string;
  /** Title displayed at the top of the sheet. Defaults to "Address". */
  sheetTitle?: string;
  /** Called when the user submits their information */
  onSubmit: (result: CollectAddressResult) => void;
  /** Called when the user taps the button to close the sheet before submitting their information, or when an error occurs. */
  onError: (error: StripeError) => void;
}

export type CollectAddressResult = Required<AddressDetails>;

/**
 * Collects a customer's address in a native sheet. Pass `client`, or mount `StripeClientProvider`. Without either, the sheet uses the installed client: mount a root `StripeClientProvider` or call `installStripeClient` before showing it. On iOS the sheet runs on that client, even when nothing is installed. On Android the sheet uses that client's publishable key and ignores `stripeAccountId`. Set `visible` back to `false` in both `onSubmit` and `onError`.
 *
 * @example
 * ```tsx
 * const [visible, setVisible] = useState(false);
 *
 * <AddressSheet
 *   visible={visible}
 *   onSubmit={({ name, address, phone }) => {
 *     setVisible(false);
 *     saveAddress({ name, address, phone });
 *   }}
 *   onError={(error) => {
 *     setVisible(false);
 *     if (error.code !== 'Canceled') {
 *       showError(error.message);
 *     }
 *   }}
 * />
 * ```
 * @category ReactComponents
 */
export function AddressSheet({
  client: clientProp,
  onSubmit,
  onError,
  ...props
}: AddressSheetProps) {
  const contextClient = useStripeClient();
  const client = clientProp ?? contextClient;
  return (
    <NativeAddressSheet
      {...props}
      client={client != null ? resolveClientArgs(client) : undefined}
      onSubmitAction={(event) => onSubmit(event.nativeEvent.result)}
      onErrorAction={(event) => {
        const error = stripeErrorFromNative(event.nativeEvent.error);
        if (error instanceof StripeError) {
          onError(error);
        }
      }}
    />
  );
}
