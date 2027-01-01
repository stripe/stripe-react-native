import React, { useCallback, useState, useSyncExternalStore } from 'react';
import {
  LayoutAnimation,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
// Same component as ../specs. Either import loads one copy, because Metro reads /checkout and the main entry from src.
import { NativeCheckoutPaymentElement } from '@stripe/react-native-payments';
import { checkoutElementBinding } from './binding';
import type { CheckoutPaymentElement } from './types';

/**
 * Preview. Props for `CheckoutPaymentElementView`.
 *
 * @beta
 */
export type CheckoutPaymentElementViewProps = ViewProps & {
  /** The Payment Element owned by Checkout. */
  element: CheckoutPaymentElement;
  /** Called when the native view height changes. */
  onHeightChanged?: (height: number) => void;
};

/**
 * Preview. Renders the Checkout-owned Payment Element inline and follows its
 * native height. A view whose controller was destroyed renders nothing.
 *
 * @beta
 */
export function CheckoutPaymentElementView({
  element,
  onHeightChanged,
  style,
  ...rest
}: CheckoutPaymentElementViewProps): React.JSX.Element | null {
  const binding = checkoutElementBinding(element);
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
    if (binding == null) {
      return 'absent';
    }
    return `${binding.controllerId}:${binding.destroyed ? 1 : 0}`;
  }, [binding]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  if (binding == null || snapshot === 'absent' || snapshot.endsWith(':1')) {
    return null;
  }

  return (
    <MeasuredPaymentElement
      key={binding.controllerId}
      controllerId={binding.controllerId}
      onHeightChanged={onHeightChanged}
      style={style}
      {...rest}
    />
  );
}

function MeasuredPaymentElement({
  controllerId,
  onHeightChanged,
  style,
  ...rest
}: ViewProps & {
  controllerId: string;
  onHeightChanged?: (height: number) => void;
}): React.JSX.Element {
  const [height, setHeight] = useState(1);
  return (
    <NativeCheckoutPaymentElement
      {...rest}
      controllerId={controllerId}
      style={[{ width: '100%', height }, style]}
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
        onHeightChanged?.(next);
      }}
    />
  );
}
