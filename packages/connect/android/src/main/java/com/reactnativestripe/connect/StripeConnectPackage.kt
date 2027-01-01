package com.reactnativestripe.connect

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.reactnativestripesdk.NavigationBarManager
import com.reactnativestripesdk.StripeConnectModule
import com.reactnativestripesdk.connect.ConnectContentInsetViewManager
import com.reactnativestripesdk.connect.ConnectInlineHostManager

class StripeConnectPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? =
    if (name == StripeConnectModule.NAME) {
      StripeConnectModule(reactContext)
    } else {
      null
    }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(
      NavigationBarManager(),
      ConnectInlineHostManager(),
      ConnectContentInsetViewManager(),
    )

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val reactModule = StripeConnectModule::class.java.getAnnotation(ReactModule::class.java)
    val info =
      ReactModuleInfo(
        reactModule?.name ?: StripeConnectModule.NAME,
        StripeConnectModule::class.java.name,
        false,
        reactModule?.needsEagerInit ?: false,
        reactModule?.isCxxModule ?: false,
        true,
      )
    return ReactModuleInfoProvider { mapOf(info.name to info) }
  }
}
