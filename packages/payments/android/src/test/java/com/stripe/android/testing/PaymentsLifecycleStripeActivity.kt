package com.stripe.android.testing

import android.app.Activity

// Matches the package prefix used by StripePaymentsModule's lifecycle callback.
internal class PaymentsLifecycleStripeActivity : Activity() {
  var finished = false
    private set

  override fun finish() {
    finished = true
  }
}
