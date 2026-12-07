package com.reactnativestripesdk

import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import org.robolectric.RuntimeEnvironment
import org.robolectric.util.ReflectionHelpers

/**
 * Runs [run] with a process client installed the way core `initialise` installs one, then puts
 * the holder and `PaymentConfiguration` back.
 */
internal inline fun <T> withInstalledClient(
  publishableKey: String,
  stripeAccountId: String? = null,
  run: () -> T,
): T {
  val context = RuntimeEnvironment.getApplication()
  val savedKey = StripeClientHolder.publishableKey
  val savedAccount = StripeClientHolder.stripeAccountId
  val savedGeneration = StripeClientHolder.generation
  val savedConfiguration = runCatching { PaymentConfiguration.getInstance(context) }.getOrNull()
  StripeClientHolder.publishableKey = publishableKey
  StripeClientHolder.stripeAccountId = stripeAccountId
  StripeClientHolder.markInstalled()
  PaymentConfiguration.init(context, publishableKey, stripeAccountId)
  try {
    return run()
  } finally {
    StripeClientHolder.publishableKey = savedKey
    StripeClientHolder.stripeAccountId = savedAccount
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    if (savedConfiguration == null) {
      PaymentConfiguration.clearInstance()
    } else {
      PaymentConfiguration.init(context, savedConfiguration.publishableKey, savedConfiguration.stripeAccountId)
    }
  }
}
