import { PlatformPay, useStripe } from '@stripe/stripe-react-native';
import type { Address } from '@stripe/stripe-react-native';
import * as Onramp from '@stripe/react-native-onramp';
import {
  attachKycInfo,
  authenticateUserWithToken,
  authorize,
  collectPaymentMethod,
  deleteWalletAddress,
  fulfillKycRequirements,
  getCryptoTokenDisplayData,
  getWalletOwnershipChallenge,
  hasLinkAccount,
  isAuthError,
  isSamsungPaySupported,
  logOut,
  performCheckout,
  presentKycInfoVerification,
  presentTermsAndConditionsIfNeeded,
  presentTermsOfServiceIfNeeded,
  presentUserAttestation,
  retrieveMissingIdentifiers,
  submitIdentifiers,
  submitWalletOwnershipSignature,
  updatePhoneNumber,
  verifyIdentity,
  type CollectPaymentMethodSuccess,
  type OnrampSession,
  type PaymentMethodDisplayData,
  type PresentKycInfoVerificationResult,
} from '@stripe/react-native-onramp';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Keychain from 'react-native-keychain';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import {
  Alert,
  Platform,
  ScrollView,
  Text,
  View,
  StyleSheet,
} from 'react-native';
import Button from '../../components/Button';
import { SegmentedControl } from '../../components/SegmentedControl';
import { FormField } from './FormField';
import { Collapse } from '../../components/Collapse';
import {
  createAuthIntent,
  createOnrampSession,
  checkout,
  completeAuthIntent,
  createLinkAuthToken,
  fetchCustomerWallets,
} from '../../api/onrampBackend';
import type { ApiError, CustomerWallet } from '../../api/onrampBackend';
import {
  getDestinationParamsForNetwork,
  formatIdentifierRequirements,
  formatSubmitIdentifiersResult,
  errorMessage,
  isCanceled,
  showError,
  showSuccess,
  showCanceled,
} from './utils';
import { onrampSession } from './onrampSession';

import {
  AttachKycInfoSection,
  KycRefreshSection,
  VerifyIdentitySection,
  PhoneNumberUpdateSection,
  LinkAuthenticationSection,
  ComplianceIdentifiersSection,
  PaymentCollectionSection,
  CryptoOperationsSection,
  OnrampSessionCreationSection,
  RegisterWalletAddressSection,
  OnrampResponseStatusSection,
  WalletOwnershipSection,
} from './sections';
import type { SourceCurrency } from './sections';
import type { KycInfoInput } from './sections/AttachKycInfoSection';
import { kycResidences } from './KycResidence';
import type { KycResidence } from './KycResidence';
import type { UserInfo } from './sections/PhoneNumberUpdateSection';
import { colors } from '../../colors';

const createInitialUserInfo = (): UserInfo => ({
  email: '',
  phoneNumber: '',
});

const createInitialKycInfoInput = (): KycInfoInput => ({
  residence: 'US',
  firstName: '',
  lastName: '',
  idNumber: '',
  dateOfBirthDay: '',
  dateOfBirthMonth: '',
  dateOfBirthYear: '',
  addressLine1: '',
  addressLine2: '',
  addressCity: '',
  addressState: '',
  addressPostalCode: '',
  addressCountry: kycResidences.US.countryCode,
  birthCountry: '',
  birthCity: '',
  nationalities: '',
});

type CryptoOnrampFlowProps = NativeStackScreenProps<
  RootStackParamList,
  'CryptoOnrampFlow'
>;

type BackendSession = {
  email: string;
  customerId: string;
  sessionToken: string;
};

const sessionKeychain = { service: 'cryptoOnrampBackendSession' };

