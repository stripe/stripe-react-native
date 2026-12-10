// This is a temporary compat layer for event emitters on new arch.
// Versions before RN 0.80 crash sometimes when setting the event emitter callback.
// Remove this layer once we drop support for RN < 0.80.
package com.reactnativestripesdk

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

class EventEmitterCompat(
  private val reactApplicationContext: ReactApplicationContext,
) {
  private fun invoke(
    eventName: String,
    params: Any? = null,
  ) {
    if (!reactApplicationContext.hasActiveReactInstance()) {
      return
    }
    try {
      reactApplicationContext
        .getJSModule(
          DeviceEventManagerModule.RCTDeviceEventEmitter::class.java,
        ).emit(eventName, params)
    } catch (error: IllegalStateException) {
      if (error.message?.startsWith(JS_MODULE_ACCESS_MESSAGE_PREFIX) != true) {
        throw error
      }
    }
  }

  private companion object {
    // Prefix shared by BridgeReactContext early/late JS module access errors.
    private const val JS_MODULE_ACCESS_MESSAGE_PREFIX = "Tried to access a JS module "
  }

  fun emitOnConfirmHandlerCallback(value: ReadableMap?) {
    invoke("onConfirmHandlerCallback", value)
  }

  fun emitOnPlatformPayConfirmHandlerCallback(value: ReadableMap?) {
    invoke("onPlatformPayConfirmHandlerCallback", value)
  }

  fun emitOnConfirmationTokenHandlerCallback(value: ReadableMap?) {
    invoke("onConfirmationTokenHandlerCallback", value)
  }

  fun emitOnFinancialConnectionsEvent(value: ReadableMap?) {
    invoke("onFinancialConnectionsEvent", value)
  }

  fun emitOnCustomerAdapterFetchPaymentMethodsCallback() {
    invoke("onCustomerAdapterFetchPaymentMethodsCallback")
  }

  fun emitOnCustomerAdapterAttachPaymentMethodCallback(value: ReadableMap?) {
    invoke("onCustomerAdapterAttachPaymentMethodCallback", value)
  }

  fun emitOnCustomerAdapterDetachPaymentMethodCallback(value: ReadableMap?) {
    invoke("onCustomerAdapterDetachPaymentMethodCallback", value)
  }

  fun emitOnCustomerAdapterSetSelectedPaymentOptionCallback(value: ReadableMap?) {
    invoke("onCustomerAdapterSetSelectedPaymentOptionCallback", value)
  }

  fun emitOnCustomerAdapterFetchSelectedPaymentOptionCallback() {
    invoke("onCustomerAdapterFetchSelectedPaymentOptionCallback")
  }

  fun emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback() {
    invoke("onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback")
  }

  fun emitOnCustomerSessionProviderSetupIntentClientSecret() {
    invoke("onCustomerSessionProviderSetupIntentClientSecret")
  }

  fun emitOnCustomerSessionProviderCustomerSessionClientSecret(value: ReadableMap) {
    invoke("onCustomerSessionProviderCustomerSessionClientSecret", value)
  }

  fun emitEmbeddedPaymentElementDidUpdateHeight(value: ReadableMap?) {
    invoke("embeddedPaymentElementDidUpdateHeight", value)
  }

  fun emitEmbeddedPaymentElementDidUpdatePaymentOption(value: ReadableMap?) {
    invoke("embeddedPaymentElementDidUpdatePaymentOption", value)
  }

  fun emitEmbeddedPaymentElementFormSheetConfirmComplete(value: ReadableMap?) {
    invoke("embeddedPaymentElementFormSheetConfirmComplete", value)
  }

  fun emitEmbeddedPaymentElementRowSelectionImmediateAction() {
    invoke("embeddedPaymentElementRowSelectionImmediateAction")
  }

  fun emitEmbeddedPaymentElementLoadingFailed(value: ReadableMap?) {
    invoke("embeddedPaymentElementLoadingFailed", value)
  }

  fun emitEmbeddedPaymentElementUpdateComplete(value: ReadableMap?) {
    invoke("embeddedPaymentElementUpdateComplete", value)
  }

  fun emitOnCustomPaymentMethodConfirmHandlerCallback(value: ReadableMap?) {
    invoke("onCustomPaymentMethodConfirmHandlerCallback", value)
  }

  fun emitPaymentMethodMessagingElementDidUpdateHeight(value: ReadableMap?) {
    invoke("paymentMethodMessagingElementDidUpdateHeight", value)
  }

  fun emitPaymentMethodMessagingElementConfigureResult(value: ReadableMap?) {
    invoke("paymentMethodMessagingElementConfigureResult", value)
  }

  fun emitCheckoutServerUpdateRequested(value: ReadableMap?) {
    invoke("checkoutServerUpdateRequested", value)
  }

  fun emitCheckoutControllerDidUpdate(value: ReadableMap?) {
    invoke("checkoutControllerDidUpdate", value)
  }

  fun emitCheckoutControllerDidSelectPaymentOption(value: ReadableMap?) {
    invoke("checkoutControllerDidSelectPaymentOption", value)
  }

  fun emitCheckoutExpressCheckoutDidComplete(value: ReadableMap) {
    invoke("checkoutExpressCheckoutDidComplete", value)
  }

  fun emitOnCheckoutClientSecretRequested(value: ReadableMap?) {
    invoke("onCheckoutClientSecretRequested", value)
  }
}
