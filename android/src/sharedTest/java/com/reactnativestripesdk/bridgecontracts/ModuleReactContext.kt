package com.reactnativestripesdk.bridgecontracts

import com.facebook.react.bridge.BridgeReactContext
import com.facebook.react.bridge.NativeModule
import org.robolectric.RuntimeEnvironment

/** ReactNativeCustomerAdapter looks StripePaymentsModule up from its context, which needs a CatalystInstance. */
internal class ModuleReactContext : BridgeReactContext(RuntimeEnvironment.getApplication()) {
  var module: NativeModule? = null

  @Suppress("UNCHECKED_CAST")
  override fun <T : NativeModule> getNativeModule(nativeModuleInterface: Class<T>): T? = module as T?
}
