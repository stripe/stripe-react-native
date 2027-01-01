import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type ViewProps } from 'react-native';
import NativeEmbeddedPaymentElement, {
  Commands,
} from './specs/NativeEmbeddedPaymentElement';
import {
  embeddedPaymentElementBinding,
  type EmbeddedPaymentElementController,
} from './embeddedPaymentElement';
import type { UseEmbeddedPaymentElementResult } from './useEmbeddedPaymentElement';

function controllerFrom(
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult
): EmbeddedPaymentElementController | null {
  if ('reload' in element) {
    return element.controller;
  }
  return element;
}

export type EmbeddedPaymentElementViewProps = ViewProps & {
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult;
};

/**
 * Renders the native Embedded Payment Element for a controller from
 * `createEmbeddedPaymentElement` or `useEmbeddedPaymentElement`. The view is
 * keyed by the controller id, so one native view never changes its id.
 * Later intent changes go through `update`, not through a new prop.
 */
export function EmbeddedPaymentElementView({
  element,
  style,
  ...rest
}: EmbeddedPaymentElementViewProps): React.JSX.Element | null {
  const controller = controllerFrom(element);
  const binding = embeddedPaymentElementBinding(controller);
  const viewRef =
    useRef<React.ElementRef<typeof NativeEmbeddedPaymentElement>>(null);
  const [, setTick] = useState(0);
  const nativeProps = useMemo(() => {
    if (binding == null) {
      return null;
    }
    return {
      configuration: binding.configuration,
      intentConfiguration: binding.intentConfiguration,
    };
    // Freeze the first configuration and intent for this controller id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binding?.confirmSurfaceId]);

  useEffect(() => {
    if (binding == null) {
      return;
    }
    return binding.subscribe(() => {
      setTick((value) => value + 1);
    });
  }, [binding]);

  useEffect(() => {
    if (binding == null) {
      return;
    }
    const view = viewRef.current;
    if (view == null) {
      return;
    }
    binding.attachView({
      confirm: () => Commands.confirm(view),
      clearPaymentOption: () => Commands.clearPaymentOption(view),
      update: (json) => Commands.update(view, json),
    });
    return () => {
      binding.attachView(null);
    };
  }, [binding]);

  if (
    binding == null ||
    nativeProps == null ||
    controller?.status === 'destroyed'
  ) {
    return null;
  }

  const height = binding.height();
  return (
    <NativeEmbeddedPaymentElement
      key={binding.confirmSurfaceId}
      ref={viewRef}
      {...rest}
      configuration={nativeProps.configuration as never}
      intentConfiguration={nativeProps.intentConfiguration as never}
      style={[elementStyle, height == null ? null : { height }, style]}
    />
  );
}

const elementStyle = { width: '100%' as const };
