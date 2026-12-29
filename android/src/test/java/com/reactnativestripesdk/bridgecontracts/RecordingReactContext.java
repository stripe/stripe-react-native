package com.reactnativestripesdk.bridgecontracts;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.EventDispatcherProvider;

/**
 * React Native 0.87's UIManagerHelper casts the context to EventDispatcherProvider. That interface
 * is internal, so only Java can add it to the harness mock.
 */
public final class RecordingReactContext {
  private RecordingReactContext() {}

  public static ReactApplicationContext create(EventDispatcher dispatcher) {
    ReactApplicationContext context =
        mock(
            ReactApplicationContext.class,
            withSettings().extraInterfaces(EventDispatcherProvider.class));
    when(((EventDispatcherProvider) context).getEventDispatcher()).thenReturn(dispatcher);
    return context;
  }
}
