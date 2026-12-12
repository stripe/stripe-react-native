// For Stripe's own apps only, the React Native counterpart of the iOS SDK's
// `@_spi(DashboardOnly)`. Not exported from the package index, not supported,
// and may change or be removed without notice. Import it directly:
//   import { ... } from '@stripe/stripe-react-native/src/connect/dashboardOnly';
// Each component keeps the shape it would have as public API, so making one
// public only means exporting it from the index.

import React, { useCallback, useMemo } from 'react';
import { loadConnectAndInitialize } from './ConnectComponentsProvider';
import type {
  CollectionOptions,
  PaymentsListDefaultFilters,
  StripeConnectInitParams,
  StripeConnectInstance,
} from './connectTypes';
import { CommonComponentProps, EmbeddedComponent } from './EmbeddedComponent';

/**
 * Credentials for a first-party session. When set, Connect.js authenticates with
 * the API key instead of a publishable key and account session client secret.
 */
export type ConnectCredentialOverrides = {
  apiKey: string;
  merchantId: string;
  platformId: string;
  livemode: boolean;
  applicationId?: string;
};

export type LoadConnectAndInitializeWithOverridesParams = Omit<
  StripeConnectInitParams,
  'publishableKey' | 'fetchClientSecret'
> & {
  overrides: ConnectCredentialOverrides;
};

/**
 * Creates a Connect instance that authenticates with first-party credentials.
 * Pass it to `ConnectComponentsProvider` like any other instance.
 */
export function loadConnectAndInitializeWithOverrides({
  overrides,
  ...initParams
}: LoadConnectAndInitializeWithOverridesParams): StripeConnectInstance {
  return loadConnectAndInitialize({
    ...initParams,
    // Unused when overrides are set: Connect.js authenticates with the API key.
    publishableKey: '',
    fetchClientSecret: () => Promise.resolve(''),
    overrides,
  } as StripeConnectInitParams);
}

/** Props shared by components that can render inline. */
export type InlineComponentProps = {
  /**
   * Renders the component inside your own screen, sized to its content, with its
   * dialogs in native sheets. Defaults to a full-screen component.
   */
  inline?: boolean;
  /**
   * Callback when an inline component's content height changes, before the next
   * layout pass, in dp. Not called unless `inline` is set.
   */
  onContentHeightChange?: ({ height }: { height: number }) => void;
};

function useContentHeightChange(
  onContentHeightChange: InlineComponentProps['onContentHeightChange']
) {
  return useCallback(
    (height: number) => onContentHeightChange?.({ height }),
    [onContentHeightChange]
  );
}

/**
 * Displays payout information for the connected account.
 *
 * @category Connect
 */
export function ConnectPayouts({
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: InlineComponentProps & CommonComponentProps) {
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="payouts"
      inline={inline}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

/**
 * Displays a list of payments for the connected account.
 *
 * @param props.defaultFilters - Optional filters applied when the list first loads
 *
 * @category Connect
 */
export function ConnectPayments({
  defaultFilters,
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  defaultFilters?: PaymentsListDefaultFilters;
} & InlineComponentProps &
  CommonComponentProps) {
  const componentProps = useMemo(
    () => ({ setDefaultFilters: defaultFilters }),
    [defaultFilters]
  );
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="payments"
      inline={inline}
      componentProps={componentProps}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

/**
 * Shows the connected account's balance and lets the user pay out.
 *
 * @category Connect
 */
export function ConnectBalances({
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: InlineComponentProps & CommonComponentProps) {
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="balances"
      inline={inline}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

/**
 * Lets the connected account view and update its account details.
 *
 * @param props.collectionOptions - Optional options for which requirements to collect
 *
 * @category Connect
 */
export function ConnectAccountManagement({
  collectionOptions,
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  collectionOptions?: CollectionOptions;
} & InlineComponentProps &
  CommonComponentProps) {
  const componentProps = useMemo(
    () => ({ setCollectionOptions: collectionOptions }),
    [collectionOptions]
  );
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="account-management"
      inline={inline}
      componentProps={componentProps}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

/**
 * Charts the connected account's earnings over time.
 *
 * @category Connect
 */
export function ConnectEarningsChart({
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: InlineComponentProps & CommonComponentProps) {
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="earnings-chart"
      inline={inline}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

/**
 * Lists the connected account's balance transactions.
 *
 * @category Connect
 */
export function ConnectTransactionsList({
  inline,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: InlineComponentProps & CommonComponentProps) {
  const handleContentHeightChange = useContentHeightChange(
    onContentHeightChange
  );
  return (
    <EmbeddedComponent
      component="transactions-list"
      inline={inline}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}
