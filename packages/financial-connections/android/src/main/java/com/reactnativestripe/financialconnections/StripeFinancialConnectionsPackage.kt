package com.reactnativestripe.financialconnections

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class StripeFinancialConnectionsPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? =
    if (name == StripeFinancialConnectionsModule.NAME) {
      StripeFinancialConnectionsModule(reactContext)
    } else {
      null
    }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val reactModule =
      StripeFinancialConnectionsModule::class.java.getAnnotation(ReactModule::class.java)
    val info =
      ReactModuleInfo(
        reactModule?.name ?: StripeFinancialConnectionsModule.NAME,
        StripeFinancialConnectionsModule::class.java.name,
        true,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(info.name to info) }
  }
}
