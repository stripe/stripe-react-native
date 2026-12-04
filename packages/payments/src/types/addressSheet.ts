import type { StripeClient } from '@stripe/react-native-core';
import type { AddressDetails } from './common';

export type CollectAddressResult = Required<AddressDetails>;

export type CreateAddressSheetOptions = {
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
};

export type PresentAddressSheetOptions = {
  defaultValues?: AddressDetails;
  /** iOS only. Ignored on Android. */
  iosPresentationStyle?:
    | 'fullscreen'
    | 'popover'
    | 'pageSheet'
    | 'formSheet'
    | 'automatic'
    | 'overFullScreen';
  /** iOS only. Ignored on Android. */
  iosAnimationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
};

export type AddressSheetResult =
  | { status: 'completed'; address: CollectAddressResult }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

export type AddressSheetLifecycle = 'ready' | 'presenting' | 'destroyed';

export type AddressSheetController = {
  readonly status: AddressSheetLifecycle;
  present(options?: PresentAddressSheetOptions): Promise<AddressSheetResult>;
  destroy(): Promise<void>;
};

export type UseAddressSheetOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreateAddressSheetOptions>;
};

export type AddressSheetHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';
