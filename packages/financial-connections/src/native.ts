import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
  type EmitterSubscription,
} from 'react-native';
import type { Spec } from './specs/NativeStripeFinancialConnectionsModule';
import type { FinancialConnectionsEvent } from './types';
import type {
  PaymentIntent,
  SetupIntent,
  Session,
  BankAccountToken,
} from './types';

const NATIVE_MODULE_NAME = 'StripeFinancialConnections';

const FINANCIAL_CONNECTIONS_EVENT = 'onFinancialConnectionsEvent';

export type NativeEnvelope = {
  error?: unknown;
  session?: Session;
  token?: BankAccountToken | null;
  paymentIntent?: PaymentIntent.Result;
  setupIntent?: SetupIntent.Result;
} | null;

export type NativeFinancialConnections = Spec;

type EventSource = {
  addListener(
    event: string,
    handler: (payload: FinancialConnectionsEvent) => void
  ): EmitterSubscription;
};

let iosEmitter: InstanceType<typeof NativeEventEmitter> | null = null;

export function getNativeFinancialConnections(): NativeFinancialConnections {
  return TurboModuleRegistry.getEnforcing<Spec>(NATIVE_MODULE_NAME);
}

function eventSource(): EventSource {
  if (Platform.OS === 'ios') {
    if (iosEmitter == null) {
      iosEmitter = new NativeEventEmitter(getNativeFinancialConnections());
    }
    return iosEmitter as unknown as EventSource;
  }
  return DeviceEventEmitter;
}

export function subscribeFinancialConnectionsEvents(
  onEvent: ((event: FinancialConnectionsEvent) => void) | undefined
): () => void {
  if (onEvent == null) {
    return () => undefined;
  }
  const subscription = eventSource().addListener(
    FINANCIAL_CONNECTIONS_EVENT,
    onEvent
  );
  return () => {
    subscription.remove();
  };
}
