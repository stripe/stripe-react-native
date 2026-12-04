import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  LayoutAnimation,
  requireNativeComponent,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { checkoutPaymentElementId } from './createCheckout';
import type { CheckoutPaymentElementViewProps } from './types';

const NativeCheckoutPaymentElement = requireNativeComponent<{
  controllerId: string;
  onHeightChanged?: (event: { nativeEvent: { height: number } }) => void;
  style?: StyleProp<ViewStyle>;
}>('CheckoutPaymentElementView');

/** Preview. May be removed. */
export function CheckoutPaymentElementView({
  element,
}: CheckoutPaymentElementViewProps): React.JSX.Element {
  const controllerId = checkoutPaymentElementId(element);
  return <MeasuredElement key={controllerId} controllerId={controllerId} />;
}

function MeasuredElement({
  controllerId,
}: {
  controllerId: string;
}): React.JSX.Element {
  const [height, setHeight] = useState(1);
  const heightRef = useRef(height);
  const composedStyle = useMemo(() => [styles.element, { height }], [height]);
  const onHeightChanged = useCallback(
    (event: { nativeEvent: { height: number } }) => {
      const next = event.nativeEvent.height;
      if (typeof next !== 'number' || next === heightRef.current) {
        return;
      }
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      heightRef.current = next;
      setHeight(next);
    },
    []
  );
  return (
    <NativeCheckoutPaymentElement
      controllerId={controllerId}
      style={composedStyle}
      onHeightChanged={onHeightChanged}
    />
  );
}

const styles = StyleSheet.create({
  element: {
    width: '100%',
  },
});
