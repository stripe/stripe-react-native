package com.reactnativestripe.issuing

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager

class StripeIssuingPackage : BaseReactPackage() {
  init {
    publishIssuingApiVersion()
  }

  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? =
    if (name == StripeIssuingModule.NAME) {
      StripeIssuingModule(reactContext)
    } else {
      null
    }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val reactModule = StripeIssuingModule::class.java.getAnnotation(ReactModule::class.java)
    val info =
      ReactModuleInfo(
        reactModule?.name ?: StripeIssuingModule.NAME,
        StripeIssuingModule::class.java.name,
        true,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(info.name to info) }
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(AddToWalletButtonManager())
}
