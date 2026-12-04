import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  requireNativeComponent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { checkoutCurrencySelectorElementId } from './createCheckout';
import type { CheckoutCurrencySelectorElementViewProps } from './types';

const NativeCheckoutCurrencySelectorElement = requireNativeComponent<{
  controllerId: string;
  onHeightChanged?: (event: { nativeEvent: { height: number } }) => void;
  style?: StyleProp<ViewStyle>;
}>('CheckoutCurrencySelectorElementView');

/** Preview. May be removed. */
export function CheckoutCurrencySelectorElementView({
  element,
}: CheckoutCurrencySelectorElementViewProps): React.JSX.Element {
  const controllerId = checkoutCurrencySelectorElementId(element);
  return <MeasuredElement key={controllerId} controllerId={controllerId} />;
}

function MeasuredElement({
  controllerId,
}: {
  controllerId: string;
}): React.JSX.Element {
  const [height, setHeight] = useState(1);
  const heightRef = useRef(height);
  const composedStyle = useMemo(() => ({ height }), [height]);
  const onHeightChanged = useCallback(
    (event: { nativeEvent: { height: number } }) => {
      const next = event.nativeEvent.height;
      if (typeof next !== 'number' || next === heightRef.current) {
        return;
      }
      heightRef.current = next;
      setHeight(next);
    },
    []
  );
  return (
    <NativeCheckoutCurrencySelectorElement
      controllerId={controllerId}
      style={composedStyle}
      onHeightChanged={onHeightChanged}
    />
  );
}
