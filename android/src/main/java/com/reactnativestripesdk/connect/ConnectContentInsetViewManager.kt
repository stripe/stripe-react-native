package com.reactnativestripesdk.connect

import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewGroupManager
import com.facebook.react.uimanager.annotations.ReactProp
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

  override fun onDropViewInstance(view: ConnectContentInsetView) {
    view.detach()
    super.onDropViewInstance(view)
  }

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    (super.getExportedCustomDirectEventTypeConstants() ?: mutableMapOf()).apply {
      put(
        ConnectContentInsetView.EVENT_CONTENT_INSET_CHANGE,
        mapOf("registrationName" to ConnectContentInsetView.EVENT_CONTENT_INSET_CHANGE),
      )
      put(
        ConnectContentInsetView.EVENT_DOCUMENT_START_READY,
        mapOf("registrationName" to ConnectContentInsetView.EVENT_DOCUMENT_START_READY),
      )
    }

  @ReactProp(name = "connectJsOrigin")
  override fun setConnectJsOrigin(
    view: ConnectContentInsetView,
    value: String?,
  ) {
    view.connectJsOrigin = value
  }

  @ReactProp(name = "injectedObjectScript")
  override fun setInjectedObjectScript(
    view: ConnectContentInsetView,
    value: String?,
  ) {
    view.injectedObjectScript = value
  }

  companion object {
    const val REACT_CLASS = "StripeConnectContentInsetView"
  }
}
