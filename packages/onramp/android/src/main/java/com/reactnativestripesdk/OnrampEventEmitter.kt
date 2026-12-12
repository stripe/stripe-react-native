package com.reactnativestripesdk

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

/** Emits the checkout client-secret request. Android delivers it on DeviceEventEmitter. */
class OnrampEventEmitter(
  private val reactApplicationContext: ReactApplicationContext,
) {
  fun emitOnCheckoutClientSecretRequested(value: ReadableMap?) {
    if (!reactApplicationContext.hasActiveReactInstance()) {
      return
    }
    try {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("onCheckoutClientSecretRequested", value)
    } catch (error: IllegalStateException) {
      if (error.message?.startsWith("Tried to access a JS module ") != true) {
        throw error
      }
    }
  }
}
