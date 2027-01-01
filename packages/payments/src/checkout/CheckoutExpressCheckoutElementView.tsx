import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { type NativeSyntheticEvent, type ViewProps } from 'react-native';
// Same component as ../specs. Either import loads one copy, because Metro reads /checkout and the main entry from src.
import { NativeCheckoutExpressCheckoutElement } from '@stripe/react-native-payments';
import { checkoutExpressElementBinding } from './binding';
import type { CheckoutExpressCheckoutElement } from './types';

/**
 * Preview. Props for `CheckoutExpressCheckoutElementView`.
 *
 * @beta
 */
export type CheckoutExpressCheckoutElementViewProps = ViewProps & {
  /** The Express Checkout Element owned by Checkout. */
  element: CheckoutExpressCheckoutElement;
  /** Called when the native view height changes. */
  onHeightChanged?: (height: number) => void;
};

/**
 * Preview. Renders the Checkout-owned Express Checkout Element inline and
 * follows its native height. A view whose controller was destroyed renders
 * nothing.
 *
 * @beta
 */
export function CheckoutExpressCheckoutElementView({
  element,
  onHeightChanged,
  style,
  ...rest
}: CheckoutExpressCheckoutElementViewProps): React.JSX.Element | null {
  const binding = checkoutExpressElementBinding(element);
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
    <MeasuredExpressCheckout
      key={binding.controllerId}
      controllerId={binding.controllerId}
      onHeightChanged={onHeightChanged}
      style={style}
      {...rest}
    />
  );
}

function MeasuredExpressCheckout({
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
    <NativeCheckoutExpressCheckoutElement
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
        setHeight(next);
        onHeightChanged?.(next);
      }}
    />
  );
}
