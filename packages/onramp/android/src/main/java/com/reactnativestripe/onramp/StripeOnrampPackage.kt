package com.reactnativestripe.onramp

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.reactnativestripesdk.OnrampSdkModule

private const val ONRAMP_MODULE_NAME = "OnrampSdk"

class StripeOnrampPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? =
    if (name == ONRAMP_MODULE_NAME) {
      OnrampSdkModule(reactContext)
    } else {
      null
    }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val moduleClass = OnrampSdkModule::class.java
    val reactModule = moduleClass.getAnnotation(ReactModule::class.java)
    val name = reactModule?.name ?: ONRAMP_MODULE_NAME
    val info =
      ReactModuleInfo(
        name,
        moduleClass.name,
        false,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(name to info) }
  }
}
