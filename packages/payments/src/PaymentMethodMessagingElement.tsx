import React, {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  LayoutAnimation,
  StyleSheet,
  type HostComponent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import type { resolveClientArgs } from '@stripe/react-native-core';
import {
  messagingBinding,
  type CreatePaymentMethodMessagingOptions,
  type PaymentMethodMessagingController,
  type PaymentMethodMessagingElementAppearance,
} from './paymentMethodMessaging';
import NativePaymentMethodMessagingElementSpec from './specs/NativePaymentMethodMessagingElement';
import type { UsePaymentMethodMessagingResult } from './usePaymentMethodMessaging';

// The spec registers PaymentMethodMessagingElementView. This view passes the
// native dictionary built from the payments-package options.
const NativePaymentMethodMessagingElement =
  NativePaymentMethodMessagingElementSpec as unknown as HostComponent<{
    appearance?: PaymentMethodMessagingElementAppearance;
    client?: ReturnType<typeof resolveClientArgs> | null;
    configuration: Record<string, unknown>;
    onConfigureResult?: (
      event: NativeSyntheticEvent<{
        result?: {
          status?: string;
          message?: string;
          code?: string;
          stripeErrorCode?: string;
        };
      }>
    ) => void;
    onHeightChanged?: (
      event: NativeSyntheticEvent<{ height?: number }>
    ) => void;
    style?: StyleProp<ViewStyle>;
  }>;

function nativeConfiguration(
  options: CreatePaymentMethodMessagingOptions
): Record<string, unknown> {
  const configuration: Record<string, unknown> = {
    amount: options.amount,
    currency: options.currency,
  };
  if (options.locale != null) {
    configuration.locale = options.locale;
  }
  if (options.country != null) {
    configuration.country = options.country;
  }
  if (options.paymentMethodTypes != null) {
    configuration.paymentMethodTypes = options.paymentMethodTypes;
  }
  return configuration;
}

function controllerFrom(
  element: UsePaymentMethodMessagingResult | PaymentMethodMessagingController
): PaymentMethodMessagingController | null {
  if ('reload' in element) {
    return element.controller;
  }
  return element;
}

/** Preview. May be removed. */
export type PaymentMethodMessagingElementProps = ViewProps & {
  element: UsePaymentMethodMessagingResult | PaymentMethodMessagingController;
  appearance?: PaymentMethodMessagingElementAppearance;
};

/** Preview. May be removed. */
export function PaymentMethodMessagingElement({
  element,
  appearance,
  style,
  ...rest
}: PaymentMethodMessagingElementProps): React.JSX.Element | null {
  const binding = messagingBinding(element);
  const controller = controllerFrom(element);
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (binding == null) {
        return () => undefined;
      }
      return binding.subscribe(onStoreChange);
    },
    [binding]
  );
  const getSnapshot = useCallback(() => {
    if (binding == null || controller == null) {
      return 'absent';
    }
    const removed = controller.status === 'destroyed' ? 1 : 0;
    return `${binding.generation}:${removed}`;
  }, [binding, controller]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  if (
    binding == null ||
    controller == null ||
    snapshot === 'absent' ||
    snapshot.endsWith(':1')
  ) {
    return null;
  }

  return (
    <MeasuredElement
      binding={binding}
      appearance={appearance}
      style={style}
      {...rest}
    />
  );
}

function MeasuredElement({
  binding,
  appearance,
  style,
  ...rest
}: ViewProps & {
  binding: NonNullable<ReturnType<typeof messagingBinding>>;
  appearance?: PaymentMethodMessagingElementAppearance;
}): React.JSX.Element {
  const generation = binding.generation;
  const [trackedGeneration, setTrackedGeneration] = useState(generation);
  const [height, setHeight] = useState<number | undefined>(undefined);
  if (trackedGeneration !== generation) {
    setTrackedGeneration(generation);
    setHeight(undefined);
  }
  const configuration = useMemo(
    () => nativeConfiguration(binding.options),
    [binding.options]
  );

  return (
    <NativePaymentMethodMessagingElement
      {...rest}
      appearance={appearance}
      client={binding.client}
      configuration={configuration}
      style={[styles.element, height == null ? null : { height }, style]}
      onConfigureResult={(event) => {
        const result = event.nativeEvent.result;
        if (result == null) {
          return;
        }
        binding.applyNativeResult(result);
      }}
      onHeightChanged={(event) => {
        const next = event.nativeEvent.height;
        if (typeof next !== 'number' || next === height) {
          return;
        }
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setHeight(next);
      }}
    />
  );
}

const styles = StyleSheet.create({
  element: {
    width: '100%',
  },
});
