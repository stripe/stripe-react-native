package com.reactnativestripesdk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.reactnativestripesdk.utils.mapFromConfirmationToken
import com.reactnativestripesdk.utils.mapFromPaymentMethod
import com.stripe.android.paymentelement.CreateIntentWithConfirmationTokenCallback
import com.stripe.android.paymentsheet.CreateIntentCallback
import com.stripe.android.paymentsheet.CreateIntentResult
import java.util.UUID

internal fun paymentSheetConfirmationTokenCreationCallback(
  context: ReactApplicationContext,
): CreateIntentWithConfirmationTokenCallback {
  return CreateIntentWithConfirmationTokenCallback { confirmationToken ->
    val stripeSdkModule =
      runCatching { context.getNativeModule(StripePaymentsModule::class.java) }.getOrNull()
    if (stripeSdkModule == null) {
      return@CreateIntentWithConfirmationTokenCallback missingPaymentsModuleResult()
    }
    val requestId = UUID.randomUUID().toString()
    val params =
      Arguments.createMap().apply {
        putMap("confirmationToken", mapFromConfirmationToken(confirmationToken))
        putString("requestId", requestId)
        putString("source", "paymentSheet")
      }
    val pending = stripeSdkModule.paymentSheetConfirmationTokenCreationResults.begin(requestId)
    val resultFromJavascript =
      try {
        stripeSdkModule.eventEmitter.emitOnConfirmationTokenHandlerCallback(params)
        pending.await()
      } catch (error: CallbackRegistryException) {
        return@CreateIntentWithConfirmationTokenCallback CreateIntentResult.Failure(
          cause = error,
          displayMessage = error.message ?: PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE,
        )
      } finally {
        stripeSdkModule.paymentSheetConfirmationTokenCreationResults.fail(
          requestId,
          PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE,
        )
      }

    paymentSheetIntentResult(resultFromJavascript)
  }
}

internal fun paymentSheetIntentCreationCallback(
  context: ReactApplicationContext,
): CreateIntentCallback {
  return CreateIntentCallback { paymentMethod, shouldSavePaymentMethod ->
    val stripeSdkModule =
      runCatching { context.getNativeModule(StripePaymentsModule::class.java) }.getOrNull()
    if (stripeSdkModule == null) {
      return@CreateIntentCallback missingPaymentsModuleResult()
    }
    val requestId = UUID.randomUUID().toString()
    val params =
      Arguments.createMap().apply {
        putMap("paymentMethod", mapFromPaymentMethod(paymentMethod))
        putBoolean("shouldSavePaymentMethod", shouldSavePaymentMethod)
        putString("requestId", requestId)
        putString("source", "paymentSheet")
      }
    val pending = stripeSdkModule.paymentSheetIntentCreationResults.begin(requestId)
    val resultFromJavascript =
      try {
        stripeSdkModule.eventEmitter.emitOnConfirmHandlerCallback(params)
        pending.await()
      } catch (error: CallbackRegistryException) {
        return@CreateIntentCallback CreateIntentResult.Failure(
          cause = error,
          displayMessage = error.message ?: PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE,
        )
      } finally {
        stripeSdkModule.paymentSheetIntentCreationResults.fail(
          requestId,
          PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE,
        )
      }

    paymentSheetIntentResult(resultFromJavascript)
  }
}

internal fun failPaymentSheetConfirmWaiters(
  context: ReactApplicationContext,
  message: String,
) {
  val module =
    runCatching { context.getNativeModule(StripePaymentsModule::class.java) }.getOrNull() ?: return
  module.paymentSheetIntentCreationResults.failAll(message)
  module.paymentSheetConfirmationTokenCreationResults.failAll(message)
}

private fun missingPaymentsModuleResult(): CreateIntentResult.Failure =
  CreateIntentResult.Failure(
    cause = IllegalStateException(PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE),
    displayMessage = PaymentSheetManager.UNKNOWN_PAYMENT_OUTCOME_MESSAGE,
  )

private fun paymentSheetIntentResult(resultFromJavascript: ReadableMap): CreateIntentResult =
  resultFromJavascript.getString("clientSecret")?.let {
    CreateIntentResult.Success(clientSecret = it)
  }
    ?: run {
      val errorMap = resultFromJavascript.getMap("error")
      CreateIntentResult.Failure(
        cause = Exception(errorMap?.getString("message")),
        displayMessage = errorMap?.getString("localizedMessage"),
      )
    }
