package com.reactnativestripe.core

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReadableMap

/**
 * Handwritten spec: codegen does not run for this package yet.
 */
abstract class NativeStripeCoreSdkModuleSpec(
  context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context) {
  companion object {
    const val NAME: String = "StripeSdk"
  }

  override fun getName(): String = NAME

  open fun getTypedExportedConstants(): MutableMap<String, Any> = mutableMapOf()

  abstract fun initialise(
    params: ReadableMap,
    promise: Promise,
  )
}
