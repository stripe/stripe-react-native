package com.reactnativestripesdk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.reactnativestripesdk.utils.PaymentSheetErrorType
import com.reactnativestripesdk.utils.PromiseViewModel
import com.reactnativestripesdk.utils.createError
import com.reactnativestripesdk.utils.createResult
import com.stripe.android.paymentsheet.PaymentOptionResultCallback
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.PaymentSheetResultCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

internal fun PaymentSheetManager.matchesLoadedSheetId(sheetId: String?): Boolean = loadedSheetId == sheetId

internal fun PaymentSheetManager.buildPaymentSheetResultCallback(
  viewModel: PromiseViewModel,
): PaymentSheetResultCallback =
  PaymentSheetResultCallback { paymentResult ->
    val timedOut = paymentSheetTimedOut
    paymentSheetTimedOut = false
    // The timeout can run out while the sheet is closing after a completed payment.
    if (timedOut && paymentResult !is PaymentSheetResult.Completed) {
      resolvePaymentResult(
        viewModel,
        createError(PaymentSheetErrorType.Timeout.toString(), "The payment has timed out"),
      )
    } else {
      when (paymentResult) {
        is PaymentSheetResult.Canceled -> {
          resolvePaymentResult(
            viewModel,
            createError(
              PaymentSheetErrorType.Canceled.toString(),
              "The payment flow has been canceled",
            ),
          )
        }

        is PaymentSheetResult.Failed -> {
          resolvePaymentResult(
            viewModel,
            createError(PaymentSheetErrorType.Failed.toString(), paymentResult.error),
          )
        }

        is PaymentSheetResult.Completed -> {
          resolvePaymentResult(viewModel, Arguments.createMap())
        }
      }
    }
  }

internal fun PaymentSheetManager.buildPaymentOptionCallback(
  viewModel: PromiseViewModel,
): PaymentOptionResultCallback {
  return PaymentOptionResultCallback { paymentOptionResult ->
    if (paymentSheetTimedOut && paymentOptionResult.didCancel) {
      paymentSheetTimedOut = false
      resolvePromise(
        viewModel,
        createError(PaymentSheetErrorType.Timeout.toString(), "The payment has timed out"),
      )
      return@PaymentOptionResultCallback
    }
    paymentOptionResult.paymentOption?.let { paymentOption ->
      paymentSheetTimedOut = false
      // Convert drawable to bitmap asynchronously to avoid shared state issues
      CoroutineScope(Dispatchers.Default).launch {
        val imageString =
          try {
            convertDrawableToBase64(paymentOption.icon())
          } catch (_: Exception) {
            ""
          }

        val option: WritableMap = Arguments.createMap()
        option.putString("label", paymentOption.label)
        option.putString("image", imageString)
        val additionalFields: Map<String, Any> = mapOf("didCancel" to paymentOptionResult.didCancel)
        val result = createResult("paymentOption", option, additionalFields)
        resolvePromise(viewModel, result)
      }
    } ?: run {
      val result =
        if (paymentSheetTimedOut) {
          paymentSheetTimedOut = false
          createError(PaymentSheetErrorType.Timeout.toString(), "The payment has timed out")
        } else {
          createError(
            PaymentSheetErrorType.Canceled.toString(),
            "The payment option selection flow has been canceled",
          )
        }
      resolvePromise(viewModel, result)
    }
  }
}
