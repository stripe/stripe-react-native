package com.stripe.android.testing

import android.app.Activity

// Matches the package prefix used by the payments recreation callback.
class OnrampRecreationStripeActivity : Activity() {
  var finished = false
    private set

  override fun finish() {
    finished = true
  }
}
