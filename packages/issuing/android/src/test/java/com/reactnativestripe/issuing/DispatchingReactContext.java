package com.reactnativestripe.issuing;

import android.content.Context;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.uimanager.events.BatchEventDispatchedListener;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.EventDispatcherListener;
import com.facebook.react.uimanager.events.EventDispatcherProvider;
import java.util.ArrayList;
import java.util.List;

// Java because EventDispatcherProvider is Kotlin-internal to React Native.
class DispatchingReactContext extends BridgeReactContext implements EventDispatcherProvider {
  final List<Event<?>> events = new ArrayList<>();

  private final EventDispatcher dispatcher =
      new EventDispatcher() {
        @Override
        public void dispatchEvent(Event<?> event) {
          events.add(event);
        }

        @Override
        public void dispatchAllEvents() {}

        @Override
        public void addListener(EventDispatcherListener listener) {}

        @Override
        public void removeListener(EventDispatcherListener listener) {}

        @Override
        public void addBatchEventDispatchedListener(BatchEventDispatchedListener listener) {}

        @Override
        public void removeBatchEventDispatchedListener(BatchEventDispatchedListener listener) {}

        @Override
        public void onCatalystInstanceDestroyed() {}
      };

  DispatchingReactContext(Context context) {
    super(context);
  }

  @Override
  public boolean isBridgeless() {
    return true;
  }

  @Override
  public EventDispatcher getEventDispatcher() {
    return dispatcher;
  }
}
