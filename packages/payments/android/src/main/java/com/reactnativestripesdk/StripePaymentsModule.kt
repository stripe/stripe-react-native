package com.reactnativestripesdk

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.annotations.ReactModule

@ReactModule(name = StripePaymentsModule.NAME)
class StripePaymentsModule(
  reactContext: ReactApplicationContext,
) : com.reactnativestripe.payments.NativeStripePaymentsModuleSpec(reactContext) {

  override fun addListener(eventType: String?) {
    // noop, iOS only
  }

  override fun removeListeners(count: Double) {
    // noop, iOS only
  }

  @ReactMethod
  override fun handleURLCallback(url: String, promise: Promise) {
    // Spec method; no URL handler is registered.
    promise.resolve(false)
  }

  companion object {
    const val NAME = com.reactnativestripe.payments.NativeStripePaymentsModuleSpec.NAME
  }
}