export default function CryptoOnrampFlow({
  route,
  navigation,
}: CryptoOnrampFlowProps) {
  const { livemode, link_sso_enabled: linkSsoEnabled } = route.params;
  const { isPlatformPaySupported } = useStripe();
  const [userInfo, setUserInfo] = useState<UserInfo>(createInitialUserInfo);
  const [kycInfoInput, setKycInfoInput] = useState<KycInfoInput>(
    createInitialKycInfoInput
  );
  const [session, setSession] = useState<BackendSession | null>(null);
  const [storedSession, setStoredSession] = useState<BackendSession | null>(
    null
  );
  const customerId = session?.customerId ?? null;
  const sessionToken = session?.sessionToken ?? null;
  const [isSeamlessSigningIn, setIsSeamlessSigningIn] = useState(false);

  const [response, setResponse] = useState<string | null>(null);
  const [linkEmail, setLinkEmail] = useState<string | null>(null);
  const email = session?.email ?? userInfo.email.trim();
  const isLinkUser = linkEmail === email;
  const [identifierInputs, setIdentifierInputs] = useState<
    Array<{ type: string; value: string }>
  >([{ type: '', value: '' }]);
  const [missingIdentifiersSummary, setMissingIdentifiersSummary] = useState<
    string | null
  >(null);
  const [submitIdentifiersSummary, setSubmitIdentifiersSummary] = useState<
    string | null
  >(null);
  const [userAttestationStatus, setUserAttestationStatus] = useState<
    string | null
  >(null);

  const [cardPaymentMethod] = useState('Card');
  const [bankAccountPaymentMethod] = useState('BankAccount');

  const [currentPaymentDisplayData, setCurrentPaymentDisplayData] =
    useState<PaymentMethodDisplayData | null>(null);

  const [cryptoPaymentToken, setCryptoPaymentToken] = useState<string | null>(
    null
  );
  const collectedPaymentMethod = useRef<CollectPaymentMethodSuccess | null>(
    null
  );
  const kycAddressUpdate = useRef<
    ((address: Address) => Promise<PresentKycInfoVerificationResult>) | null
  >(null);

  const [isPlatformPayAvailable, setIsPlatformPayAvailable] = useState(false);
  const [isSamsungPayAvailable, setIsSamsungPayAvailable] = useState(false);
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  // Payment method state used to help determine ACH settlement speed segmented control visibility (only available for bank account payments).
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<
    | 'Card'
    | 'BankAccount'
    | 'CardAndBankAccount'
    | 'PlatformPay'
    | 'SamsungPay'
    | null
  >(null);

  // ACH settlement speed state
  const [achSettlementSpeed, setAchSettlementSpeed] = useState<
    'instant' | 'standard'
  >('instant');

  // KYC Refresh state
  const [needsKycAddressUpdate, setNeedsKycAddressUpdate] = useState(false);
  const [kycUpdatedAddress, setKycUpdatedAddress] = useState({
    line1: '',
    line2: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'US',
  });

  // Wallet address from registration
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletNetwork, setWalletNetwork] =
    useState<Onramp.CryptoNetwork | null>(null);
  const [wallets, setWallets] = useState<CustomerWallet[]>([]);
  const [isWalletsLoading, setIsWalletsLoading] = useState(false);
  const [walletOwnershipChallenge, setWalletOwnershipChallenge] =
    useState<Onramp.WalletOwnershipChallenge | null>(null);
  const [walletOwnershipVerified, setWalletOwnershipVerified] = useState<
    boolean | null
  >(null);
  const [
    isGettingWalletOwnershipChallenge,
    setIsGettingWalletOwnershipChallenge,
  ] = useState(false);
  const [
    isSubmittingWalletOwnershipSignature,
    setIsSubmittingWalletOwnershipSignature,
  ] = useState(false);

  // Onramp session data
  const [onrampSessionId, setOnrampSessionId] = useState<string | null>(null);
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [sourceCurrency, setSourceCurrency] = useState<SourceCurrency>('usd');

  const checkIsLinkUser = useCallback(async () => {
    setResponse(null);
    let isLinkAccount: boolean;
    try {
      isLinkAccount = await hasLinkAccount(await onrampSession(), email);
    } catch (error) {
      setResponse(
        `Error: ${errorMessage(error) || 'An error occurred while checking link user.'}`
      );
      return;
    }
    setLinkEmail(isLinkAccount ? email : null);
    setResponse(`Is Link User: ${isLinkAccount}`);
    if (!isLinkAccount) {
      Alert.alert(
        'Link account not found',
        "Return to the Home Screen and choose 'Register Crypto Link User' to complete registration before returning here to sign in."
      );
    }
  }, [email]);

  const showPaymentData = useCallback(async () => {
    const cardParams: Onramp.CryptoPaymentToken = {
      card: {
        brand: 'visa',
        funding: 'credit',
        last4: '1234',
      },
    };

    const bankParams: Onramp.CryptoPaymentToken = {
      us_bank_account: {
        bank_name: 'Bank of America',
        last4: '5678',
      },
    };

    try {
      const onramp = await onrampSession();
      const cardData = await getCryptoTokenDisplayData(onramp, cardParams);
      const bankData = await getCryptoTokenDisplayData(onramp, bankParams);
      setCurrentPaymentDisplayData(cardData);
      console.log('Bank Payment Data:', bankData);
    } catch (error) {
      Alert.alert('No Payment Data', errorMessage(error));
    }
  }, []);

  const authorizeWithLink = useCallback(async () => {
    setIsAuthorizing(true);
    try {
      const intent = await createAuthIntent(email, livemode);
      if (!intent.success) {
        showError(intent.error.message);
        return false;
      }

      let result: Onramp.AuthorizeSuccess;
      try {
        result = await authorize(
          await onrampSession(),
          intent.data.auth_intent_id
        );
      } catch (error) {
        if (isCanceled(error)) {
          showCanceled(errorMessage(error));
        } else {
          showError(errorMessage(error));
        }

        return false;
      }

      if (result.status !== 'consented') {
        showError('Link authorization was declined.');
        return false;
      }

      const completed = await completeAuthIntent(
        intent.data.flow_token,
        result.customerId
      );

      if (!completed.success) {
        showError(completed.error.message);
        return false;
      }

      const nextSession = {
        email,
        customerId: result.customerId,
        sessionToken: completed.data.session_token,
      };

      if (linkSsoEnabled) {
        await Keychain.setGenericPassword(
          email,
          JSON.stringify(nextSession),
          sessionKeychain
        ).catch(() =>
          console.warn('Could not save the session for seamless sign-in.')
        );
      }

      setSession(nextSession);
      return true;
    } catch (error) {
      showError(`Failed to authorize with Link: ${String(error)}`);
      return false;
    } finally {
      setIsAuthorizing(false);
    }
  }, [email, livemode, linkSsoEnabled]);

  const withReauth = useCallback(
    async <T,>(f: (onramp: OnrampSession) => Promise<T>): Promise<T> => {
      try {
        return await f(await onrampSession());
      } catch (error) {
        if (isAuthError(error) && (await authorizeWithLink())) {
          return f(await onrampSession());
        }
        throw error;
      }
    },
    [authorizeWithLink]
  );

  const clearStoredSession = useCallback(async () => {
    try {
      await Keychain.resetGenericPassword(sessionKeychain);
      setStoredSession(null);
      return true;
    } catch {
      showError('Could not clear the saved Link session. Please try again.');
      return false;
    }
  }, []);

  const handleBackendError = useCallback(
    async (error: ApiError) => {
      if (
        [
          'invalid_session_token',
          'link_authorization_required',
          'link_reauthorization_required',
        ].includes(error.code)
      ) {
        if (await clearStoredSession()) {
          navigation.replace('CryptoOnrampFlow', route.params);
          showError(`${error.message} Please sign in with Link again.`);
        }

        return;
      }

      showError(`${error.code}: ${error.message}`);
    },
    [clearStoredSession, navigation, route.params]
  );

  const handleVerifyIdentity = useCallback(async () => {
    try {
      await withReauth(verifyIdentity);
    } catch (error) {
      if (isCanceled(error)) {
        showCanceled('Identity Verification canceled, please try again.');
      } else {
        showError(`Could not verify identity: ${errorMessage(error)}`);
      }
      return;
    }
    showSuccess('Identity Verification completed');
  }, [withReauth]);

  const handleAttachKycInfo = useCallback(async () => {
    const kycInfo = buildKycInfoInput(kycInfoInput);

    if (kycInfo === null) {
      return;
    }

    try {
      await withReauth((onramp) => attachKycInfo(onramp, kycInfo));
    } catch (error) {
      showError(`Failed to attach KYC info: ${errorMessage(error)}.`);
      return;
    }
    showSuccess('KYC Attached');
  }, [kycInfoInput, withReauth]);

  const updateIdentifierType = useCallback((index: number, value: string) => {
    setIdentifierInputs((current) =>
      current.map((input, currentIndex) =>
        currentIndex === index ? { ...input, type: value } : input
      )
    );
  }, []);

  const updateIdentifierValue = useCallback((index: number, value: string) => {
    setIdentifierInputs((current) =>
      current.map((input, currentIndex) =>
        currentIndex === index ? { ...input, value } : input
      )
    );
  }, []);

  const addIdentifierInput = useCallback(() => {
    setIdentifierInputs((current) => [...current, { type: '', value: '' }]);
  }, []);

  const removeIdentifierInput = useCallback((index: number) => {
    setIdentifierInputs((current) => {
      if (current.length === 1) {
        return [{ type: '', value: '' }];
      }

      return current.filter((_, currentIndex) => currentIndex !== index);
    });
  }, []);

  const buildIdentifiersRequest = useCallback(() => {
    const identifiers: Onramp.ComplianceIdentifier[] = [];

    for (const [index, identifierInput] of identifierInputs.entries()) {
      const type = identifierInput.type.trim();
      const value = identifierInput.value.trim();

      if (type === '' && value === '') {
        continue;
      }

      if (type === '' || value === '') {
        showError(`Identifier ${index + 1} requires both type and value.`);
        return null;
      }

      identifiers.push({ type, value });
    }

    if (identifiers.length === 0) {
      showError('Enter at least one identifier.');
      return null;
    }

    return identifiers;
  }, [identifierInputs]);

  const handleRetrieveMissingIdentifiers = useCallback(async () => {
    let result: Onramp.ComplianceIdentifierRequirements;
    try {
      result = await withReauth(retrieveMissingIdentifiers);
    } catch (error) {
      showError(
        `Failed to retrieve missing identifiers: ${errorMessage(error)}.`
      );
      return;
    }

    setMissingIdentifiersSummary(formatIdentifierRequirements(result));
    showSuccess('Missing identifiers retrieved.');
  }, [withReauth]);

  const handleSubmitIdentifiers = useCallback(async () => {
    const identifiers = buildIdentifiersRequest();
    if (!identifiers) {
      return;
    }

    let result: Onramp.SubmitIdentifiersSuccess;
    try {
      result = await withReauth((onramp) =>
        submitIdentifiers(onramp, identifiers)
      );
    } catch (error) {
      showError(`Failed to submit identifiers: ${errorMessage(error)}.`);
      return;
    }

    setSubmitIdentifiersSummary(formatSubmitIdentifiersResult(result));
    showSuccess(
      result.completed
        ? 'Identifiers submitted successfully.'
        : 'Identifiers submitted. Review the remaining requirements below.'
    );
  }, [buildIdentifiersRequest, withReauth]);

  const handlePresentUserAttestation = useCallback(async () => {
    try {
      await withReauth(presentUserAttestation);
    } catch (error) {
      if (isCanceled(error)) {
        showCanceled('User attestation canceled.');
      } else {
        showError(`Failed to attest: ${errorMessage(error)}.`);
      }
      return;
    }

    setUserAttestationStatus('confirmed');
    showSuccess('User attestation confirmed.');
  }, [withReauth]);

  const handlePresentTermsOfService = useCallback(async () => {
    let result: Onramp.PartnerTermsSuccess;
    try {
      result = await withReauth(presentTermsOfServiceIfNeeded);
    } catch (error) {
      if (isCanceled(error)) {
        showCanceled('Terms of service canceled.');
      } else {
        showError(
          `Failed to present terms of service: ${errorMessage(error)}.`
        );
      }
      return;
    }

    showSuccess(
      result.status === 'accepted'
        ? 'Terms of service accepted.'
        : 'Terms of service acceptance is not required.'
    );
  }, [withReauth]);

  const handlePresentTermsAndConditions = useCallback(async () => {
    let result: Onramp.PartnerTermsSuccess;
    try {
      result = await withReauth(presentTermsAndConditionsIfNeeded);
    } catch (error) {
      if (isCanceled(error)) {
        showCanceled('Terms and conditions canceled.');
      } else {
        showError(
          `Failed to present terms and conditions: ${errorMessage(error)}.`
        );
      }
      return;
    }

    showSuccess(
      result.status === 'accepted'
        ? 'Terms and conditions accepted.'
        : 'Terms and conditions acceptance is not required.'
    );
  }, [withReauth]);

  const handleFulfillKycRequirements = useCallback(async () => {
    let result: Onramp.FulfillKycRequirementsSuccess;
    try {
      result = await withReauth(fulfillKycRequirements);
    } catch (error) {
      if (isCanceled(error)) {
        showCanceled('Additional KYC collection canceled.');
      } else {
        showError(`Failed to fulfill additional KYC: ${errorMessage(error)}.`);
      }
      return;
    }

    switch (result.status) {
      case 'submitted':
        showSuccess('Additional KYC submitted for verification.');
        break;
      case 'pendingVerification':
        showSuccess('Additional KYC verification is pending.');
        break;
      case 'notRequired':
        showSuccess('No additional KYC is required.');
        break;
    }
  }, [withReauth]);

  const handlePresentKycVerification = useCallback(
    async (updatedAddress: Address | null) => {
      const updateAddress = kycAddressUpdate.current;
      let result: PresentKycInfoVerificationResult;
      try {
        result = await withReauth((onramp) =>
          updatedAddress != null && updateAddress != null
            ? updateAddress(updatedAddress)
            : presentKycInfoVerification(onramp)
        );
      } catch (error) {
        if (isCanceled(error)) {
          showCanceled('KYC verification cancelled, please try again.');
        } else {
          showError(`Could not verify KYC info: ${errorMessage(error)}`);
        }
        return;
      }

      if (result.status === 'confirmed') {
        kycAddressUpdate.current = null;
        setNeedsKycAddressUpdate(false);
        showSuccess('KYC information verified.');
      } else {
        // Show form to collect updated address
        kycAddressUpdate.current = result.updateAddress;
        setNeedsKycAddressUpdate(true);
      }
    },
    [withReauth]
  );

  const handleUpdatePhoneNumber = useCallback(async () => {
    if (!userInfo.phoneNumber) {
      showError('Please enter a phone number first.');
      return;
    }

    // Validate E.164 format
    const e164Regex = /^\+[1-9]\d{1,14}$/;
    if (!e164Regex.test(userInfo.phoneNumber)) {
      showError(
        'Please enter a valid phone number in E.164 format (e.g., +12125551234)'
      );
      return;
    }

    // Note: This is called before authentication, so no withReauth needed
    try {
      await updatePhoneNumber(await onrampSession(), userInfo.phoneNumber);
    } catch (error) {
      showError(`Failed to update phone number: ${errorMessage(error)}.`);
      return;
    }
    showSuccess('Phone number updated successfully!');
  }, [userInfo.phoneNumber]);

  const handleRefreshWallets = useCallback(async () => {
    if (!sessionToken || !customerId) {
      showError('Please sign in with Link first.');
      return;
    }

    setIsWalletsLoading(true);

    try {
      const result = await fetchCustomerWallets(customerId, sessionToken);
      if (!result.success) {
        await handleBackendError(result.error);
        return;
      }

      setWallets(result.data.data);
    } finally {
      setIsWalletsLoading(false);
    }
  }, [customerId, sessionToken, handleBackendError]);

  const handleDeleteWallet = useCallback(
    async (wallet: CustomerWallet) => {
      setIsWalletsLoading(true);

      try {
        try {
          await withReauth((onramp) => deleteWalletAddress(onramp, wallet.id));
        } catch (error) {
          showError(`Failed to delete wallet: ${errorMessage(error)}.`);
          return;
        }

        setWallets((currentWallets) =>
          currentWallets.filter(
            (currentWallet) => currentWallet.id !== wallet.id
          )
        );

        if (
          wallet.walletAddress.toLowerCase() === walletAddress?.toLowerCase() &&
          wallet.network === walletNetwork
        ) {
          setWalletAddress(null);
          setWalletNetwork(null);
          setWalletOwnershipChallenge(null);
          setWalletOwnershipVerified(null);
        }

        showSuccess('Wallet deleted successfully!');
      } finally {
        setIsWalletsLoading(false);
      }
    },
    [walletAddress, walletNetwork, withReauth]
  );

  const handleGetWalletOwnershipChallenge = useCallback(async () => {
    const address = walletAddress?.trim();
    const network = walletNetwork;

    if (!address || !network) {
      showError('Please register a wallet address first.');
      return;
    }

    setIsGettingWalletOwnershipChallenge(true);

    try {
      let challenge: Onramp.WalletOwnershipChallenge;
      try {
        challenge = await withReauth((onramp) =>
          getWalletOwnershipChallenge(onramp, {
            walletAddress: address,
            network,
          })
        );
      } catch (error) {
        showError(
          `Failed to get wallet ownership challenge: ${errorMessage(error)}.`
        );
        return;
      }

      setWalletOwnershipChallenge(challenge);
      setWalletOwnershipVerified(null);
      showSuccess('Wallet ownership challenge created.');
    } finally {
      setIsGettingWalletOwnershipChallenge(false);
    }
  }, [walletAddress, walletNetwork, withReauth]);

  const handleSubmitWalletOwnershipSignature = useCallback(
    async (walletOwnershipSignature: string) => {
      const challengeId = walletOwnershipChallenge?.challengeId;
      if (!challengeId) {
        showError('Please get a wallet ownership challenge first.');
        return;
      }

      const signature = walletOwnershipSignature.trim();
      if (!signature) {
        showError('Please enter a wallet ownership signature.');
        return;
      }

      setIsSubmittingWalletOwnershipSignature(true);

      try {
        let consumerWallet: Onramp.CryptoConsumerWallet;
        try {
          consumerWallet = await withReauth((onramp) =>
            submitWalletOwnershipSignature(onramp, { challengeId, signature })
          );
        } catch (error) {
          setWalletOwnershipVerified(false);
          showError(errorMessage(error));
          return;
        }

        setWalletAddress(consumerWallet.walletAddress);
        setWalletNetwork(consumerWallet.network);
        setWalletOwnershipVerified(consumerWallet.verifiedOwnership);
        showSuccess(
          `Wallet ownership verification submitted. Verified ownership: ${consumerWallet.verifiedOwnership}`
        );
      } finally {
        setIsSubmittingWalletOwnershipSignature(false);
      }
    },
    [walletOwnershipChallenge, withReauth]
  );

  const handleSourceCurrencyChange = useCallback(
    (currency: SourceCurrency) => {
      if (currency === sourceCurrency) {
        return;
      }

      setSourceCurrency(currency);
      setOnrampSessionId(null);
    },
    [sourceCurrency]
  );

  const handleKycResidenceChange = useCallback(
    (residence: KycResidence) => {
      if (residence === kycInfoInput.residence) {
        return;
      }

      const configuration = kycResidences[residence];
      setKycInfoInput((current) => ({
        ...current,
        residence,
        idNumber: '',
        addressCountry: configuration.countryCode,
        birthCountry: residence === 'EU' ? current.birthCountry : '',
        birthCity: residence === 'EU' ? current.birthCity : '',
        nationalities: residence === 'EU' ? current.nationalities : '',
      }));
      handleSourceCurrencyChange(configuration.sourceCurrency);
    },
    [handleSourceCurrencyChange, kycInfoInput.residence]
  );

  type CollectPaymentRequest =
    | { type: 'Card' }
    | { type: 'BankAccount' }
    | { type: 'CardAndBankAccount' }
    | { type: 'PlatformPay'; params: Onramp.OnrampPlatformPayParams }
    | { type: 'SamsungPay'; params: Onramp.OnrampPlatformPayParams };

  const handleCollectPaymentMethod = useCallback(
    async (request: CollectPaymentRequest) => {
      const collectPayment = (onramp: OnrampSession) => {
        switch (request.type) {
          case 'PlatformPay':
          case 'SamsungPay':
            return collectPaymentMethod(onramp, request.type, request.params);
          default:
            return collectPaymentMethod(onramp, request.type);
        }
      };

      let result: CollectPaymentMethodSuccess;
      try {
        result = await withReauth(collectPayment);
      } catch (error) {
        collectedPaymentMethod.current = null;
        if (isCanceled(error)) {
          showCanceled('Payment collection cancelled, please try again.');
        } else {
          showError(`Could not collect payment: ${errorMessage(error)}.`);
        }
        return;
      }

      collectedPaymentMethod.current = result;
      setCurrentPaymentDisplayData(result.displayData);

      // Track which payment type was actually selected (controls ACH segmented control visibility).
      setSelectedPaymentMethod(request.type);

      // If switching away from bank account, ensure UI will default to instant.
      if (result.displayData.type !== 'BankAccount') {
        setAchSettlementSpeed('instant');
      }

      if (result.kycInfo) {
        const info = result.kycInfo;
        setKycInfoInput((previous) => ({
          ...previous,
          firstName: info.firstName ?? previous.firstName,
          lastName: info.lastName ?? previous.lastName,
          addressLine1: info.address?.line1 ?? previous.addressLine1,
          addressLine2: info.address?.line2 ?? previous.addressLine2,
          addressCity: info.address?.city ?? previous.addressCity,
          addressState: info.address?.state ?? previous.addressState,
          addressPostalCode:
            info.address?.postalCode ?? previous.addressPostalCode,
          addressCountry: info.address?.country ?? previous.addressCountry,
        }));
        if (info.address) {
          const address = info.address;
          setKycUpdatedAddress((previous) => ({
            line1: address.line1 ?? previous.line1,
            line2: address.line2 ?? previous.line2,
            city: address.city ?? previous.city,
            state: address.state ?? previous.state,
            postalCode: address.postalCode ?? previous.postalCode,
            country: address.country ?? previous.country,
          }));
        }
        Alert.alert(
          'KYC Info From Platform Pay',
          formatKycInfoForAlert(result.kycInfo)
        );
      }
    },
    [withReauth]
  );

  const handleCollectCardPayment = useCallback(async () => {
    handleCollectPaymentMethod({ type: 'Card' });
  }, [handleCollectPaymentMethod]);

  const handleCollectBankAccountPayment = useCallback(async () => {
    handleCollectPaymentMethod({ type: 'BankAccount' });
  }, [handleCollectPaymentMethod]);

  const handleCollectCardAndBankAccountPayment = useCallback(async () => {
    handleCollectPaymentMethod({ type: 'CardAndBankAccount' });
  }, [handleCollectPaymentMethod]);

  const handleCollectApplePayPayment = useCallback(async () => {
    const platformPayParams: Onramp.OnrampPlatformPayParams = {
      applePay: {
        cartItems: [
          {
            label: 'Example',
            amount: '1.00',
            paymentType: PlatformPay.PaymentType.Immediate,
          },
        ],
        merchantCountryCode: 'US',
        currencyCode: sourceCurrency.toUpperCase(),
        // Optional: request these billing fields if you'd like Platform Pay to return customer KYC information.
        requiredShippingAddressFields: [
          PlatformPay.ContactField.EmailAddress,
          PlatformPay.ContactField.PhoneNumber,
        ],
        requiredBillingContactFields: [
          PlatformPay.ContactField.Name,
          PlatformPay.ContactField.PostalAddress,
        ],
      },
    };

    handleCollectPaymentMethod({
      type: 'PlatformPay',
      params: platformPayParams,
    });
  }, [handleCollectPaymentMethod, sourceCurrency]);

  const handleCollectGooglePayPayment = useCallback(async () => {
    const googlePayParams: Onramp.OnrampPlatformPayParams = {
      googlePay: {
        currencyCode: sourceCurrency.toUpperCase(),
        amount: 100,
        label: 'Example',
      },
    };

    handleCollectPaymentMethod({
      type: 'PlatformPay',
      params: googlePayParams,
    });
  }, [handleCollectPaymentMethod, sourceCurrency]);

  const handleCollectSamsungPayPayment = useCallback(async () => {
    const samsungPayParams: Onramp.OnrampPlatformPayParams = {
      samsungPay: {
        currencyCode: sourceCurrency.toUpperCase(),
        amount: 100,
        orderNumber: `rn-onramp-${Date.now()}`,
      },
    };

    handleCollectPaymentMethod({
      type: 'SamsungPay',
      params: samsungPayParams,
    });
  }, [handleCollectPaymentMethod, sourceCurrency]);

  const validateOnrampSessionParams = useCallback((): {
    isValid: boolean;
    message?: string;
  } => {
    const missingItems: string[] = [];

    if (!customerId) missingItems.push('customer authentication');
    if (!walletAddress || !walletNetwork)
      missingItems.push('wallet address registration');
    if (!currentPaymentDisplayData)
      missingItems.push('payment method selection');
    if (!cryptoPaymentToken) missingItems.push('crypto payment token creation');
    if (!sessionToken) missingItems.push('authentication token');

    if (missingItems.length === 0) {
      return { isValid: true };
    }

    let message = `Please complete the following steps first: ${missingItems.join(', ')}`;
    return { isValid: false, message };
  }, [
    customerId,
    walletAddress,
    walletNetwork,
    currentPaymentDisplayData,
    cryptoPaymentToken,
    sessionToken,
  ]);

  const handleCreateCryptoPaymentToken = useCallback(async () => {
    const collected = collectedPaymentMethod.current;
    if (collected == null) {
      showError('Please collect a payment method first.');
      return;
    }

    try {
      setCryptoPaymentToken(
        await withReauth(() => collected.createCryptoPaymentToken())
      );
    } catch (error) {
      showError(
        `Could not create crypto payment token: ${errorMessage(error)}.`
      );
    }
  }, [withReauth]);

  const handleCreateOnrampSession = useCallback(async () => {
    const validation = validateOnrampSessionParams();
    if (!validation.isValid) {
      Alert.alert('Missing Requirements', validation.message!);
      return;
    }

    setIsCreatingSession(true);

    try {
      // Get the correct destination network and currency based on wallet network
      const destinationParams = getDestinationParamsForNetwork(walletNetwork!);

      // Determine settlement speed based on payment method
      const settlementSpeed: 'instant' | 'standard' =
        selectedPaymentMethod === 'BankAccount'
          ? achSettlementSpeed
          : 'instant';

      const result = await createOnrampSession(
        cryptoPaymentToken!,
        walletAddress!,
        customerId!,
        sessionToken!,
        destinationParams.destinationNetwork,
        10.0, // sourceAmount
        sourceCurrency,
        destinationParams.destinationCurrency,
        settlementSpeed
      );

      if (result.success) {
        // Cache the session ID for checkout
        setOnrampSessionId(result.data.id);

        showSuccess(
          `Onramp Session Created: Session ID: ${result.data.id}\nClient Secret: ${result.data.client_secret.substring(0, 20)}...`
        );
      } else {
        await handleBackendError(result.error);
      }
    } catch {
      showError('Failed to create onramp session.');
    } finally {
      setIsCreatingSession(false);
    }
  }, [
    validateOnrampSessionParams,
    handleBackendError,
    cryptoPaymentToken,
    walletAddress,
    walletNetwork,
    customerId,
    sessionToken,
    achSettlementSpeed,
    selectedPaymentMethod,
    sourceCurrency,
  ]);

  const handlePerformCheckout = useCallback(async () => {
    if (!onrampSessionId || !sessionToken) {
      showError('Please create an onramp session first.');
      return;
    }

    setIsCheckingOut(true);

    try {
      let backendError: ApiError | undefined;
      try {
        await performCheckout(
          await onrampSession(),
          onrampSessionId,
          async (id) => {
            const checkoutResult = await checkout(id, sessionToken);
            if (!checkoutResult.success) {
              backendError = checkoutResult.error;
              throw new Error(checkoutResult.error.message);
            }

            return checkoutResult.data.client_secret;
          }
        );
      } catch (error) {
        if (backendError) {
          await handleBackendError(backendError);
        } else if (isCanceled(error)) {
          showCanceled('Checkout cancelled.');
        } else {
          showError(`Could not perform checkout: ${errorMessage(error)}.`);
        }
        return;
      }
      showSuccess('Checkout succeeded!');
    } catch {
      showError('Failed to complete checkout.');
    } finally {
      setIsCheckingOut(false);
    }
  }, [onrampSessionId, sessionToken, handleBackendError]);

  const handleLogOut = useCallback(async () => {
    if (!(await clearStoredSession())) return;

    try {
      await logOut(await onrampSession());
    } catch (error) {
      showError(`Could not log out: ${errorMessage(error)}.`);
      return;
    }

    navigation.replace('CryptoOnrampFlow', route.params);
    showSuccess('Logged out successfully!');
  }, [clearStoredSession, navigation, route.params]);

  useEffect(() => {
    if (session) {
      handleRefreshWallets();
    }
  }, [session, handleRefreshWallets]);

  useEffect(() => {
    let mounted = true;

    const checkPlatformPaySupport = async () => {
      try {
        const params =
          Platform.OS === 'android'
            ? { googlePay: { testEnv: true } }
            : undefined;
        const supported = await isPlatformPaySupported(params);
        if (mounted) setIsPlatformPayAvailable(!!supported);
      } catch {
        if (mounted) setIsPlatformPayAvailable(false);
      }
    };

    const checkSamsungPaySupport = async () => {
      if (Platform.OS !== 'android') return;

      try {
        const supported = await isSamsungPaySupported(await onrampSession());
        if (mounted) setIsSamsungPayAvailable(supported);
      } catch {
        if (mounted) setIsSamsungPayAvailable(false);
      }
    };

    checkPlatformPaySupport();
    checkSamsungPaySupport();

    return () => {
      mounted = false;
    };
  }, [isPlatformPaySupported]);

  useEffect(() => {
    (async () => {
      if (!linkSsoEnabled) {
        await Keychain.resetGenericPassword(sessionKeychain);
        return;
      }

      const credentials = await Keychain.getGenericPassword(sessionKeychain);
      if (credentials) {
        setStoredSession(JSON.parse(credentials.password));
      }
    })().catch(() => console.warn('Could not load the saved Onramp session.'));
  }, [linkSsoEnabled]);

  const handleSeamlessSignIn = useCallback(async () => {
    if (!linkSsoEnabled || !storedSession) return;

    setIsSeamlessSigningIn(true);
    try {
      const token = await createLinkAuthToken(storedSession.sessionToken);
      if (!token.success) {
        throw new Error(token.error.message);
      }

      await authenticateUserWithToken(
        await onrampSession(),
        token.data.link_auth_token_client_secret
      );

      setSession(storedSession);
    } catch (error) {
      if (!(await clearStoredSession())) return;

      setUserInfo((u) => ({ ...u, email: storedSession.email }));
      showError(
        `${error instanceof Error ? error.message : String(error)} Please sign in manually.`
      );
    } finally {
      setIsSeamlessSigningIn(false);
    }
  }, [linkSsoEnabled, storedSession, clearStoredSession]);

  return (
    <ScrollView accessibilityLabel="onramp-flow" style={styles.container}>
      <Collapse title="User Information" initialExpanded={true}>
        {!session ? (
          linkSsoEnabled && storedSession ? (
            <>
              <Text style={[styles.infoText, styles.previouslySignedInLabel]}>
                Previously signed in as{' '}
                <Text style={styles.boldText}>{storedSession.email}</Text>.
              </Text>
              <Button
                title={
                  isSeamlessSigningIn ? 'Signing In...' : 'Seamless Sign-In'
                }
                onPress={handleSeamlessSignIn}
                variant="primary"
                disabled={isSeamlessSigningIn}
              />
              <Button
                title="Manual Sign-In"
                onPress={clearStoredSession}
                variant="primary"
                disabled={isSeamlessSigningIn}
              />
            </>
          ) : (
            <>
              <FormField
                label="Email"
                value={userInfo.email}
                onChangeText={(text) =>
                  setUserInfo((u) => ({ ...u, email: text }))
                }
                placeholder="Email"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {!isLinkUser && (
                <Button
                  title="Verify Link User"
                  onPress={checkIsLinkUser}
                  variant="primary"
                  disabled={!email}
                />
              )}
            </>
          )
        ) : (
          <Text style={styles.authenticatedLabel}>
            Signed in as {session.email}
          </Text>
        )}
      </Collapse>

      <OnrampResponseStatusSection
        response={response}
        customerId={customerId}
        paymentDisplayData={currentPaymentDisplayData}
        cryptoPaymentToken={cryptoPaymentToken}
        sessionToken={sessionToken}
        walletAddress={walletAddress}
        walletNetwork={walletNetwork}
        onrampSessionId={onrampSessionId}
      />

      {isLinkUser && !session && (
        <>
          <PhoneNumberUpdateSection
            userInfo={userInfo}
            setUserInfo={setUserInfo}
            handleUpdatePhoneNumber={handleUpdatePhoneNumber}
          />
          <LinkAuthenticationSection
            isAuthorizing={isAuthorizing}
            handlePresentVerification={async () => {
              if (await authorizeWithLink()) {
                showSuccess('Authentication successful!');
              }
            }}
          />
        </>
      )}

      {session && (
        <>
          <View style={{ paddingHorizontal: 16 }}>
            <Button
              title="Display Static Payment Data"
              onPress={showPaymentData}
              variant="primary"
            />
          </View>
          <AttachKycInfoSection
            kycInfo={kycInfoInput}
            setKycInfo={setKycInfoInput}
            onResidenceChange={handleKycResidenceChange}
            handleAttachKycInfo={handleAttachKycInfo}
          />
          <KycRefreshSection
            needsAddressUpdate={needsKycAddressUpdate}
            updatedAddress={kycUpdatedAddress}
            setUpdatedAddress={setKycUpdatedAddress}
            onVerifyKyc={(addr) => handlePresentKycVerification(addr)}
          />
          <ComplianceIdentifiersSection
            identifierInputs={identifierInputs}
            missingIdentifiersSummary={missingIdentifiersSummary}
            submitIdentifiersSummary={submitIdentifiersSummary}
            onIdentifierTypeChange={updateIdentifierType}
            onIdentifierValueChange={updateIdentifierValue}
            onAddIdentifier={addIdentifierInput}
            onRemoveIdentifier={removeIdentifierInput}
            handleRetrieveMissingIdentifiers={handleRetrieveMissingIdentifiers}
            handleSubmitIdentifiers={handleSubmitIdentifiers}
          />
          <VerifyIdentitySection
            handleVerifyIdentity={handleVerifyIdentity}
            handlePresentUserAttestation={handlePresentUserAttestation}
            userAttestationStatus={userAttestationStatus}
            handlePresentTermsOfService={handlePresentTermsOfService}
            handlePresentTermsAndConditions={handlePresentTermsAndConditions}
            handleFulfillKycRequirements={handleFulfillKycRequirements}
          />
          <PaymentCollectionSection
            isPlatformPaySupported={isPlatformPayAvailable}
            isSamsungPaySupported={isSamsungPayAvailable}
            sourceCurrency={sourceCurrency}
            onSourceCurrencyChange={handleSourceCurrencyChange}
            handleCollectPlatformPayPayment={
              Platform.OS === 'ios'
                ? handleCollectApplePayPayment
                : handleCollectGooglePayPayment
            }
            handleCollectSamsungPayPayment={handleCollectSamsungPayPayment}
            handleCollectCardPayment={handleCollectCardPayment}
            handleCollectBankAccountPayment={handleCollectBankAccountPayment}
            handleCollectCardAndBankAccountPayment={
              handleCollectCardAndBankAccountPayment
            }
          />

          {currentPaymentDisplayData &&
            currentPaymentDisplayData?.type === 'BankAccount' && (
              <Collapse title="ACH Settlement Speed" initialExpanded={true}>
                <SegmentedControl<'instant' | 'standard'>
                  options={[
                    { value: 'instant', label: 'Instant' },
                    { value: 'standard', label: 'Standard' },
                  ]}
                  value={achSettlementSpeed}
                  onValueChange={setAchSettlementSpeed}
                />
              </Collapse>
            )}
          <CryptoOperationsSection
            cardPaymentMethod={cardPaymentMethod}
            bankAccountPaymentMethod={bankAccountPaymentMethod}
            handleCreateCryptoPaymentToken={handleCreateCryptoPaymentToken}
          />
          <RegisterWalletAddressSection
            wallets={wallets}
            isWalletsLoading={isWalletsLoading}
            onDeleteWallet={handleDeleteWallet}
            onRefreshWallets={handleRefreshWallets}
            onWalletRegistered={(address, network) => {
              setWalletAddress(address);
              setWalletNetwork(network);
              setWalletOwnershipChallenge(null);
              setWalletOwnershipVerified(null);
              handleRefreshWallets();
            }}
          />
          <WalletOwnershipSection
            challenge={walletOwnershipChallenge}
            verifiedOwnership={walletOwnershipVerified}
            canGetChallenge={!!walletAddress && !!walletNetwork}
            isGettingChallenge={isGettingWalletOwnershipChallenge}
            isSubmittingSignature={isSubmittingWalletOwnershipSignature}
            onGetChallenge={handleGetWalletOwnershipChallenge}
            onSubmitSignature={handleSubmitWalletOwnershipSignature}
          />
          <OnrampSessionCreationSection
            isCreatingSession={isCreatingSession}
            isCheckingOut={isCheckingOut}
            onrampSessionId={onrampSessionId}
            handleCreateOnrampSession={handleCreateOnrampSession}
            handlePerformCheckout={handlePerformCheckout}
            validateOnrampSessionParams={validateOnrampSessionParams}
          />
        </>
      )}

      {customerId && (
        <View style={styles.logoutContainer}>
          <Button title="Log Out" onPress={handleLogOut} variant="primary" />
        </View>
      )}

      <View style={{ height: 32 }} />
    </ScrollView>
  );
}

