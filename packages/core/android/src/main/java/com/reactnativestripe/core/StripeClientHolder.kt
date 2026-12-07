package com.reactnativestripe.core

import com.stripe.android.Stripe

object StripeClientHolder {
  var stripe: Stripe? = null
  var publishableKey: String? = null
  var stripeAccountId: String? = null
  var urlScheme: String? = null

  var generation: Int = 0
    private set

  fun markInstalled() {
    generation += 1
  }
}
