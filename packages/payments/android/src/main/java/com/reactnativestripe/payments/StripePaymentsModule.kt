package com.reactnativestripe.payments

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule

@ReactModule(name = StripePaymentsModule.NAME)
class StripePaymentsModule(
  reactContext: ReactApplicationContext,
) : NativeStripePaymentsModuleSpec(reactContext) {
  override fun isAvailable(promise: Promise) {
    promise.resolve(true)
  }

  companion object {
    const val NAME = NativeStripePaymentsModuleSpec.NAME
  }
}
