package com.reactnativestripe.onramp

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.reactnativestripesdk.OnrampSdkModule

class StripeOnrampPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? =
    if (name == NativeOnrampSdkModuleSpec.NAME) {
      OnrampSdkModule(reactContext)
    } else {
      null
    }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val moduleClass = OnrampSdkModule::class.java
    val reactModule = moduleClass.getAnnotation(ReactModule::class.java)
    val info =
      ReactModuleInfo(
        reactModule?.name ?: NativeOnrampSdkModuleSpec.NAME,
        moduleClass.name,
        true,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(info.name to info) }
  }
}
