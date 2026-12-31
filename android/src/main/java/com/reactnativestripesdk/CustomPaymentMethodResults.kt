package com.reactnativestripesdk

import com.facebook.react.bridge.ReadableMap
import com.stripe.android.paymentelement.CustomPaymentMethodResult

internal fun customPaymentMethodResultFromJs(resultFromJs: ReadableMap): CustomPaymentMethodResult {
  val status = resultFromJs.getString("status")
  return when (status) {
    "completed" ->
      CustomPaymentMethodResult.completed()
    "canceled" ->
      CustomPaymentMethodResult.canceled()
    "failed" -> {
      val errMsg = resultFromJs.getString("error") ?: "Custom payment failed"
      CustomPaymentMethodResult.failed(displayMessage = errMsg)
    }
    else ->
      CustomPaymentMethodResult.failed(displayMessage = "Unknown status")
  }
}

internal fun customPaymentMethodResultFromFailure(error: CallbackRegistryException): CustomPaymentMethodResult =
  CustomPaymentMethodResult.failed(
    displayMessage = error.message ?: "Custom payment failed",
  )
