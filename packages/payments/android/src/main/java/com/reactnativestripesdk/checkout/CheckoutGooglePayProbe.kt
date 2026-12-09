// Filename is CheckoutGooglePayProbe.kt so Jacoco's SourceFile attribute does
// not collide with the uncompiled patch-43 post-image GooglePayProbeResult.kt.
package com.reactnativestripesdk.checkout

import android.app.Application
import android.util.Log
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.wallet.IsReadyToPayRequest
import com.google.android.gms.wallet.Wallet
import com.google.android.gms.wallet.WalletConstants
import com.stripe.android.GooglePayJsonFactory
import com.stripe.android.checkout.CheckoutElementsController
import com.stripe.android.checkout.CheckoutSessionPreview
import com.stripe.android.core.reactnative.ReactNativeSdkInternal
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal sealed class GooglePayProbeResult {
  data class Completed(val isReady: Boolean) : GooglePayProbeResult()

  data object TimedOut : GooglePayProbeResult()

  data class Failed(val error: Throwable) : GooglePayProbeResult()
}

/** Outcome token only. Never includes an exception message or request payload. */
internal fun googlePayProbeOutcome(result: GooglePayProbeResult): String = when (result) {
  is GooglePayProbeResult.Completed -> if (result.isReady) "ready" else "not_ready"
  GooglePayProbeResult.TimedOut -> "timeout"
  is GooglePayProbeResult.Failed -> {
    val error = result.error
    val name = error.javaClass.simpleName
    if (error is ApiException) "error:$name:${error.statusCode}" else "error:$name"
  }
}

private const val CHECKOUT_GPAY_PROBE_TIMEOUT_MS = 30_000L

/**
 * Logs the sealed express-wallet set, then probes Google Pay off the main thread.
 * The probe cannot reject checkout: callers invoke this only after promise.resolve.
 */
@OptIn(CheckoutSessionPreview::class, ReactNativeSdkInternal::class)
internal fun logCheckoutExpressReadiness(
  session: CheckoutElementsController.Session,
  application: Application,
  scope: CoroutineScope,
) {
  val methods = session.availableExpressCheckoutPaymentMethods
  Log.i(
    "StripeSdkModule",
    "checkout express wallets " +
      "google_pay=${methods.any { it.type == "google_pay" }} " +
      "link=${methods.any { it.type == "link" }} " +
      "apple_pay=${methods.any { it.type == "apple_pay" }}",
  )
  val livemode = session.livemode
  scope.launch(Dispatchers.IO) {
    val outcome = googlePayProbeOutcome(probeCheckoutGooglePay(application, livemode))
    Log.i("StripeSdkModule", "checkout_gpay_probe outcome=$outcome")
  }
}

@Suppress("TooGenericExceptionCaught", "RethrowCaughtException")
private suspend fun probeCheckoutGooglePay(
  application: Application,
  livemode: Boolean,
): GooglePayProbeResult {
  return try {
    // GooglePayEnvironment.Test is Wallet environment 3; Production is 1.
    val environment = if (livemode) {
      WalletConstants.ENVIRONMENT_PRODUCTION
    } else {
      WalletConstants.ENVIRONMENT_TEST
    }
    val paymentsClient = Wallet.getPaymentsClient(
      application,
      Wallet.WalletOptions.Builder().setEnvironment(environment).build(),
    )
    // The request's tokenization block contains the publishable key. Do not log it.
    val requestJson = GooglePayJsonFactory(application).createIsReadyToPayRequest(
      billingAddressParameters = GooglePayJsonFactory.BillingAddressParameters(),
      existingPaymentMethodRequired = false,
      allowCreditCards = true,
    )
    val request = IsReadyToPayRequest.fromJson(requestJson.toString())
    val isReady = withTimeoutOrNull(CHECKOUT_GPAY_PROBE_TIMEOUT_MS) {
      suspendCancellableCoroutine { continuation ->
        paymentsClient.isReadyToPay(request).addOnCompleteListener { completed ->
          if (!continuation.isActive) return@addOnCompleteListener
          val error = completed.exception
          if (error != null) {
            continuation.resumeWithException(error)
          } else {
            continuation.resume(completed.result == true)
          }
        }
      }
    }
    if (isReady == null) GooglePayProbeResult.TimedOut else GooglePayProbeResult.Completed(isReady)
  } catch (error: CancellationException) {
    throw error
  } catch (error: Exception) {
    GooglePayProbeResult.Failed(error)
  }
}
