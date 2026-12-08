import React, { useMemo } from 'react';
import { Modal, Platform, StatusBar, StyleSheet, View } from 'react-native';

import { EmbeddedComponent, embeddedStyles } from './EmbeddedComponent';
import { NavigationBar } from './NavigationBar';
import type {
  CollectionOptions,
  CommonComponentProps,
  PaymentsListDefaultFilters,
  StepChange,
} from './types';

function androidTopInset(): { paddingTop: number } | undefined {
  if (Platform.OS !== 'android') {
    return undefined;
  }
  return { paddingTop: StatusBar.currentHeight ?? 0 };
}

export function AccountOnboarding({
  title,
  open,
  onExit,
  onStepChange,
  recipientTermsOfServiceUrl,
  fullTermsOfServiceUrl,
  privacyPolicyUrl,
  collectionOptions,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
}: {
  title?: string;
  open: boolean;
  onExit: () => void;
  onStepChange?: (stepChange: StepChange) => void;
  recipientTermsOfServiceUrl?: string;
  fullTermsOfServiceUrl?: string;
  privacyPolicyUrl?: string;
  collectionOptions?: CollectionOptions;
} & Omit<CommonComponentProps, 'style'>): React.ReactElement {
  const componentProps = useMemo(
    () => ({
      setFullTermsOfServiceUrl: fullTermsOfServiceUrl,
      setRecipientTermsOfServiceUrl: recipientTermsOfServiceUrl,
      setPrivacyPolicyUrl: privacyPolicyUrl,
      setCollectionOptions: collectionOptions,
    }),
    [
      fullTermsOfServiceUrl,
      recipientTermsOfServiceUrl,
      privacyPolicyUrl,
      collectionOptions,
    ]
  );
  const callbacks = useMemo(
    () => ({
      onExit,
      onStepChange: onStepChange
        ? (value?: unknown) => onStepChange(value as StepChange)
        : undefined,
      onCloseWebView: onExit,
    }),
    [onExit, onStepChange]
  );

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen">
      <View style={embeddedStyles.fill}>
        <View style={androidTopInset()}>
          <NavigationBar
            title={title}
            onCloseButtonPress={onExit}
            style={styles.bar}
          />
        </View>
        {open ? (
          <EmbeddedComponent
            component="account-onboarding"
            componentProps={componentProps}
            callbacks={callbacks}
            onLoaderStart={onLoaderStart}
            onLoadError={onLoadError}
            onPageDidLoad={onPageDidLoad}
            style={embeddedStyles.fill}
          />
        ) : null}
      </View>
    </Modal>
  );
}

export function Payments({
  defaultFilters,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  defaultFilters?: PaymentsListDefaultFilters;
} & CommonComponentProps): React.ReactElement {
  const componentProps = useMemo(
    () => ({
      setDefaultFilters: defaultFilters,
    }),
    [defaultFilters]
  );
  return (
    <EmbeddedComponent
      component="payments"
      componentProps={componentProps}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

const EMPTY_PROPS = {};

export function Payouts({
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: CommonComponentProps): React.ReactElement {
  return (
    <EmbeddedComponent
      component="payouts"
      componentProps={EMPTY_PROPS}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

export function PaymentDetails({
  payment,
  onClose,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  payment: string;
  onClose: () => void;
} & CommonComponentProps): React.ReactElement {
  const componentProps = useMemo(
    () => ({
      setPayment: payment,
    }),
    [payment]
  );
  const callbacks = useMemo(
    () => ({
      onClose,
    }),
    [onClose]
  );
  return (
    <EmbeddedComponent
      component="payment-details"
      componentProps={componentProps}
      callbacks={callbacks}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 56,
  },
});
