package com.reactnativestripe.issuing

import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.viewmanagers.StripeIssuingAddToWalletButtonManagerDelegate
import com.facebook.react.viewmanagers.StripeIssuingAddToWalletButtonManagerInterface

@ReactModule(name = AddToWalletButtonManager.NAME)
class AddToWalletButtonManager :
  SimpleViewManager<AddToWalletButtonView>(),
  StripeIssuingAddToWalletButtonManagerInterface<AddToWalletButtonView> {
  private val delegate = StripeIssuingAddToWalletButtonManagerDelegate(this)

  override fun getName(): String = NAME

  public override fun getDelegate() = delegate

  override fun createViewInstance(reactContext: ThemedReactContext): AddToWalletButtonView =
    AddToWalletButtonView(reactContext)

  override fun onDropViewInstance(view: AddToWalletButtonView) {
    view.onDropViewInstance()
    super.onDropViewInstance(view)
  }

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    mutableMapOf(
      "topCompleteAction" to mutableMapOf("registrationName" to "onCompleteAction"),
    )

  @ReactProp(name = "cardDetails")
  override fun setCardDetails(
    view: AddToWalletButtonView,
    cardDetails: Dynamic?,
  ) {
    view.setCardDetails(asMap(cardDetails))
  }

  @ReactProp(name = "ephemeralKey")
  override fun setEphemeralKey(
    view: AddToWalletButtonView,
    ephemeralKey: Dynamic?,
  ) {
    view.setEphemeralKey(ephemeralKeyJson(asMap(ephemeralKey)))
  }

  @ReactProp(name = "token")
  override fun setToken(
    view: AddToWalletButtonView,
    token: Dynamic?,
  ) {
    view.setToken(asMap(token))
  }

  @ReactProp(name = "isBounceProvisioned", defaultBoolean = false)
  override fun setIsBounceProvisioned(
    view: AddToWalletButtonView,
    value: Boolean,
  ) {
    view.setIsBounceProvisioned(value)
  }

  @ReactProp(name = "androidDisplayMode")
  override fun setAndroidDisplayMode(
    view: AddToWalletButtonView,
    value: String?,
  ) {
    view.setAndroidDisplayMode(value)
  }

  @Suppress("UNUSED_PARAMETER")
  @ReactProp(name = "iosTheme")
  override fun setIosTheme(
    view: AddToWalletButtonView,
    value: String?,
  ) = Unit

  // The ephemeral key scopes push provisioning, so Android reads no publishable key.
  @Suppress("UNUSED_PARAMETER")
  @ReactProp(name = "client")
  override fun setClient(
    view: AddToWalletButtonView,
    value: Dynamic?,
  ) = Unit

  @Suppress("UNUSED_PARAMETER")
  @ReactProp(name = "testEnv", defaultBoolean = false)
  override fun setTestEnv(
    view: AddToWalletButtonView,
    value: Boolean,
  ) = Unit

  private fun asMap(value: Dynamic?): ReadableMap? {
    if (value == null || value.isNull) {
      return null
    }
    return value.asMap()
  }

  companion object {
    const val NAME = "StripeIssuingAddToWalletButton"
  }
}
