import { CanceledError } from '@stripe/react-native-core';
import * as Onramp from '@stripe/react-native-onramp';
import { Alert } from 'react-native';

export function getDefaultAddressForNetwork(
  cryptoNetwork: Onramp.CryptoNetwork
): string {
  switch (cryptoNetwork) {
    case Onramp.CryptoNetwork.ethereum:
    case Onramp.CryptoNetwork.polygon:
    case Onramp.CryptoNetwork.avalanche:
    case Onramp.CryptoNetwork.base:
    case Onramp.CryptoNetwork.optimism:
    case Onramp.CryptoNetwork.worldchain:
    case Onramp.CryptoNetwork.tempo:
      return '0x742d35Cc6634C0532925a3b844Bc454e4438f44e';
    case Onramp.CryptoNetwork.solana:
      return '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
    case Onramp.CryptoNetwork.bitcoin:
      return '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
    case Onramp.CryptoNetwork.stellar:
      return 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37';
    case Onramp.CryptoNetwork.aptos:
      return '0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b';
    case Onramp.CryptoNetwork.xrpl:
      return 'rN7n7otQDd6FczFgLdSqtcsAUxDkw6fzRH';
    case Onramp.CryptoNetwork.sui:
      return '0x7b3a4f4f8d4d6c0f5d9e4f12a5c9b3e1d4a7f8c2b6e1a9d0c3f4b5a6d7e8f90';
    default:
      return '0x742d35Cc6634C0532925a3b844Bc454e4438f44e';
  }
}

export function getDestinationParamsForNetwork(network: Onramp.CryptoNetwork): {
  destinationNetwork: string;
  destinationCurrency: string;
} {
  switch (network) {
    case Onramp.CryptoNetwork.ethereum:
      return { destinationNetwork: 'ethereum', destinationCurrency: 'eth' };
    case Onramp.CryptoNetwork.polygon:
      return { destinationNetwork: 'polygon', destinationCurrency: 'eth' };
    case Onramp.CryptoNetwork.avalanche:
      return { destinationNetwork: 'avalanche', destinationCurrency: 'avax' };
    case Onramp.CryptoNetwork.base:
      return { destinationNetwork: 'base', destinationCurrency: 'eth' };
    case Onramp.CryptoNetwork.optimism:
      return { destinationNetwork: 'optimism', destinationCurrency: 'eth' };
    case Onramp.CryptoNetwork.worldchain:
      return { destinationNetwork: 'worldchain', destinationCurrency: 'eth' };
    case Onramp.CryptoNetwork.solana:
      return { destinationNetwork: 'solana', destinationCurrency: 'sol' };
    case Onramp.CryptoNetwork.bitcoin:
      return { destinationNetwork: 'bitcoin', destinationCurrency: 'btc' };
    case Onramp.CryptoNetwork.stellar:
      return { destinationNetwork: 'stellar', destinationCurrency: 'xlm' };
    case Onramp.CryptoNetwork.aptos:
      return { destinationNetwork: 'aptos', destinationCurrency: 'apt' };
    case Onramp.CryptoNetwork.xrpl:
      return { destinationNetwork: 'xrpl', destinationCurrency: 'xrp' };
    case Onramp.CryptoNetwork.sui:
      return { destinationNetwork: 'sui', destinationCurrency: 'sui' };
    case Onramp.CryptoNetwork.tempo:
      return { destinationNetwork: 'tempo', destinationCurrency: 'usdc' };
    default:
      return { destinationNetwork: 'ethereum', destinationCurrency: 'eth' };
  }
}

type IdentifierRequirementsSummary = {
  identifiers: Onramp.ComplianceIdentifierRequirement[];
  alternatives: Onramp.ComplianceIdentifierAlternativeGroup[];
  carfTinRequired: boolean;
};

type SubmitIdentifiersSummary = IdentifierRequirementsSummary & {
  completed: boolean;
  invalidIdentifiers: Onramp.ComplianceIdentifierType[];
};

export function formatIdentifierRequirements(
  requirements: IdentifierRequirementsSummary
): string {
  return [
    `Identifiers: ${formatIdentifierRequirementList(requirements.identifiers)}`,
    `Alternatives: ${formatIdentifierAlternativeGroups(requirements.alternatives)}`,
    `CARF TIN required: ${String(requirements.carfTinRequired)}`,
  ].join('\n');
}

export function formatSubmitIdentifiersResult(
  result: SubmitIdentifiersSummary
): string {
  return [
    `Completed: ${String(result.completed)}`,
    `Identifiers: ${formatIdentifierRequirementList(result.identifiers)}`,
    `Alternatives: ${formatIdentifierAlternativeGroups(result.alternatives)}`,
    `CARF TIN required: ${String(result.carfTinRequired)}`,
    `Invalid identifiers: ${formatIdentifierTypeList(result.invalidIdentifiers)}`,
  ].join('\n');
}

function formatIdentifierRequirementList(
  identifiers: Onramp.ComplianceIdentifierRequirement[]
): string {
  if (identifiers.length === 0) {
    return 'None';
  }

  return identifiers
    .map((identifier) => `${identifier.regulation}: ${identifier.type}`)
    .join('\n');
}

function formatIdentifierAlternativeGroups(
  alternatives: Onramp.ComplianceIdentifierAlternativeGroup[]
): string {
  if (alternatives.length === 0) {
    return 'None';
  }

  return alternatives
    .map(
      (alternative) =>
        `${formatIdentifierTypeList(alternative.originalMissingIdentifiers)} -> ${formatIdentifierTypeList(alternative.alternativeMissingIdentifiers)}`
    )
    .join('\n');
}

function formatIdentifierTypeList(
  identifiers: Onramp.ComplianceIdentifierType[]
): string {
  return identifiers.length > 0 ? identifiers.join(', ') : 'None';
}

const showAlert = (title: string, message: string) => {
  Alert.alert(title, message);
};

export const showError = (message: string) => showAlert('Error', message);
export const showSuccess = (message: string) => showAlert('Success', message);
export const showCanceled = (message: string) => showAlert('Canceled', message);

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
export const isCanceled = (error: unknown) => error instanceof CanceledError;
