package com.reactnativestripesdk

import android.content.Context
import com.reactnativestripe.core.ProcessClientGuard
import com.stripe.android.Stripe

/** `Stripe` instances for call clients that differ from the installed client, one per key and account. */
internal object CallStripeInstances {
  private val instances = mutableMapOf<ProcessClientGuard.CallClient, Stripe>()

  @Synchronized
  fun stripe(
    context: Context,
    client: ProcessClientGuard.CallClient,
  ): Stripe =
    instances.getOrPut(client) {
      Stripe(context.applicationContext, client.publishableKey, client.stripeAccountId)
    }
}
