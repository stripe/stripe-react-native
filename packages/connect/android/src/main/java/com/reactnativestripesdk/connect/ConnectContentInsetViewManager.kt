package com.reactnativestripesdk.connect

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.viewmanagers.StripeConnectContentInsetViewManagerDelegate
import com.facebook.react.viewmanagers.StripeConnectContentInsetViewManagerInterface

@ReactModule(name = ConnectContentInsetViewManager.REACT_CLASS)
class ConnectContentInsetViewManager :
  ViewGroupManager<ConnectContentInsetView>(),
  StripeConnectContentInsetViewManagerInterface<ConnectContentInsetView> {
  private val delegate = StripeConnectContentInsetViewManagerDelegate(this)

  override fun getName() = REACT_CLASS

  override fun getDelegate() = delegate

  override fun createViewInstance(reactContext: ThemedReactContext) = ConnectContentInsetView(reactContext)

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    (super.getExportedCustomDirectEventTypeConstants() ?: mutableMapOf()).apply {
      put(
        ConnectContentInsetView.EVENT_CONTENT_INSET_CHANGE,
        mapOf("registrationName" to ConnectContentInsetView.EVENT_CONTENT_INSET_CHANGE),
      )
    }

  companion object {
    const val REACT_CLASS = "StripeConnectContentInsetView"
  }
}