function buildKycInfoInput(kycInfoInput: KycInfoInput): Onramp.KycInfo | null {
  const day = normalizeOptionalString(kycInfoInput.dateOfBirthDay);
  const month = normalizeOptionalString(kycInfoInput.dateOfBirthMonth);
  const year = normalizeOptionalString(kycInfoInput.dateOfBirthYear);
  const hasAnyDateOfBirthValue = !!(day || month || year);

  if (hasAnyDateOfBirthValue && (!day || !month || !year)) {
    showError('Date of birth requires day, month, and year.');
    return null;
  }

  const result: Onramp.KycInfo = {};

  const firstName = normalizeOptionalString(kycInfoInput.firstName);
  if (firstName) {
    result.firstName = firstName;
  }

  const lastName = normalizeOptionalString(kycInfoInput.lastName);
  if (lastName) {
    result.lastName = lastName;
  }

  const idNumber = normalizeOptionalString(kycInfoInput.idNumber);
  const nationalId = kycResidences[kycInfoInput.residence].nationalId;
  if (nationalId && idNumber) {
    result.idNumber = idNumber;
    result.idType = nationalId.type;
  }

  if (hasAnyDateOfBirthValue) {
    const parsedDay = Number(day);
    const parsedMonth = Number(month);
    const parsedYear = Number(year);

    if (
      !Number.isInteger(parsedDay) ||
      !Number.isInteger(parsedMonth) ||
      !Number.isInteger(parsedYear)
    ) {
      showError('Date of birth values must be whole numbers.');
      return null;
    }

    if (
      parsedDay < 1 ||
      parsedDay > 31 ||
      parsedMonth < 1 ||
      parsedMonth > 12 ||
      parsedYear < 1
    ) {
      showError('Date of birth values are out of range.');
      return null;
    }

    result.dateOfBirth = {
      day: parsedDay,
      month: parsedMonth,
      year: parsedYear,
    };
  }

  const address: Address = {};

  const addressLine1 = normalizeOptionalString(kycInfoInput.addressLine1);
  if (addressLine1) {
    address.line1 = addressLine1;
  }

  const addressLine2 = normalizeOptionalString(kycInfoInput.addressLine2);
  if (addressLine2) {
    address.line2 = addressLine2;
  }

  const addressCity = normalizeOptionalString(kycInfoInput.addressCity);
  if (addressCity) {
    address.city = addressCity;
  }

  const addressState = normalizeOptionalString(kycInfoInput.addressState);
  if (addressState) {
    address.state = addressState;
  }

  const addressPostalCode = normalizeOptionalString(
    kycInfoInput.addressPostalCode
  );
  if (addressPostalCode) {
    address.postalCode = addressPostalCode;
  }

  const addressCountry = normalizeCountryCode(kycInfoInput.addressCountry);
  if (addressCountry) {
    address.country = addressCountry;
  }

  if (Object.keys(address).length > 0) {
    result.address = address;
  }

  if (kycInfoInput.residence === 'EU') {
    const birthCountry = normalizeCountryCode(kycInfoInput.birthCountry);
    if (birthCountry) {
      result.birthCountry = birthCountry;
    }

    const birthCity = normalizeOptionalString(kycInfoInput.birthCity);
    if (birthCity) {
      result.birthCity = birthCity;
    }

    const nationalities = normalizeCountryCodeList(kycInfoInput.nationalities);
    if (nationalities.length > 0) {
      result.nationalities = nationalities;
    }
  }

  return result;
}

