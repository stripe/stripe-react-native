import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as ReactNative from 'react-native';
import {
  Platform,
  StyleSheet,
  type HostComponent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { resolveClientArgs } from '@stripe/react-native-core';
import {
  acceptsEmbeddedSurfaceEvent,
  attachEmbeddedPaymentElementView,
  embeddedEmitter,
  embeddedPaymentElementViewProps,
} from './embeddedPaymentElement';
import NativeEmbeddedPaymentElementSpec from './specs/NativeEmbeddedPaymentElement';
import type {
  EmbeddedPaymentElementController,
  UseEmbeddedPaymentElementResult,
} from './types/embeddedPaymentElement';

// The spec registers EmbeddedPaymentElementView. This view passes the native
// dictionary, which is wider than the public configuration type.
const NativeEmbeddedPaymentElement =
  NativeEmbeddedPaymentElementSpec as unknown as HostComponent<{
    configuration: Record<string, unknown>;
    intentConfiguration: Record<string, unknown>;
    client?: ReturnType<typeof resolveClientArgs> | null;
    style?: StyleProp<ViewStyle>;
  }>;

function dispatchEmbeddedCommand(
  ref: object | null,
  command: string,
  args: string[] = []
): void {
  const tag = ReactNative.findNodeHandle(ref as never);
  if (typeof tag !== 'number') {
    return;
  }
  (
    ReactNative.UIManager.dispatchViewManagerCommand as unknown as (
      reactTag: number,
      commandID: string,
      commandArgs?: string[]
    ) => void
  )(tag, command, args);
}

export function EmbeddedPaymentElementView({
  element,
  style,
}: {
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult;
  style?: StyleProp<ViewStyle>;
}) {
  const bound = 'controller' in element ? element.controller : element;
  const frozenProps = useRef<{
    owner: EmbeddedPaymentElementController | null;
    props: ReturnType<typeof embeddedPaymentElementViewProps>;
  } | null>(null);
  if (frozenProps.current?.owner !== bound) {
    frozenProps.current = {
      owner: bound,
      props: bound == null ? null : embeddedPaymentElementViewProps(bound),
    };
  }
  const props = frozenProps.current.props;
  const [height, setHeight] = useState<number | undefined>();
  const nativeRef = useRef<React.ElementRef<
    typeof NativeEmbeddedPaymentElement
  > | null>(null);
  const composedStyle = useMemo(
    () => [styles.element, height == null ? null : { height }, style],
    [height, style]
  );

  useEffect(() => {
    if (bound == null) {
      return undefined;
    }
    return attachEmbeddedPaymentElementView(bound, {
      confirm: () => dispatchEmbeddedCommand(nativeRef.current, 'confirm'),
      clear: () =>
        dispatchEmbeddedCommand(nativeRef.current, 'clearPaymentOption'),
      update: (intentJson) =>
        dispatchEmbeddedCommand(nativeRef.current, 'update', [intentJson]),
    });
  }, [bound]);

  const surfaceId =
    typeof props?.configuration.confirmSurfaceId === 'string'
      ? props.configuration.confirmSurfaceId
      : undefined;

  useEffect(() => {
    const subscription = embeddedEmitter().addListener(
      'embeddedPaymentElementDidUpdateHeight',
      (payload) => {
        if (!acceptsEmbeddedSurfaceEvent(payload, surfaceId ?? '')) {
          return;
        }
        const next = payload.height;
        if (typeof next !== 'number') {
          return;
        }
        if (next > 0 || (Platform.OS === 'android' && next === 0)) {
          setHeight(next);
        }
      }
    );
    return () => subscription.remove();
  }, [surfaceId]);

  if (props == null) {
    return null;
  }

  return (
    <NativeEmbeddedPaymentElement
      ref={nativeRef}
      style={composedStyle}
      configuration={props.configuration}
      intentConfiguration={props.intentConfiguration}
      client={props.client}
    />
  );
}

const styles = StyleSheet.create({
  element: {
    width: '100%',
  },
});
