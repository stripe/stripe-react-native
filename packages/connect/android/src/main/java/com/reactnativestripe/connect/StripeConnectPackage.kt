package com.reactnativestripe.connect

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.reactnativestripesdk.NavigationBarManager
import com.reactnativestripesdk.connect.ConnectContentInsetViewManager
import com.reactnativestripesdk.connect.ConnectInlineHostManager

class StripeConnectPackage : BaseReactPackage() {
  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? = null

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(
      NavigationBarManager(),
      ConnectInlineHostManager(),
      ConnectContentInsetViewManager(),
    )

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val infos = emptyMap<String, ReactModuleInfo>()
    return ReactModuleInfoProvider { infos }
  }
}