function normalizeOptionalString(value: string): string | undefined {
  const normalized = value.trim();
  return normalized === '' ? undefined : normalized;
}

function normalizeCountryCode(value: string): string | undefined {
  const normalized = normalizeOptionalString(value);
  return normalized?.toUpperCase();
}

function normalizeCountryCodeList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => entry.length > 0);
}

function formatKycInfoForAlert(kycInfo: Onramp.KycInfo): string {
  const lines: string[] = [
    'Wallet details have been used to prefill the KYC and address update forms. Review them and complete any missing fields before submitting.',
    '',
  ];

  if (kycInfo.firstName) {
    lines.push(`First name: ${kycInfo.firstName}`);
  }

  if (kycInfo.lastName) {
    lines.push(`Last name: ${kycInfo.lastName}`);
  }

  if (kycInfo.address) {
    const addressLines = [
      kycInfo.address.line1,
      kycInfo.address.line2,
      [kycInfo.address.city, kycInfo.address.state, kycInfo.address.postalCode]
        .filter(Boolean)
        .join(', '),
      kycInfo.address.country,
    ].filter(Boolean);

    if (addressLines.length > 0) {
      lines.push(`Address: ${addressLines.join(', ')}`);
    }
  }

  return lines.join('\n');
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
    paddingEnd: 16, // Hack.
  },
  infoText: {},
  previouslySignedInLabel: {
    marginBottom: 8,
    textAlign: 'center',
  },
  boldText: {
    fontWeight: '700',
  },
  logoutContainer: {
    paddingStart: 16,
    paddingVertical: 16,
  },
  authenticatedLabel: {
    marginTop: 8,
    marginBottom: 12,
    color: 'green',
    fontWeight: '600',
    alignSelf: 'center',
    textAlign: 'center',
  },
});
