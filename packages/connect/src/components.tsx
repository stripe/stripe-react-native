import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  requireNativeComponent,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  UIManager,
  useWindowDimensions,
  View,
  type HostComponent,
  type ViewProps,
} from 'react-native';

import { useConnectContext } from './context';
import { EmbeddedComponent, embeddedStyles } from './EmbeddedComponent';
import { NavigationBar } from './NavigationBar';
import type {
  AuthChallengeRequiredEvent,
  AuthChallengeResponse,
  CollectionOptions,
  CommonComponentProps,
  PaymentsListDefaultFilters,
  StepChange,
} from './types';

type NativeOnboardingProps = ViewProps & {
  visible: boolean;
  title?: string;
  backgroundColor?: string;
  textColor?: string;
  onExitAction?: () => void;
};

let nativeOnboardingView: HostComponent<NativeOnboardingProps> | undefined;

function nativeOnboardingComponent(): HostComponent<NativeOnboardingProps> | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  const config = UIManager.getViewManagerConfig?.(
    'ConnectAccountOnboardingView'
  );
  if (config == null) {
    return null;
  }
  if (!nativeOnboardingView) {
    nativeOnboardingView = requireNativeComponent<NativeOnboardingProps>(
      'ConnectAccountOnboardingView'
    );
  }
  return nativeOnboardingView;
}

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
  ...rest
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
  const { kycRecipientAccountId, authChallenge, onAuthChallengeRequired } =
    rest as {
      kycRecipientAccountId?: string;
      authChallenge?: AuthChallengeResponse;
      onAuthChallengeRequired?: (event: AuthChallengeRequiredEvent) => void;
    };
  const [loading, setLoading] = useState(true);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setLoading(true);
    }
  }
  const { width, height } = useWindowDimensions();
  const { appearance } = useConnectContext();
  const backgroundColor = appearance?.variables?.colorBackground || '#FFFFFF';
  const textColor = appearance?.variables?.colorText || '#000000';
  const loadingIndicatorColor =
    appearance?.variables?.colorSecondaryText || '#888888';
  const nativeStyle = useMemo(
    () => ({ width, height, position: 'absolute' as const }),
    [width, height]
  );
  const componentProps = useMemo(
    () => ({
      setFullTermsOfServiceUrl: fullTermsOfServiceUrl,
      setRecipientTermsOfServiceUrl: recipientTermsOfServiceUrl,
      setPrivacyPolicyUrl: privacyPolicyUrl,
      setCollectionOptions: collectionOptions,
      setKycRecipientAccountId: kycRecipientAccountId,
      setAuthChallenge: authChallenge,
    }),
    [
      fullTermsOfServiceUrl,
      recipientTermsOfServiceUrl,
      privacyPolicyUrl,
      collectionOptions,
      kycRecipientAccountId,
      authChallenge,
    ]
  );
  const callbacks = useMemo(
    () => ({
      onExit,
      onStepChange: onStepChange
        ? (value?: unknown) => onStepChange(value as StepChange)
        : undefined,
      onCloseWebView: onExit,
      onAuthChallengeRequired: onAuthChallengeRequired
        ? (value?: unknown) =>
            onAuthChallengeRequired(value as AuthChallengeRequiredEvent)
        : undefined,
    }),
    [onExit, onStepChange, onAuthChallengeRequired]
  );
  const onLoaderStartCallback = (
    event: Parameters<NonNullable<typeof onLoaderStart>>[0]
  ) => {
    setLoading(false);
    onLoaderStart?.(event);
  };
  const onLoadErrorCallback = (
    error: Parameters<NonNullable<typeof onLoadError>>[0]
  ) => {
    setLoading(false);
    onLoadError?.(error);
  };
  const embedded = open ? (
    <EmbeddedComponent
      component="account-onboarding"
      componentProps={componentProps}
      callbacks={callbacks}
      onLoaderStart={onLoaderStartCallback}
      onLoadError={onLoadErrorCallback}
      onPageDidLoad={onPageDidLoad}
      style={
        Platform.OS === 'android'
          ? [embeddedStyles.fill, { backgroundColor }]
          : embeddedStyles.fill
      }
    />
  ) : null;
  const indicator = loading ? (
    <ActivityIndicator
      size="large"
      color={loadingIndicatorColor}
      style={styles.indicator}
    />
  ) : null;
  const NativeOnboarding = nativeOnboardingComponent();
  if (NativeOnboarding) {
    return (
      <NativeOnboarding
        visible={open}
        title={title}
        backgroundColor={backgroundColor}
        textColor={textColor}
        onExitAction={onExit}
        style={nativeStyle}
      >
        {indicator}
        {embedded}
      </NativeOnboarding>
    );
  }

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen">
      <SafeAreaView style={embeddedStyles.fill}>
        <View style={androidTopInset()}>
          <NavigationBar
            title={title}
            onCloseButtonPress={onExit}
            style={styles.bar}
          />
        </View>
        {indicator}
        {embedded}
      </SafeAreaView>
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
  indicator: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});
