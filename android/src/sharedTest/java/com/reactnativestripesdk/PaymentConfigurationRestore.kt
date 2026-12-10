package com.reactnativestripesdk

import android.content.Context
import com.stripe.android.PaymentConfiguration

/** The installed `PaymentConfiguration`, or null when none is installed. */
internal fun savedPaymentConfiguration(context: Context): PaymentConfiguration? =
  runCatching { PaymentConfiguration.getInstance(context) }.getOrNull()

/** Puts back what [savedPaymentConfiguration] returned, so later tests in the JVM see the same install. */
internal fun restorePaymentConfiguration(
  context: Context,
  saved: PaymentConfiguration?,
) {
  if (saved == null) {
    PaymentConfiguration.clearInstance()
  } else {
    PaymentConfiguration.init(context, saved.publishableKey, saved.stripeAccountId)
  }
}
