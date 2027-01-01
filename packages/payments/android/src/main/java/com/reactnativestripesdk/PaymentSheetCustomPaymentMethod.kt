package com.reactnativestripesdk

import android.content.Intent
import android.util.Log
import com.facebook.react.bridge.ReactApplicationContext
import com.reactnativestripesdk.utils.KeepJsAwakeTask
import com.reactnativestripesdk.utils.mapFromCustomPaymentMethod
import com.stripe.android.model.PaymentMethod
import com.stripe.android.paymentelement.CustomPaymentMethodResultHandler
import com.stripe.android.paymentsheet.PaymentSheet
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

private const val CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS = 100L

internal fun startPaymentSheetCustomPaymentMethodActivity(context: ReactApplicationContext) {
  CustomPaymentMethodActivity.prepareStart()
  val intent =
    Intent(context, CustomPaymentMethodActivity::class.java).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
    }
  context.startActivity(intent)
}

internal fun handlePaymentSheetCustomPaymentMethod(
  context: ReactApplicationContext,
  customPaymentMethod: PaymentSheet.CustomPaymentMethod,
  billingDetails: PaymentMethod.BillingDetails,
) {
  val stripeSdkModule =
    try {
      context.getNativeModule(StripePaymentsModule::class.java)
        ?: throw IllegalArgumentException("StripePaymentsModule not found")
    } catch (ex: IllegalArgumentException) {
      Log.e("StripeReactNative", "StripePaymentsModule not found for CPM callback", ex)
      CustomPaymentMethodActivity.finishCurrent()
      return
    }

  // Keep JS awake while React Native is backgrounded by Stripe SDK.
  val keepJsAwakeTask =
    KeepJsAwakeTask(context).apply { start() }

  // Run on main coroutine scope.
  CoroutineScope(Dispatchers.Main).launch {
    try {
      val requestId = UUID.randomUUID().toString()
      val pending = stripeSdkModule.customPaymentMethodResults.begin(requestId)

      // Give the CustomPaymentMethodActivity a moment to fully initialize
      delay(CUSTOM_PAYMENT_METHOD_INIT_DELAY_MS)

      // Emit event so JS can show the Alert and eventually respond via `customPaymentMethodResultCallback`.
      stripeSdkModule.emitPaymentSheetCustomPaymentMethod(
        mapFromCustomPaymentMethod(customPaymentMethod, billingDetails).apply {
          putString("requestId", requestId)
        },
      )

      // Await JS result.
      val nativeResult =
        try {
          customPaymentMethodResultFromJs(pending.await())
        } catch (error: CallbackRegistryException) {
          customPaymentMethodResultFromFailure(error)
        }

      keepJsAwakeTask.stop()

      // Return result to Stripe SDK.
      CustomPaymentMethodResultHandler.handleCustomPaymentMethodResult(
        context,
        nativeResult,
      )
    } finally {
      // Clean up the transparent activity
      CustomPaymentMethodActivity.finishCurrent()
    }
  }
}
