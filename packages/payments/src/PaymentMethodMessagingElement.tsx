import React, { useCallback, useState, useSyncExternalStore } from 'react';
import {
  LayoutAnimation,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
import type { PaymentMethodMessagingElementAppearance } from '@stripe/stripe-react-native';
import {
  messagingBinding,
  type PaymentMethodMessagingController,
} from './paymentMethodMessaging';
import type { UsePaymentMethodMessagingResult } from './usePaymentMethodMessaging';
import NativePaymentMethodMessagingElement from './specs/NativePaymentMethodMessagingElement';

function controllerFrom(
  element: PaymentMethodMessagingController | UsePaymentMethodMessagingResult
): PaymentMethodMessagingController | null {
  if ('reload' in element) {
    return element.controller;
  }
  return element;
}

/**
 * Preview. Props for `PaymentMethodMessagingElement`.
 *
 * @beta
 */
export type PaymentMethodMessagingElementProps = ViewProps & {
  element: PaymentMethodMessagingController | UsePaymentMethodMessagingResult;
  appearance?: PaymentMethodMessagingElementAppearance;
};

/**
 * Preview. Payment Method Messaging Element. Pass a controller from `createPaymentMethodMessaging` or the result of `usePaymentMethodMessaging`. The native messaging view does not take a per-call client yet, so the element runs on the installed client, even when the controller was created with another one: mount a root `StripeClientProvider` or call `installStripeClient` before mounting it. Native results set the controller `status` and `error`. `update` makes this mounted element load messaging again, even with the same options. `destroy` unmounts it.
 *
 * @beta
 */
export function PaymentMethodMessagingElement({
  element,
  appearance,
  style,
  ...rest
}: PaymentMethodMessagingElementProps): React.JSX.Element | null {
  const controller = controllerFrom(element);
  const binding = messagingBinding(controller);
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
    return `${binding.id}:${binding.generation}:${removed}`;
  }, [binding, controller]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  if (binding == null || snapshot === 'absent' || snapshot.endsWith(':1')) {
    return null;
  }

  return (
    <MeasuredElement
      key={binding.id}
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
  const [height, setHeight] = useState<number | undefined>(undefined);
  const generation = binding.generation;
  // Native skips an equal configuration and ignores `revision`, so this makes
  // every `update` reload, even with equal options.
  const configuration = { ...binding.options, revision: generation };

  return (
    <NativePaymentMethodMessagingElement
      {...rest}
      appearance={appearance}
      configuration={configuration}
      style={[elementStyle, height == null ? null : { height }, style]}
      onConfigureResult={(
        event: NativeSyntheticEvent<{
          result?: {
            status?: string;
            message?: string;
            code?: string;
          };
        }>
      ) => {
        const result = event.nativeEvent.result;
        if (result == null) {
          return;
        }
        binding.applyNativeResult(result, generation);
      }}
      onHeightChanged={(
        event: NativeSyntheticEvent<{
          height?: number;
        }>
      ) => {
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

const elementStyle = { width: '100%' as const };
