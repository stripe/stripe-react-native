package com.reactnativestripe.core

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class StripeCoreSdkPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? {
    if (name != StripeSdkModule.NAME) {
      return null
    }
    return StripeSdkModule(reactContext)
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val reactModule = StripeSdkModule::class.java.getAnnotation(ReactModule::class.java)
    val info =
      ReactModuleInfo(
        reactModule?.name ?: StripeSdkModule.NAME,
        StripeSdkModule::class.java.name,
        true,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(info.name to info) }
  }
}
