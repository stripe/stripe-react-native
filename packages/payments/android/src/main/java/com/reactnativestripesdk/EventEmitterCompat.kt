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
    try {
      reactApplicationContext
        .getJSModule(
          DeviceEventManagerModule.RCTDeviceEventEmitter::class.java,
        ).emit(eventName, params)
    } catch (error: IllegalStateException) {
      if (error.message != JS_MODULE_DESTROYED_MESSAGE) {
        throw error
      }
    }
  }

  private companion object {
    // BridgeReactContext throws this after the instance is destroyed. The
    // "not fully set up" error shares the "Tried to access a JS module" prefix
    // and must still propagate. An inactive bridgeless context is not destroyed
    // and still goes through getJSModule, which queues the event.
    private const val JS_MODULE_DESTROYED_MESSAGE =
      "Tried to access a JS module after the React instance was destroyed."
  }

  fun emitOnConfirmHandlerCallback(value: ReadableMap?) {
    invoke("onConfirmHandlerCallback", value)
  }

  fun emitOnConfirmationTokenHandlerCallback(value: ReadableMap?) {
    invoke("onConfirmationTokenHandlerCallback", value)
  }

  fun emitOnFinancialConnectionsEvent(value: ReadableMap?) {
    invoke("onFinancialConnectionsEvent", value)
  }

  fun emitOnCustomerAdapterFetchPaymentMethodsCallback(value: ReadableMap) {
    invoke("onCustomerAdapterFetchPaymentMethodsCallback", value)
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

  fun emitOnCustomerAdapterFetchSelectedPaymentOptionCallback(value: ReadableMap) {
    invoke("onCustomerAdapterFetchSelectedPaymentOptionCallback", value)
  }

  fun emitOnCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback(value: ReadableMap) {
    invoke("onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback", value)
  }

  fun emitOnCustomerSessionProviderSetupIntentClientSecret(value: ReadableMap) {
    invoke("onCustomerSessionProviderSetupIntentClientSecret", value)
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

  fun emitEmbeddedPaymentElementRowSelectionImmediateAction(value: ReadableMap? = null) {
    invoke("embeddedPaymentElementRowSelectionImmediateAction", value)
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
