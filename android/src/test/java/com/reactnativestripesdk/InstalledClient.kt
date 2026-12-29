package com.reactnativestripesdk

import com.reactnativestripe.core.StripeClientHolder
import com.stripe.android.PaymentConfiguration
import com.stripe.android.Stripe
import org.mockito.Mockito.mock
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
  val saved = StripeClientHolder.installed()
  val savedStripe = saved.stripe
  val savedKey = saved.publishableKey
  val savedAccount = saved.stripeAccountId
  val savedSnapshot = StripeClientHolder.snapshot()
  val savedGeneration = savedSnapshot.generation
  val savedCleared = savedSnapshot.cleared
  val savedConfiguration = runCatching { PaymentConfiguration.getInstance(context) }.getOrNull()
  val stripe = savedStripe ?: mock(Stripe::class.java)
  StripeClientHolder.install(context, stripe, publishableKey, stripeAccountId)
  try {
    return run()
  } finally {
    setHolderFields(savedStripe, savedKey, savedAccount)
    ReflectionHelpers.setField(StripeClientHolder, "generation", savedGeneration)
    ReflectionHelpers.setField(StripeClientHolder, "cleared", savedCleared)
    if (savedConfiguration == null) {
      PaymentConfiguration.clearInstance()
    } else {
      PaymentConfiguration.init(context, savedConfiguration.publishableKey, savedConfiguration.stripeAccountId)
    }
  }
}

/**
 * Writes a holder snapshot [StripeClientHolder.install] cannot express: a null `Stripe`, a null
 * publishable key, or a restore that must not publish a new generation. This is the same field
 * setter tests already use for the private generation field.
 */
internal fun setHolderFields(
  stripe: Stripe? = StripeClientHolder.installed().stripe,
  publishableKey: String? = StripeClientHolder.installed().publishableKey,
  stripeAccountId: String? = StripeClientHolder.installed().stripeAccountId,
) {
  ReflectionHelpers.setField(StripeClientHolder, "stripe", stripe)
  ReflectionHelpers.setField(StripeClientHolder, "publishableKey", publishableKey)
  ReflectionHelpers.setField(StripeClientHolder, "stripeAccountId", stripeAccountId)
}
